import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Module,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  AttachmentSummary,
  ProjectLinkSummary,
  ProjectNoteSummary,
} from '@pm-desk/types';
import { MAX_UPLOAD_BYTES } from '@pm-desk/types';
import type { Request, Response } from 'express';

import { CurrentUser, RequireCapabilities } from '../common/decorators';
import type { RequestUser } from '../common/request-user';
import {
  CreateLinkDto,
  CreateNoteDto,
  UpdateLinkDto,
  UpdateNoteDto,
  UploadFileDto,
} from './dto';
import { WorkspaceService } from './workspace.service';

@ApiTags('workspace')
@ApiBearerAuth()
@Controller()
export class WorkspaceController {
  constructor(private readonly workspace: WorkspaceService) {}

  // --- notes -------------------------------------------------------------

  @RequireCapabilities('note.read')
  @Get('notes')
  @ApiOperation({ summary: 'Notes on a project, threaded one level deep' })
  listNotes(
    @Query('projectId') projectId: string,
    @CurrentUser() actor: RequestUser,
  ): Promise<ProjectNoteSummary[]> {
    return this.workspace.listNotes(projectId, actor);
  }

  @RequireCapabilities('note.create')
  @Post('notes')
  @ApiOperation({ summary: 'Add a note, or reply to one' })
  createNote(
    @Body() dto: CreateNoteDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<ProjectNoteSummary> {
    return this.workspace.createNote(dto, actor, request);
  }

  /** Editing is the author's; pinning is a manager's. Both checked in the service. */
  @RequireCapabilities('note.create')
  @Patch('notes/:id')
  @ApiOperation({ summary: 'Edit your own note, or pin one' })
  updateNote(
    @Param('id') id: string,
    @Body() dto: UpdateNoteDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<ProjectNoteSummary> {
    return this.workspace.updateNote(id, dto, actor, request);
  }

  @RequireCapabilities('note.create')
  @Delete('notes/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a note' })
  removeNote(
    @Param('id') id: string,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<void> {
    return this.workspace.removeNote(id, actor, request);
  }

  // --- links -------------------------------------------------------------

  @RequireCapabilities('link.read')
  @Get('links')
  @ApiOperation({ summary: 'Links on a project; sensitive ones are withheld' })
  listLinks(
    @Query('projectId') projectId: string,
    @CurrentUser() actor: RequestUser,
  ): Promise<ProjectLinkSummary[]> {
    return this.workspace.listLinks(projectId, actor);
  }

  @RequireCapabilities('link.manage')
  @Post('links')
  @ApiOperation({ summary: 'Add a link' })
  createLink(
    @Body() dto: CreateLinkDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<ProjectLinkSummary> {
    return this.workspace.createLink(dto, actor, request);
  }

  @RequireCapabilities('link.manage')
  @Patch('links/:id')
  @ApiOperation({ summary: 'Update a link' })
  updateLink(
    @Param('id') id: string,
    @Body() dto: UpdateLinkDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<ProjectLinkSummary> {
    return this.workspace.updateLink(id, dto, actor, request);
  }

  @RequireCapabilities('link.manage')
  @Delete('links/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a link' })
  removeLink(
    @Param('id') id: string,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<void> {
    return this.workspace.removeLink(id, actor, request);
  }

  // --- files -------------------------------------------------------------

  @RequireCapabilities('note.read')
  @Get('files')
  @ApiOperation({ summary: 'Files on a project' })
  listFiles(
    @Query('projectId') projectId: string,
    @CurrentUser() actor: RequestUser,
  ): Promise<AttachmentSummary[]> {
    return this.workspace.listFiles(projectId, actor);
  }

  /**
   * Held in memory rather than written straight to disk: the size limit and
   * the type check both have to pass before anything of the caller's is
   * stored under a name we chose.
   */
  @RequireCapabilities('file.upload')
  @Post('files')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_BYTES } }))
  @ApiOperation({ summary: 'Upload a file against a project' })
  upload(
    @Body() dto: UploadFileDto,
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<AttachmentSummary> {
    return this.workspace.upload(dto, file, actor, request);
  }

  /**
   * Served through the app rather than from a static directory, so project
   * visibility is checked on every download and the storage folder is never
   * reachable on its own.
   */
  @RequireCapabilities('note.read')
  @Get('files/:id/download')
  @ApiOperation({ summary: 'Download a file' })
  async download(
    @Param('id') id: string,
    @CurrentUser() actor: RequestUser,
    @Res() response: Response,
  ): Promise<void> {
    const file = await this.workspace.openForDownload(id, actor);

    response.set({
      // Always an attachment, and never the browser's guess at the type:
      // an uploaded file must not be able to render in our own origin.
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
      'Content-Length': String(file.sizeBytes),
      'X-Content-Type-Options': 'nosniff',
    });

    file.stream.pipe(response);
  }

  @RequireCapabilities('file.upload')
  @Delete('files/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a file' })
  removeFile(
    @Param('id') id: string,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<void> {
    return this.workspace.removeFile(id, actor, request);
  }
}

@Module({
  controllers: [WorkspaceController],
  providers: [WorkspaceService],
})
export class WorkspaceModule {}
