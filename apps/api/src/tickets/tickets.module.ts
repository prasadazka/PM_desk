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
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { TicketCounts, TicketSummary } from '@pm-desk/types';
import type { Request } from 'express';

import { CurrentUser, RequireCapabilities } from '../common/decorators';
import type { RequestUser } from '../common/request-user';
import { CreateTicketDto, ListTicketsQueryDto, UpdateTicketDto } from './dto';
import { TicketsService } from './tickets.service';

@ApiTags('tickets')
@ApiBearerAuth()
@Controller('tickets')
export class TicketsController {
  constructor(private readonly tickets: TicketsService) {}

  @RequireCapabilities('ticket.read')
  @Get()
  @ApiOperation({ summary: 'List tickets on projects you can see' })
  list(
    @Query() query: ListTicketsQueryDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<TicketSummary[]> {
    return this.tickets.list(query, actor);
  }

  /** Declared before `:id`, or "counts" is read as a ticket id. */
  @RequireCapabilities('ticket.read')
  @Get('counts')
  @ApiOperation({ summary: 'Open ticket counts, by age bucket' })
  counts(@CurrentUser() actor: RequestUser): Promise<TicketCounts> {
    return this.tickets.counts(actor);
  }

  @RequireCapabilities('ticket.read')
  @Get(':id')
  @ApiOperation({ summary: 'One ticket' })
  findOne(
    @Param('id') id: string,
    @CurrentUser() actor: RequestUser,
  ): Promise<TicketSummary> {
    return this.tickets.findOne(id, actor);
  }

  /**
   * Raising a ticket needs `ticket.create`. Logging one on a client's behalf
   * additionally needs `ticket.log_for_client`, checked in the service — a
   * team member can report their own findings, not speak for a client.
   */
  @RequireCapabilities('ticket.create')
  @Post()
  @ApiOperation({ summary: 'Raise a ticket, or log a client request' })
  create(
    @Body() dto: CreateTicketDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<TicketSummary> {
    return this.tickets.create(dto, actor, request);
  }

  @RequireCapabilities('ticket.update')
  @Patch(':id')
  @ApiOperation({ summary: 'Update a ticket; resolving needs ticket.close' })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateTicketDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<TicketSummary> {
    return this.tickets.update(id, dto, actor, request);
  }

  @RequireCapabilities('ticket.close')
  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a ticket raised in error' })
  remove(
    @Param('id') id: string,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<void> {
    return this.tickets.remove(id, actor, request);
  }
}

@Module({
  controllers: [TicketsController],
  providers: [TicketsService],
})
export class TicketsModule {}
