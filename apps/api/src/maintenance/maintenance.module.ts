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
import type { MaintenanceCheckSummary, MaintenanceContractSummary } from '@pm-desk/types';
import type { Request } from 'express';

import { CurrentUser, RequireCapabilities } from '../common/decorators';
import type { RequestUser } from '../common/request-user';
import {
  CompleteCheckDto,
  CreateCheckDto,
  CreateContractDto,
  ListContractsQueryDto,
  UpdateCheckDto,
  UpdateContractDto,
} from './dto';
import { MaintenanceService } from './maintenance.service';

@ApiTags('maintenance')
@ApiBearerAuth()
@Controller('maintenance')
export class MaintenanceController {
  constructor(private readonly maintenance: MaintenanceService) {}

  // --- contracts ---------------------------------------------------------

  @RequireCapabilities('amc.read')
  @Get('contracts')
  @ApiOperation({ summary: 'List maintenance contracts' })
  listContracts(
    @Query() query: ListContractsQueryDto,
    @CurrentUser() actor: RequestUser,
  ): Promise<MaintenanceContractSummary[]> {
    return this.maintenance.listContracts(query, actor);
  }

  @RequireCapabilities('amc.read')
  @Get('contracts/:id')
  @ApiOperation({ summary: 'One contract, with its hours drawn down' })
  findContract(
    @Param('id') id: string,
    @CurrentUser() actor: RequestUser,
  ): Promise<MaintenanceContractSummary> {
    return this.maintenance.findContract(id, actor);
  }

  @RequireCapabilities('amc.manage')
  @Post('contracts')
  @ApiOperation({ summary: 'Add a contract' })
  createContract(
    @Body() dto: CreateContractDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<MaintenanceContractSummary> {
    return this.maintenance.createContract(dto, actor, request);
  }

  @RequireCapabilities('amc.manage')
  @Patch('contracts/:id')
  @ApiOperation({ summary: 'Update a contract' })
  updateContract(
    @Param('id') id: string,
    @Body() dto: UpdateContractDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<MaintenanceContractSummary> {
    return this.maintenance.updateContract(id, dto, actor, request);
  }

  @RequireCapabilities('amc.manage')
  @Post('contracts/:id/renew')
  @ApiOperation({ summary: 'Start the next period on the same terms' })
  renewContract(
    @Param('id') id: string,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<MaintenanceContractSummary> {
    return this.maintenance.renewContract(id, actor, request);
  }

  @RequireCapabilities('amc.manage')
  @Delete('contracts/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Archive a contract' })
  archiveContract(
    @Param('id') id: string,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<void> {
    return this.maintenance.archiveContract(id, actor, request);
  }

  // --- checks ------------------------------------------------------------

  @RequireCapabilities('amc.read')
  @Get('checks')
  @ApiOperation({ summary: 'List recurring checks' })
  listChecks(
    @Query('projectId') projectId: string | undefined,
    @CurrentUser() actor: RequestUser,
  ): Promise<MaintenanceCheckSummary[]> {
    return this.maintenance.listChecks(projectId, actor);
  }

  @RequireCapabilities('amc.manage')
  @Post('checks')
  @ApiOperation({ summary: 'Add a check' })
  createCheck(
    @Body() dto: CreateCheckDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<MaintenanceCheckSummary> {
    return this.maintenance.createCheck(dto, actor, request);
  }

  @RequireCapabilities('amc.manage')
  @Patch('checks/:id')
  @ApiOperation({ summary: 'Update a check' })
  updateCheck(
    @Param('id') id: string,
    @Body() dto: UpdateCheckDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<MaintenanceCheckSummary> {
    return this.maintenance.updateCheck(id, dto, actor, request);
  }

  @RequireCapabilities('amc.manage')
  @Post('checks/:id/complete')
  @ApiOperation({ summary: 'Mark a check done and roll it forward' })
  completeCheck(
    @Param('id') id: string,
    @Body() dto: CompleteCheckDto,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<MaintenanceCheckSummary> {
    return this.maintenance.completeCheck(id, dto, actor, request);
  }

  @RequireCapabilities('amc.manage')
  @Delete('checks/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Remove a check' })
  removeCheck(
    @Param('id') id: string,
    @CurrentUser() actor: RequestUser,
    @Req() request: Request,
  ): Promise<void> {
    return this.maintenance.removeCheck(id, actor, request);
  }
}

@Module({
  controllers: [MaintenanceController],
  providers: [MaintenanceService],
})
export class MaintenanceModule {}
