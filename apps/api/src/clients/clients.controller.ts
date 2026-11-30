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
import type { ClientSummary } from '@pm-desk/types';
import type { Request } from 'express';

import { CurrentUser, RequireCapabilities } from '../common/decorators';
import type { RequestUser } from '../common/request-user';
import { ClientsService } from './clients.service';
import { CreateClientDto, ListClientsQueryDto, UpdateClientDto } from './dto';

@ApiTags('clients')
@ApiBearerAuth()
@Controller('clients')
export class ClientsController {
  constructor(private readonly clients: ClientsService) {}

  @RequireCapabilities('client.read')
  @Get()
  @ApiOperation({ summary: 'List clients' })
  list(@Query() query: ListClientsQueryDto): Promise<ClientSummary[]> {
    return this.clients.list(query);
  }

  @RequireCapabilities('client.read')
  @Get(':id')
  @ApiOperation({ summary: 'One client, with its contacts' })
  findOne(@Param('id') id: string): Promise<ClientSummary> {
    return this.clients.findOne(id);
  }

  @RequireCapabilities('client.manage')
  @Post()
  @ApiOperation({ summary: 'Add a client' })
  create(
    @Body() dto: CreateClientDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<ClientSummary> {
    return this.clients.create(dto, actor, request);
  }

  @RequireCapabilities('client.manage')
  @Patch(':id')
  @ApiOperation({ summary: 'Update a client and replace its contacts' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateClientDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<ClientSummary> {
    return this.clients.update(id, dto, actor, request);
  }

  @RequireCapabilities('client.manage')
  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Archive a client that has no projects left' })
  archive(
    @Param('id') id: string,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<void> {
    return this.clients.archive(id, actor, request);
  }
}
