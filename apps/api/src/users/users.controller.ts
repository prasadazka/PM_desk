import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { TempCredentialResponse, UserSummary } from '@pm-desk/types';
import type { Request } from 'express';

import { CurrentUser, RequireCapabilities } from '../common/decorators';
import type { RequestUser } from '../common/request-user';
import {
  CreateUserDto,
  ListUsersQueryDto,
  SetActiveDto,
  UpdateUserDto,
} from './dto';
import { UsersService } from './users.service';

@ApiTags('users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @RequireCapabilities('user.read')
  @Get()
  @ApiOperation({ summary: 'List users' })
  list(@Query() query: ListUsersQueryDto): Promise<UserSummary[]> {
    return this.users.list(query);
  }

  @RequireCapabilities('user.read')
  @Get(':id')
  @ApiOperation({ summary: 'One user' })
  findOne(@Param('id') id: string): Promise<UserSummary> {
    return this.users.findOne(id);
  }

  @RequireCapabilities('user.create')
  @Post()
  @ApiOperation({
    summary: 'Create a login. Returns a one-time temporary password.',
  })
  create(
    @Body() dto: CreateUserDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<TempCredentialResponse> {
    return this.users.create(dto, actor, request);
  }

  @RequireCapabilities('user.update')
  @Patch(':id')
  @ApiOperation({ summary: 'Update a user' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<UserSummary> {
    return this.users.update(id, dto, actor, request);
  }

  @RequireCapabilities('user.deactivate')
  @Patch(':id/active')
  @ApiOperation({ summary: 'Deactivate or restore a user' })
  setActive(
    @Param('id') id: string,
    @Body() dto: SetActiveDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<UserSummary> {
    return this.users.setActive(id, dto, actor, request);
  }

  @RequireCapabilities('user.reset_password')
  @Post(':id/reset-password')
  @ApiOperation({
    summary: 'Issue a new temporary password. Returns it once.',
  })
  resetPassword(
    @Param('id') id: string,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<TempCredentialResponse> {
    return this.users.resetPassword(id, actor, request);
  }

  @RequireCapabilities('user.reset_password')
  @Post(':id/unlock')
  @ApiOperation({ summary: 'Clear a failed-login lockout' })
  unlock(
    @Param('id') id: string,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<UserSummary> {
    return this.users.unlock(id, actor, request);
  }
}
