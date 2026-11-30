import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';

import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import type {
  AttachmentSummary,
  LinkKind,
  ProjectLinkSummary,
  ProjectNoteSummary,
} from '@pm-desk/types';
import {
  MAX_UPLOAD_BYTES,
  SENSITIVE_BY_DEFAULT,
  isBlockedUpload,
  isLinkKind,
  normaliseUrl,
} from '@pm-desk/types';
import type { Prisma } from '@prisma/client';
import type { Request } from 'express';

import { AuditService } from '../common/audit.service';
import type { RequestUser } from '../common/request-user';
import { PrismaService } from '../prisma/prisma.service';
import type {
  CreateLinkDto,
  CreateNoteDto,
  UpdateLinkDto,
  UpdateNoteDto,
  UploadFileDto,
} from './dto';

const noteShape = {
  include: {
    author: { select: { id: true, name: true } },
    attachments: {
      where: { deletedAt: null },
      include: { uploadedBy: { select: { id: true, name: true } } },
    },
  },
} satisfies Prisma.ProjectNoteDefaultArgs;

type NoteRow = Prisma.ProjectNoteGetPayload<typeof noteShape>;
type FileRow = Prisma.AttachmentGetPayload<{
  include: { uploadedBy: { select: { id: true; name: true } } };
}>;

/** Where uploaded bytes live. Outside the repo tree in production. */
const STORAGE_ROOT = resolve(process.env.STORAGE_DIR ?? join(process.cwd(), 'storage'));

