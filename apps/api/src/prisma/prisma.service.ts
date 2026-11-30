import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  async onModuleInit(): Promise<void> {
    await this.$connect();

    // WAL lets readers run while a write is in flight — the difference between
    // "fine" and "occasionally locked" on SQLite. busy_timeout stops a
    // concurrent write from failing outright; it waits instead.
    //
    // These go through $queryRawUnsafe, not $executeRawUnsafe: `PRAGMA
    // journal_mode = WAL` answers with the mode it settled on, and Prisma
    // refuses a result row from an execute on SQLite.
    const [mode] = await this.$queryRawUnsafe<{ journal_mode: string }[]>(
      'PRAGMA journal_mode = WAL;',
    );
    await this.$queryRawUnsafe('PRAGMA busy_timeout = 5000;');
    await this.$queryRawUnsafe('PRAGMA foreign_keys = ON;');
    await this.$queryRawUnsafe('PRAGMA synchronous = NORMAL;');

    this.logger.log(
      `SQLite connected (journal_mode=${mode?.journal_mode ?? 'unknown'}, foreign keys on)`,
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
