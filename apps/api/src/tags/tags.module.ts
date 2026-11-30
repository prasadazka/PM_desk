import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  TAG_GROUPS,
  isTagGroup,
  type ProjectTagSummary,
  type TagGroup,
} from '@pm-desk/types';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import type { Request } from 'express';

import { AuditService } from '../common/audit.service';
import { CurrentUser, RequireCapabilities } from '../common/decorators';
import type { RequestUser } from '../common/request-user';
import { PrismaService } from '../prisma/prisma.service';

export class CreateTagDto {
  @IsString()
  @MinLength(2, { message: 'Give the tag a name.' })
  @MaxLength(40)
  // Lower case and hyphenated by convention, so the list stays tidy — this is
  // what stops `seo`, `SEO` and `Seo` all existing side by side.
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase().replace(/\s+/g, '-') : value,
  )
  @Matches(/^[a-z0-9][a-z0-9-]*$/, {
    message: 'Use lower-case letters, digits and hyphens.',
  })
  name!: string;

  @IsOptional()
  @IsIn(TAG_GROUPS)
  group?: TagGroup;

  @IsOptional()
  @IsString()
  @MaxLength(7)
  color?: string;
}

@Injectable()
export class TagsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(): Promise<ProjectTagSummary[]> {
    const tags = await this.prisma.tag.findMany();
    return tags
      .map((tag) => ({
        id: tag.id,
        name: tag.name,
        group: (isTagGroup(tag.group) ? tag.group : 'OTHER') as TagGroup,
        color: tag.color,
      }))
      .sort(
        (a, b) =>
          TAG_GROUPS.indexOf(a.group) - TAG_GROUPS.indexOf(b.group) ||
          a.name.localeCompare(b.name),
      );
  }

  async create(
    dto: CreateTagDto,
    actor: RequestUser,
    request: Request,
  ): Promise<ProjectTagSummary> {
    const clash = await this.prisma.tag.findUnique({ where: { name: dto.name } });
    if (clash) throw new ConflictException(`The tag "${dto.name}" already exists.`);

    const tag = await this.prisma.tag.create({
      data: { name: dto.name, group: dto.group ?? 'OTHER', color: dto.color || null },
    });

    await this.audit.record({
      actorId: actor.id,
      action: 'tag.create',
      entity: 'Tag',
      entityId: tag.id,
      summary: `${actor.name} added the tag "${tag.name}"`,
      request,
    });

    return {
      id: tag.id,
      name: tag.name,
      group: (isTagGroup(tag.group) ? tag.group : 'OTHER') as TagGroup,
      color: tag.color,
    };
  }

  async remove(id: string, actor: RequestUser, request: Request): Promise<void> {
    const tag = await this.prisma.tag.findUnique({
      where: { id },
      include: { _count: { select: { projects: true } } },
    });
    if (!tag) throw new NotFoundException('That tag does not exist.');

    if (tag._count.projects > 0) {
      throw new ConflictException(
        `"${tag.name}" is on ${tag._count.projects} project${
          tag._count.projects === 1 ? '' : 's'
        }. Remove it from those first.`,
      );
    }

    await this.prisma.tag.delete({ where: { id } });
    await this.audit.record({
      actorId: actor.id,
      action: 'tag.delete',
      entity: 'Tag',
      entityId: id,
      summary: `${actor.name} removed the tag "${tag.name}"`,
      request,
    });
  }
}

@ApiTags('tags')
@ApiBearerAuth()
@Controller('tags')
export class TagsController {
  constructor(private readonly tags: TagsService) {}

  /** Anyone who can see a project can see its tags, and filter by them. */
  @RequireCapabilities('project.read.own')
  @Get()
  @ApiOperation({ summary: 'List every tag' })
  list(): Promise<ProjectTagSummary[]> {
    return this.tags.list();
  }

  /**
   * Admin only, deliberately. Letting everyone coin tags is how a filter list
   * ends up with three spellings of the same thing.
   */
  @RequireCapabilities('settings.manage')
  @Post()
  @ApiOperation({ summary: 'Add a tag to the master list' })
  create(
    @Body() dto: CreateTagDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<ProjectTagSummary> {
    return this.tags.create(dto, actor, request);
  }

  @RequireCapabilities('settings.manage')
  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove an unused tag' })
  remove(
    @Param('id') id: string,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<void> {
    return this.tags.remove(id, actor, request);
  }
}

@Module({
  controllers: [TagsController],
  providers: [TagsService],
})
export class TagsModule {}