@Injectable()
export class WorkspaceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // --- notes -------------------------------------------------------------

  async listNotes(projectId: string, actor: RequestUser): Promise<ProjectNoteSummary[]> {
    await this.assertProjectVisible(projectId, actor, { allowArchived: true });

    const notes = await this.prisma.projectNote.findMany({
      where: { projectId, deletedAt: null },
      orderBy: [{ pinned: 'desc' }, { createdAt: 'desc' }],
      ...noteShape,
    });

    // Threaded in memory: one level deep, and a project's notes are few.
    const roots = notes.filter((note) => note.parentId === null);
    const repliesByParent = new Map<string, NoteRow[]>();
    for (const note of notes) {
      if (!note.parentId) continue;
      const list = repliesByParent.get(note.parentId) ?? [];
      list.push(note);
      repliesByParent.set(note.parentId, list);
    }

    return roots.map((root) => ({
      ...toNote(root),
      replies: (repliesByParent.get(root.id) ?? [])
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map((reply) => toNote(reply)),
    }));
  }

  async createNote(
    dto: CreateNoteDto,
    actor: RequestUser,
    request: Request,
  ): Promise<ProjectNoteSummary> {
    await this.assertProjectVisible(dto.projectId, actor);

    if (dto.parentId) {
      const parent = await this.prisma.projectNote.findFirst({
        where: { id: dto.parentId, projectId: dto.projectId, deletedAt: null },
        select: { parentId: true },
      });
      if (!parent) throw new BadRequestException('That note is not on this project.');
      if (parent.parentId) {
        throw new BadRequestException('Reply to the note itself, not to a reply.');
      }
    }

    const note = await this.prisma.projectNote.create({
      data: {
        projectId: dto.projectId,
        body: dto.body,
        authorId: actor.id,
        parentId: dto.parentId || null,
      },
      ...noteShape,
    });

    await this.audit.record({
      actorId: actor.id,
      action: dto.parentId ? 'note.reply' : 'note.create',
      entity: 'ProjectNote',
      entityId: note.id,
      summary: `${actor.name} ${dto.parentId ? 'replied to a note' : 'added a note'}`,
      request,
    });

    return toNote(note);
  }

  async updateNote(
    id: string,
    dto: UpdateNoteDto,
    actor: RequestUser,
    request: Request,
  ): Promise<ProjectNoteSummary> {
    const existing = await this.loadNote(id, actor);
    if (existing.project.deletedAt) throw archived();

    // Your words are yours to change. Pinning is about the project, so it is
    // a manager's call rather than the author's.
    if (dto.body !== undefined && existing.authorId !== actor.id) {
      throw new ForbiddenException('Only the author can change the words of a note.');
    }
    if (dto.pinned !== undefined && !actor.capabilities.includes('project.update')) {
      throw new ForbiddenException('Only a manager or admin can pin a note.');
    }

    const note = await this.prisma.projectNote.update({
      where: { id },
      data: {
        body: dto.body ?? undefined,
        pinned: dto.pinned ?? undefined,
        // An edited note says so, so nobody reads a changed note as original.
        editedAt: dto.body !== undefined ? new Date() : undefined,
      },
      ...noteShape,
    });

    await this.audit.record({
      actorId: actor.id,
      action: dto.pinned !== undefined ? 'note.pin' : 'note.update',
      entity: 'ProjectNote',
      entityId: id,
      summary:
        dto.pinned !== undefined
          ? `${actor.name} ${dto.pinned ? 'pinned' : 'unpinned'} a note`
          : `${actor.name} edited their note`,
      request,
    });

    return toNote(note);
  }

  async removeNote(id: string, actor: RequestUser, request: Request): Promise<void> {
    const note = await this.loadNote(id, actor);
    if (note.project.deletedAt) throw archived();

    const mine = note.authorId === actor.id;
    if (!mine && !actor.capabilities.includes('project.update')) {
      throw new ForbiddenException('Only the author, or a manager, can remove a note.');
    }

    await this.prisma.projectNote.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'note.delete',
      entity: 'ProjectNote',
      entityId: id,
      summary: `${actor.name} removed ${mine ? 'their' : 'a'} note`,
      request,
    });
  }

  // --- links -------------------------------------------------------------

  async listLinks(projectId: string, actor: RequestUser): Promise<ProjectLinkSummary[]> {
    await this.assertProjectVisible(projectId, actor, { allowArchived: true });

    const links = await this.prisma.projectLink.findMany({
      where: { projectId, deletedAt: null },
      orderBy: [{ kind: 'asc' }, { label: 'asc' }],
    });

    const maySeeSecrets = actor.capabilities.includes('credential.view');
    return links.map((link) => toLink(link, maySeeSecrets));
  }

  async createLink(
    dto: CreateLinkDto,
    actor: RequestUser,
    request: Request,
  ): Promise<ProjectLinkSummary> {
    await this.assertProjectVisible(dto.projectId, actor);

    const url = normaliseUrl(dto.url);
    if (!url) {
      throw new BadRequestException(
        'Enter a web address starting with http:// or https://.',
      );
    }

    const kind = dto.kind ?? 'OTHER';
    const sensitive = dto.isSensitive ?? SENSITIVE_BY_DEFAULT.includes(kind);

    /**
     * Creating a link nobody but credential holders may see is their job,
     * not everyone's — and someone who cannot read it back should not be
     * able to put it there in the first place.
     */
    if (sensitive && !actor.capabilities.includes('credential.view')) {
      throw new ForbiddenException(
        'Only a manager or admin can add a restricted link. Ask one to add it, or untick restricted.',
      );
    }

    const link = await this.prisma.projectLink.create({
      data: {
        projectId: dto.projectId,
        kind,
        label: dto.label,
        url,
        notes: dto.notes?.trim() || null,
        // A credentials or hosting link is treated as sensitive unless the
        // person says otherwise — the safe default is the quiet one.
        isSensitive: sensitive,
      },
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'link.create',
      entity: 'ProjectLink',
      entityId: link.id,
      summary: `${actor.name} added the link "${link.label}"`,
      metadata: { kind, isSensitive: link.isSensitive },
      request,
    });

    return toLink(link, true);
  }

  async updateLink(
    id: string,
    dto: UpdateLinkDto,
    actor: RequestUser,
    request: Request,
  ): Promise<ProjectLinkSummary> {
    const existing = await this.loadLink(id, actor);
    if (existing.project.deletedAt) throw archived();

    // Changing where a withheld link points is not something to do without
    // being allowed to see where it points now.
    if (existing.isSensitive && !actor.capabilities.includes('credential.view')) {
      throw new ForbiddenException('You cannot change a link you are not shown.');
    }

    let url: string | undefined;
    if (dto.url !== undefined) {
      const normalised = normaliseUrl(dto.url);
      if (!normalised) {
        throw new BadRequestException(
          'Enter a web address starting with http:// or https://.',
        );
      }
      url = normalised;
    }

    if (dto.isSensitive === true && !actor.capabilities.includes('credential.view')) {
      throw new ForbiddenException(
        'Only a manager or admin can restrict a link.',
      );
    }

    const link = await this.prisma.projectLink.update({
      where: { id },
      data: {
        kind: dto.kind ?? undefined,
        label: dto.label ?? undefined,
        url,
        notes: dto.notes !== undefined ? dto.notes.trim() || null : undefined,
        isSensitive: dto.isSensitive ?? undefined,
      },
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'link.update',
      entity: 'ProjectLink',
      entityId: id,
      summary: `${actor.name} updated the link "${link.label}"`,
      request,
    });

    return toLink(link, true);
  }

  async removeLink(id: string, actor: RequestUser, request: Request): Promise<void> {
    const link = await this.loadLink(id, actor);
    if (link.project.deletedAt) throw archived();

    if (link.isSensitive && !actor.capabilities.includes('credential.view')) {
      throw new ForbiddenException('You cannot remove a link you are not shown.');
    }

    await this.prisma.projectLink.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'link.delete',
      entity: 'ProjectLink',
      entityId: id,
      summary: `${actor.name} removed the link "${link.label}"`,
      request,
    });
  }

  // --- files -------------------------------------------------------------

  async listFiles(
    projectId: string,
    actor: RequestUser,
  ): Promise<AttachmentSummary[]> {
    await this.assertProjectVisible(projectId, actor, { allowArchived: true });

    const files = await this.prisma.attachment.findMany({
      where: { projectId, deletedAt: null },
      include: { uploadedBy: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' },
    });

    return files.map(toFile);
  }

  async upload(
    dto: UploadFileDto,
    file: Express.Multer.File | undefined,
    actor: RequestUser,
    request: Request,
  ): Promise<AttachmentSummary> {
    if (!file) throw new BadRequestException('Choose a file to upload.');
    await this.assertProjectVisible(dto.projectId, actor);

    if (file.size > MAX_UPLOAD_BYTES) {
      throw new PayloadTooLargeException(
        `That file is larger than the ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} MB limit.`,
      );
    }

    /**
     * Multer gives the name the browser sent, which is attacker-controlled.
     * It is kept only to hand back on download; the name on disk is generated
     * here, so no filename can escape the storage directory or collide.
     */
    const originalName = safeDisplayName(file.originalname);
    if (isBlockedUpload(originalName)) {
      throw new BadRequestException(
        'That kind of file cannot be uploaded. Zip it if you need to share it.',
      );
    }

    await this.assertAnchorsBelong(dto);

    const extension = safeExtension(originalName);
    const storageKey = `${randomBytes(16).toString('hex')}${extension}`;
    const target = join(STORAGE_ROOT, storageKey);

    // Belt and braces: the resolved path must still be inside the root.
    if (!resolve(target).startsWith(STORAGE_ROOT + sep)) {
      throw new BadRequestException('That file name cannot be stored.');
    }

    await mkdir(STORAGE_ROOT, { recursive: true });
    await writeFile(target, file.buffer);

    const attachment = await this.prisma.attachment.create({
      data: {
        projectId: dto.projectId,
        ticketId: dto.ticketId || null,
        milestoneId: dto.milestoneId || null,
        noteId: dto.noteId || null,
        filename: originalName,
        mimeType: file.mimetype || 'application/octet-stream',
        sizeBytes: file.size,
        storageKey,
        uploadedById: actor.id,
      },
      include: { uploadedBy: { select: { id: true, name: true } } },
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'file.upload',
      entity: 'Attachment',
      entityId: attachment.id,
      summary: `${actor.name} uploaded "${originalName}"`,
      metadata: {
        sizeBytes: file.size,
        mimeType: attachment.mimeType,
        sha256: createHash('sha256').update(file.buffer).digest('hex'),
      },
      request,
    });

    return toFile(attachment);
  }

  /** Returns a stream plus what the browser needs to save it correctly. */
  async openForDownload(id: string, actor: RequestUser) {
    const file = await this.prisma.attachment.findFirst({
      where: { id, deletedAt: null, project: this.projectScope(actor) },
    });
    if (!file) throw new NotFoundException('That file does not exist.');

    const path = join(STORAGE_ROOT, file.storageKey);
    if (!resolve(path).startsWith(STORAGE_ROOT + sep)) {
      throw new NotFoundException('That file does not exist.');
    }

    return {
      stream: createReadStream(path),
      filename: file.filename,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
    };
  }

  async removeFile(id: string, actor: RequestUser, request: Request): Promise<void> {
    const file = await this.prisma.attachment.findFirst({
      where: { id, deletedAt: null, project: this.projectScope(actor) },
      include: { project: { select: { deletedAt: true } } },
    });
    if (!file) throw new NotFoundException('That file does not exist.');
    if (file.project.deletedAt) throw archived();

    const mine = file.uploadedById === actor.id;
    if (!mine && !actor.capabilities.includes('project.update')) {
      throw new ForbiddenException('Only the uploader, or a manager, can remove a file.');
    }

    await this.prisma.attachment.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    // The row is a soft delete for the audit trail, but the bytes go: keeping
    // a file nobody can reach is storage with no owner.
    await rm(join(STORAGE_ROOT, file.storageKey), { force: true });

    await this.audit.record({
      actorId: actor.id,
      action: 'file.delete',
      entity: 'Attachment',
      entityId: id,
      summary: `${actor.name} removed "${file.filename}"`,
      request,
    });
  }

  // --- internals ---------------------------------------------------------

  private projectScope(actor: RequestUser): Prisma.ProjectWhereInput {
    if (actor.capabilities.includes('project.read.all')) return {};
    return { OR: [{ managerId: actor.id }, { members: { some: { userId: actor.id } } }] };
  }

  /**
   * An archived project keeps its record: its notes, links and files stay
   * readable, the way its tickets and maintenance checks do. Nothing new goes
   * on it and nothing on it changes, so writers leave `allowArchived` unset.
   */
  private async assertProjectVisible(
    projectId: string,
    actor: RequestUser,
    options: { allowArchived?: boolean } = {},
  ): Promise<void> {
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, ...this.projectScope(actor) },
      select: { id: true, deletedAt: true },
    });
    if (!project) throw new NotFoundException('That project does not exist.');
    if (project.deletedAt && !options.allowArchived) throw archived();
  }

  /** A file cannot be hung off a ticket or milestone on another project. */
  private async assertAnchorsBelong(dto: UploadFileDto): Promise<void> {
    if (dto.ticketId) {
      const found = await this.prisma.ticket.count({
        where: { id: dto.ticketId, projectId: dto.projectId },
      });
      if (!found) throw new BadRequestException('That ticket is not on this project.');
    }
    if (dto.milestoneId) {
      const found = await this.prisma.milestone.count({
        where: { id: dto.milestoneId, projectId: dto.projectId },
      });
      if (!found) throw new BadRequestException('That milestone is not on this project.');
    }
    if (dto.noteId) {
      const found = await this.prisma.projectNote.count({
        where: { id: dto.noteId, projectId: dto.projectId },
      });
      if (!found) throw new BadRequestException('That note is not on this project.');
    }
  }

  private async loadNote(id: string, actor: RequestUser) {
    const note = await this.prisma.projectNote.findFirst({
      where: { id, deletedAt: null, project: this.projectScope(actor) },
      include: { project: { select: { deletedAt: true } } },
    });
    if (!note) throw new NotFoundException('That note does not exist.');
    return note;
  }

  private async loadLink(id: string, actor: RequestUser) {
    const link = await this.prisma.projectLink.findFirst({
      where: { id, deletedAt: null, project: this.projectScope(actor) },
      include: { project: { select: { deletedAt: true } } },
    });
    if (!link) throw new NotFoundException('That link does not exist.');
    return link;
  }
}

