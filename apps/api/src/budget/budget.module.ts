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
import type {
  CostEntrySummary,
  InvoiceSummary,
  ProjectBudgetSummary,
} from '@pm-desk/types';
import type { Request } from 'express';

import { CurrentUser, RequireCapabilities } from '../common/decorators';
import type { RequestUser } from '../common/request-user';
import { BudgetService } from './budget.service';
import {
  CreateCostDto,
  CreateInvoiceDto,
  ListCostsQueryDto,
  ListInvoicesQueryDto,
  UpdateCostDto,
  UpdateInvoiceDto,
} from './dto';

@ApiTags('budget')
@ApiBearerAuth()
@Controller('budget')
export class BudgetController {
  constructor(private readonly budget: BudgetService) {}

  @RequireCapabilities('budget.view')
  @Get('summary')
  @ApiOperation({ summary: 'Allocated, spent, invoiced and received, per project' })
  summary(
    @Query('projectId') projectId: string | undefined,
    @CurrentUser() actor: RequestUser,
  ): Promise<ProjectBudgetSummary[]> {
    return this.budget.summaries(projectId, actor);
  }

  // --- costs -------------------------------------------------------------

  @RequireCapabilities('budget.view')
  @Get('costs')
  @ApiOperation({ summary: 'List cost entries' })
  listCosts(
    @Query() query: ListCostsQueryDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<CostEntrySummary[]> {
    return this.budget.listCosts(query, actor);
  }

  @RequireCapabilities('budget.manage')
  @Post('costs')
  @ApiOperation({ summary: 'Record a cost' })
  createCost(
    @Body() dto: CreateCostDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<CostEntrySummary> {
    return this.budget.createCost(dto, actor, request);
  }

  @RequireCapabilities('budget.manage')
  @Patch('costs/:id')
  @ApiOperation({ summary: 'Update a cost' })
  updateCost(
    @Param('id') id: string,
    @Body() dto: UpdateCostDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<CostEntrySummary> {
    return this.budget.updateCost(id, dto, actor, request);
  }

  @RequireCapabilities('budget.manage')
  @Delete('costs/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a cost' })
  removeCost(
    @Param('id') id: string,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<void> {
    return this.budget.removeCost(id, actor, request);
  }

  // --- invoices ----------------------------------------------------------

  @RequireCapabilities('budget.view')
  @Get('invoices')
  @ApiOperation({ summary: 'List invoices' })
  listInvoices(
    @Query() query: ListInvoicesQueryDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<InvoiceSummary[]> {
    return this.budget.listInvoices(query, actor);
  }

  @RequireCapabilities('invoice.manage')
  @Post('invoices')
  @ApiOperation({ summary: 'Draft an invoice' })
  createInvoice(
    @Body() dto: CreateInvoiceDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<InvoiceSummary> {
    return this.budget.createInvoice(dto, actor, request);
  }

  @RequireCapabilities('invoice.manage')
  @Patch('invoices/:id')
  @ApiOperation({ summary: 'Update an invoice, or move it along' })
  updateInvoice(
    @Param('id') id: string,
    @Body() dto: UpdateInvoiceDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<InvoiceSummary> {
    return this.budget.updateInvoice(id, dto, actor, request);
  }

  @RequireCapabilities('invoice.manage')
  @Delete('invoices/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a draft invoice' })
  removeInvoice(
    @Param('id') id: string,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<void> {
    return this.budget.removeInvoice(id, actor, request);
  }
}

@Module({
  controllers: [BudgetController],
  providers: [BudgetService],
  // The dashboard asks it for the uninvoiced-overage figure rather than
  // working the same thing out a second time.
  exports: [BudgetService],
})
export class BudgetModule {}
