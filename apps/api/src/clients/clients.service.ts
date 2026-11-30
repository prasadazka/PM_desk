import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { ClientSummary } from '@pm-desk/types';
import { CLOSED_PROJECT_STATUSES } from '@pm-desk/types';
import type { Prisma } from '@prisma/client';
import type { Request } from 'express';

import { AuditService } from '../common/audit.service';
import type { RequestUser } from '../common/request-user';
import { PrismaService } from '../prisma/prisma.service';
import type { ClientContactDto, CreateClientDto, ListClientsQueryDto, UpdateClientDto } from './dto';

// `satisfies` rather than `as const`: it still checks the shape against the
// schema, but leaves the orderBy arrays mutable, which Prisma's types require.
const clientShape = {
  include: {
    contacts: { orderBy: [{ isPrimary: 'desc' }, { name: 'asc' }] },
    projects: {
      where: { deletedAt: null },
      select: { id: true, status: true },
    },
  },
} satisfies Prisma.ClientDefaultArgs;

type ClientRow = {
  id: string;
  name: string;
  industry: string | null;
  website: string | null;
  notes: string | null;
  isActive: boolean;
  createdAt: Date;
  contacts: {
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
    designation: string | null;
    isPrimary: boolean;
  }[];
  projects: { id: string; status: string }[];
};

function toSummary(client: ClientRow): ClientSummary {
  return {
    id: client.id,
    name: client.name,
    industry: client.industry,
    website: client.website,
    notes: client.notes,
    isActive: client.isActive,
    projectCount: client.projects.length,
    activeProjectCount: client.projects.filter(
      (project) => !CLOSED_PROJECT_STATUSES.includes(project.status as never),
    ).length,
    contacts: client.contacts,
    createdAt: client.createdAt.toISOString(),
  };
}

@Injectable()
export class ClientsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ListClientsQueryDto): Promise<ClientSummary[]> {
    const status = query.status ?? 'active';
    const where: Prisma.ClientWhereInput = { deletedAt: null };
    if (status !== 'all') where.isActive = status === 'active';
    if (query.search) {
      where.OR = [
        { name: { contains: query.search } },
        { industry: { contains: query.search } },
        { contacts: { some: { name: { contains: query.search } } } },
      ];
    }

    const clients = await this.prisma.client.findMany({ where, ...clientShape });
    return clients
      .map(toSummary)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }

  async findOne(id: string): Promise<ClientSummary> {
    const client = await this.prisma.client.findFirst({
      where: { id, deletedAt: null },
      ...clientShape,
    });
    if (!client) throw new NotFoundException('That client does not exist.');
    return toSummary(client);
  }

  async create(
    dto: CreateClientDto,
    actor: RequestUser,
    request: Request,
  ): Promise<ClientSummary> {
    await this.assertNameIsFree(dto.name);

    const client = await this.prisma.client.create({
      data: {
        name: dto.name,
        industry: dto.industry || null,
        website: dto.website || null,
        notes: dto.notes?.trim() || null,
        createdById: actor.id,
        contacts: { create: normaliseContacts(dto.contacts) },
      },
      ...clientShape,
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'client.create',
      entity: 'Client',
      entityId: client.id,
      summary: `${actor.name} added the client ${client.name}`,
      request,
    });

    return toSummary(client);
  }

  /**
   * Contacts are replaced wholesale when the field is sent, which keeps the
   * form simple: the client is the unit of editing, not each contact row.
   */
  async update(
    id: string,
    dto: UpdateClientDto,
    actor: RequestUser,
    request: Request,
  ): Promise<ClientSummary> {
    const existing = await this.prisma.client.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, name: true },
    });
    if (!existing) throw new NotFoundException('That client does not exist.');

    if (dto.name && dto.name.toLowerCase() !== existing.name.toLowerCase()) {
      await this.assertNameIsFree(dto.name, id);
    }

    const client = await this.prisma.client.update({
      where: { id },
      data: {
        name: dto.name ?? undefined,
        industry: dto.industry !== undefined ? dto.industry || null : undefined,
        website: dto.website !== undefined ? dto.website || null : undefined,
        notes: dto.notes !== undefined ? dto.notes.trim() || null : undefined,
        isActive: dto.isActive ?? undefined,
        contacts: dto.contacts
          ? { deleteMany: {}, create: normaliseContacts(dto.contacts) }
          : undefined,
      },
      ...clientShape,
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'client.update',
      entity: 'Client',
      entityId: id,
      summary: `${actor.name} updated the client ${client.name}`,
      metadata: { changed: Object.keys(dto) },
      request,
    });

    return toSummary(client);
  }

  async archive(id: string, actor: RequestUser, request: Request): Promise<void> {
    const client = await this.prisma.client.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, name: true, projects: { where: { deletedAt: null }, select: { id: true } } },
    });
    if (!client) throw new NotFoundException('That client does not exist.');

    if (client.projects.length > 0) {
      throw new ConflictException(
        `${client.name} still has ${client.projects.length} project${
          client.projects.length === 1 ? '' : 's'
        }. Archive those first.`,
      );
    }

    /**
     * The name is left exactly as it was. Unlike Team, `Client.name` carries
     * no unique constraint — the duplicate check in `assertNameIsFree` is
     * case-insensitive and already ignores archived rows, so there is nothing
     * to free. Stamping an id into it only corrupted the name shown against
     * every project that client ever had.
     */
    await this.prisma.client.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'client.archive',
      entity: 'Client',
      entityId: id,
      summary: `${actor.name} archived the client ${client.name}`,
      request,
    });
  }

  /** Case-insensitive, for the same reason team names are. */
  private async assertNameIsFree(name: string, exceptId?: string): Promise<void> {
    const wanted = name.trim().toLowerCase();
    const existing = await this.prisma.client.findMany({
      where: { deletedAt: null, ...(exceptId ? { id: { not: exceptId } } : {}) },
      select: { name: true },
    });
    if (existing.some((client) => client.name.toLowerCase() === wanted)) {
      throw new ConflictException('A client with that name already exists.');
    }
  }
}

/** Exactly one primary contact, and only if any were supplied. */
function normaliseContacts(contacts: ClientContactDto[] | undefined) {
  if (!contacts?.length) return [];

  const firstPrimary = contacts.findIndex((contact) => contact.isPrimary);
  const primaryIndex = firstPrimary === -1 ? 0 : firstPrimary;

  return contacts.map((contact, index) => ({
    name: contact.name,
    email: contact.email || null,
    phone: contact.phone || null,
    designation: contact.designation || null,
    isPrimary: index === primaryIndex,
  }));
}