/** Said the same way wherever a write lands on an archived project. */
function archived(): ForbiddenException {
  return new ForbiddenException('That project is archived, so its record cannot be changed.');
}

/** Strips any directory part and control characters from a sent filename. */
function safeDisplayName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? 'file';
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return cleaned.slice(0, 180) || 'file';
}

/** A conservative extension for the stored name: letters and digits only. */
function safeExtension(filename: string): string {
  const raw = extname(filename).toLowerCase();
  return /^\.[a-z0-9]{1,12}$/.test(raw) ? raw : '';
}

function toNote(note: NoteRow): ProjectNoteSummary {
  return {
    id: note.id,
    projectId: note.projectId,
    body: note.body,
    author: note.author,
    pinned: note.pinned,
    parentId: note.parentId,
    editedAt: note.editedAt?.toISOString() ?? null,
    createdAt: note.createdAt.toISOString(),
    attachments: note.attachments.map(toFile),
    replies: [],
  };
}

type LinkRow = {
  id: string;
  projectId: string;
  kind: string;
  label: string;
  url: string;
  notes: string | null;
  isSensitive: boolean;
  createdAt: Date;
};

function toLink(link: LinkRow, maySeeSecrets: boolean): ProjectLinkSummary {
  const withheld = link.isSensitive && !maySeeSecrets;
  return {
    id: link.id,
    projectId: link.projectId,
    kind: (isLinkKind(link.kind) ? link.kind : 'OTHER') as LinkKind,
    label: link.label,
    // Withheld at the API, not hidden in the UI.
    url: withheld ? null : link.url,
    notes: link.notes,
    isSensitive: link.isSensitive,
    isWithheld: withheld,
    createdAt: link.createdAt.toISOString(),
  };
}

function toFile(file: FileRow): AttachmentSummary {
  return {
    id: file.id,
    projectId: file.projectId,
    ticketId: file.ticketId,
    milestoneId: file.milestoneId,
    noteId: file.noteId,
    filename: file.filename,
    mimeType: file.mimeType,
    sizeBytes: file.sizeBytes,
    uploadedBy: file.uploadedBy,
    createdAt: file.createdAt.toISOString(),
  };
}
