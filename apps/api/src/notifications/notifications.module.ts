import { Controller, Get, Module, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type {
  DashboardSummary,
  NotificationFeed,
  NotificationSummary,
} from '@pm-desk/types';

import { BudgetModule } from '../budget/budget.module';
import { CurrentUser, RequireCapabilities } from '../common/decorators';
import type { RequestUser } from '../common/request-user';
import { DashboardService } from './dashboard.service';
import { NotificationsService } from './notifications.service';
import { SchedulerService } from './scheduler.service';
import { SweepService } from './sweep.service';
import type { SweepResult } from './sweep.service';

@ApiTags('dashboard')
@ApiBearerAuth()
@Controller()
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  /**
   * No capability beyond being signed in. Everyone gets a dashboard; what is
   * on it is decided inside, by what they may see. A member gets their own
   * projects and tickets, with the money and maintenance sections absent.
   */
  @Get('dashboard')
  @ApiOperation({ summary: 'The rollup for whoever is asking' })
  summary(@CurrentUser() actor: RequestUser): Promise<DashboardSummary> {
    return this.dashboard.summary(actor);
  }
}

@ApiTags('notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly scheduler: SchedulerService,
  ) {}

  /** Always the caller's own. There is no route to anybody else's. */
  @Get()
  @ApiOperation({ summary: 'Your notifications, unread first' })
  feed(
    @CurrentUser() actor: RequestUser,
    @Query('unread') unread?: string,
  ): Promise<NotificationFeed> {
    return this.notifications.feed(actor, unread === 'true');
  }

  @Patch(':id/read')
  @ApiOperation({ summary: 'Mark one of yours read' })
  markRead(
    @Param('id') id: string,
    @CurrentUser() actor: RequestUser,
  ): Promise<NotificationSummary> {
    return this.notifications.markRead(id, actor);
  }

  @Post('read-all')
  @ApiOperation({ summary: 'Mark all of yours read' })
  markAllRead(@CurrentUser() actor: RequestUser): Promise<{ read: number }> {
    return this.notifications.markAllRead(actor);
  }

  /**
   * Runs the sweep now instead of waiting for the night. Here so the job can
   * be checked on a real database rather than only in a test, and so a
   * missed night can be caught up without a deploy.
   */
  @RequireCapabilities('settings.manage')
  @Post('sweep')
  @ApiOperation({ summary: 'Run the notification sweep now' })
  async runSweep(): Promise<SweepResult | { skipped: true }> {
    // Through the scheduler rather than straight to the sweep, so a manual
    // run and the nightly one cannot both be clearing what the other raises.
    const result = await this.scheduler.runOnce('manual');
    return result ?? { skipped: true };
  }
}

@Module({
  imports: [BudgetModule],
  controllers: [DashboardController, NotificationsController],
  providers: [DashboardService, NotificationsService, SweepService, SchedulerService],
})
export class NotificationsModule {}
