import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { type ScheduledTask, schedule, validate } from 'node-cron';

import { SweepService, type SweepResult } from './sweep.service';

/** Half past two in the morning: nobody is looking, and the day's dates have turned over. */
const DEFAULT_SCHEDULE = '30 2 * * *';

/**
 * Runs the notification sweep overnight.
 *
 * `node-cron` rather than a queue or a separate worker: there is one API
 * process, the job is a few queries, and adding Redis to schedule it would be
 * more moving parts than the whole of the rest of this app.
 */
@Injectable()
export class SchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SchedulerService.name);
  private task: ScheduledTask | null = null;
  private running = false;

  constructor(private readonly sweep: SweepService) {}

  onModuleInit(): void {
    /**
     * Set `NOTIFICATION_SWEEP_CRON=off` to keep it quiet. Tests and the
     * verification scripts call the sweep directly, so they do not want a
     * timer firing underneath them.
     */
    const expression = process.env.NOTIFICATION_SWEEP_CRON ?? DEFAULT_SCHEDULE;
    if (expression === 'off') {
      this.logger.log('nightly sweep disabled by NOTIFICATION_SWEEP_CRON=off');
      return;
    }

    if (!validate(expression)) {
      // Refused rather than silently falling back: a typo in the schedule
      // would otherwise look like a job that simply never runs.
      this.logger.error(
        `NOTIFICATION_SWEEP_CRON is not a cron expression: "${expression}". No sweep scheduled.`,
      );
      return;
    }

    this.task = schedule(expression, () => void this.runOnce('schedule'));
    this.logger.log(`nightly sweep scheduled: ${expression}`);
  }

  onModuleDestroy(): void {
    this.task?.stop();
    this.task = null;
  }

  /**
   * One sweep at a time. A nightly job cannot normally overlap itself, but an
   * admin can also trigger one by hand, and two converging on the same table
   * would have each clearing what the other had just raised.
   */
  async runOnce(trigger: 'schedule' | 'manual'): Promise<SweepResult | null> {
    if (this.running) {
      this.logger.warn(`sweep already running, ${trigger} trigger ignored`);
      return null;
    }

    this.running = true;
    try {
      return await this.sweep.run();
    } catch (cause) {
      /**
       * Logged, never rethrown when the timer fired it: a failed sweep must
       * not take the process down, and tomorrow's run starts from the
       * current facts regardless. Someone who asked for it by hand is told.
       */
      this.logger.error('sweep failed', cause instanceof Error ? cause.stack : cause);
      if (trigger === 'manual') throw cause;
      return null;
    } finally {
      this.running = false;
    }
  }
}
