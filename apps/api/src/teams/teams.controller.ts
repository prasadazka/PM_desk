import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { TeamSummary } from '@pm-desk/types';
import type { Request } from 'express';

import { CurrentUser, RequireCapabilities } from '../common/decorators';
import type { RequestUser } from '../common/request-user';
import { CreateTeamDto, UpdateTeamDto } from './dto';
import { TeamsService } from './teams.service';

@ApiTags('teams')
@ApiBearerAuth()
@Controller('teams')
export class TeamsController {
  constructor(private readonly teams: TeamsService) {}

  @RequireCapabilities('team.read')
  @Get()
  @ApiOperation({ summary: 'List teams' })
  list(): Promise<TeamSummary[]> {
    return this.teams.list();
  }

  @RequireCapabilities('team.read')
  @Get(':id')
  @ApiOperation({ summary: 'One team, with its members' })
  findOne(@Param('id') id: string) {
    return this.teams.findOne(id);
  }

  @RequireCapabilities('team.manage')
  @Post()
  @ApiOperation({ summary: 'Create a team' })
  create(
    @Body() dto: CreateTeamDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<TeamSummary> {
    return this.teams.create(dto, actor, request);
  }

  @RequireCapabilities('team.manage')
  @Patch(':id')
  @ApiOperation({ summary: 'Update a team or replace its members' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateTeamDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<TeamSummary> {
    return this.teams.update(id, dto, actor, request);
  }

  @RequireCapabilities('team.manage')
  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Archive a team' })
  archive(
    @Param('id') id: string,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<void> {
    return this.teams.archive(id, actor, request);
  }
}
