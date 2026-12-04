import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  MilestoneSummary,
  ProjectDetail,
  ProjectSummary,
  TaskSummary,
} from '@pm-desk/types';
import type { Request } from 'express';

import { CurrentUser, RequireCapabilities } from '../common/decorators';
import type { RequestUser } from '../common/request-user';
import {
  CreateMilestoneDto,
  CreateProjectDto,
  CreateTaskDto,
  ListProjectsQueryDto,
  UpdateMilestoneDto,
  UpdateProjectDto,
  UpdateTaskDto,
} from './dto';
import { ProjectsService } from './projects.service';

@ApiTags('projects')
@ApiBearerAuth()
@Controller('projects')
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  /**
   * `project.read.own` is enough to reach these: the service narrows the query
   * to what the caller is on. A member asking for the list gets their own
   * projects, not a 403.
   */
  @RequireCapabilities('project.read.own')
  @Get()
  @ApiOperation({ summary: 'List projects visible to you' })
  list(
    @Query() query: ListProjectsQueryDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<ProjectSummary[]> {
    return this.projects.list(query, actor);
  }

  @RequireCapabilities('project.read.own')
  @Get(':id')
  @ApiOperation({ summary: 'One project, with members and milestones' })
  findOne(
    @Param('id') id: string,
    @CurrentUser() actor: RequestUser,
  ): Promise<ProjectDetail> {
    return this.projects.findOne(id, actor);
  }

  /**
   * Lets the create form show the code that will actually be issued, instead
   * of a hardcoded example that goes stale the moment a project exists.
   * Declared before `:id`, or "next-code" is read as a project id.
   */
  @RequireCapabilities('project.create')
  @Get('meta/next-code')
  @ApiOperation({ summary: 'The project code that would be generated next' })
  nextCode(): Promise<{ code: string }> {
    return this.projects.previewNextCode();
  }

  @RequireCapabilities('project.create')
  @Post()
  @ApiOperation({ summary: 'Create a project' })
  create(
    @Body() dto: CreateProjectDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<ProjectDetail> {
    return this.projects.create(dto, actor, request);
  }

  @RequireCapabilities('project.update')
  @Patch(':id')
  @ApiOperation({ summary: 'Update a project' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateProjectDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<ProjectDetail> {
    return this.projects.update(id, dto, actor, request);
  }

  @RequireCapabilities('project.archive')
  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Archive a project' })
  archive(
    @Param('id') id: string,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<void> {
    return this.projects.archive(id, actor, request);
  }

  @RequireCapabilities('project.restore')
  @Post(':id/restore')
  @ApiOperation({ summary: 'Put an archived project back' })
  restore(
    @Param('id') id: string,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<ProjectDetail> {
    return this.projects.restore(id, actor, request);
  }

  // --- milestones --------------------------------------------------------

  @RequireCapabilities('milestone.manage')
  @Post(':id/milestones')
  @ApiOperation({ summary: 'Add a milestone' })
  addMilestone(
    @Param('id') id: string,
    @Body() dto: CreateMilestoneDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<MilestoneSummary> {
    return this.projects.addMilestone(id, dto, actor, request);
  }

  @RequireCapabilities('milestone.manage')
  @Patch(':id/milestones/:milestoneId')
  @ApiOperation({ summary: 'Update a milestone, or mark it done' })
  updateMilestone(
    @Param('id') id: string,
    @Param('milestoneId') milestoneId: string,
    @Body() dto: UpdateMilestoneDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<MilestoneSummary> {
    return this.projects.updateMilestone(id, milestoneId, dto, actor, request);
  }

  @RequireCapabilities('milestone.manage')
  @Delete(':id/milestones/:milestoneId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a milestone' })
  removeMilestone(
    @Param('id') id: string,
    @Param('milestoneId') milestoneId: string,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<void> {
    return this.projects.removeMilestone(id, milestoneId, actor, request);
  }

  // --- tasks -------------------------------------------------------------
  //
  // Nested under the milestone they belong to, so the address says where a
  // task lives and the project at the front of it is what decides who may
  // touch it. `task.manage` belongs to everyone from a member upwards: people
  // breaking their own work down do not need a manager in the loop.

  @RequireCapabilities('task.manage')
  @Post(':id/milestones/:milestoneId/tasks')
  @ApiOperation({ summary: 'Add a task under a milestone' })
  addTask(
    @Param('id') id: string,
    @Param('milestoneId') milestoneId: string,
    @Body() dto: CreateTaskDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<TaskSummary> {
    return this.projects.addTask(id, milestoneId, dto, actor, request);
  }

  @RequireCapabilities('task.manage')
  @Patch(':id/milestones/:milestoneId/tasks/:taskId')
  @ApiOperation({ summary: 'Update a task, or tick it off' })
  updateTask(
    @Param('id') id: string,
    @Param('milestoneId') milestoneId: string,
    @Param('taskId') taskId: string,
    @Body() dto: UpdateTaskDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<TaskSummary> {
    return this.projects.updateTask(id, milestoneId, taskId, dto, actor, request);
  }

  @RequireCapabilities('task.manage')
  @Delete(':id/milestones/:milestoneId/tasks/:taskId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a task' })
  removeTask(
    @Param('id') id: string,
    @Param('milestoneId') milestoneId: string,
    @Param('taskId') taskId: string,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<void> {
    return this.projects.removeTask(id, milestoneId, taskId, actor, request);
  }
}
