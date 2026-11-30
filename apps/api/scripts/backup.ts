/**
 * Snapshots the SQLite database.
 *
 * `VACUUM INTO` takes a consistent copy while the app keeps running, which a
 * plain file copy cannot promise with WAL active. A single-file database with no
 * backup is the one real risk in this setup, so this is a script and a cron
 * entry, not a line in a README.
 *
 *   pnpm db:backup
 *
 * Suggested schedule (nightly, keeping 30 days):
 *   0 2 * * *  cd /srv/pm-desk/apps/api && pnpm db:backup
 */
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { PrismaClient } from '@prisma/client';

const KEEP_DAYS = Number(process.env.BACKUP_KEEP_DAYS ?? 30);
const BACKUP_DIR = resolve(process.env.BACKUP_DIR ?? join(__dirname, '..', 'backups'));

async function main(): Promise<void> {
  if (!existsSync(BACKUP_DIR)) mkdirSync(BACKUP_DIR, { recursive: true });

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = join(BACKUP_DIR, `pm-desk-${stamp}.db`);

  const prisma = new PrismaClient();
  try {
    // Forward slashes work on Windows too, and single quotes are what SQLite
    // expects around the path.
    await prisma.$executeRawUnsafe(`VACUUM INTO '${target.replace(/\\/g, '/')}'`);
    console.log(`Backup written: ${target} (${(statSync(target).size / 1024 / 1024).toFixed(2)} MB)`);
  } finally {
    await prisma.$disconnect();
  }

  prune();
}

function prune(): void {
  const cutoff = Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000;
  let removed = 0;

  for (const file of readdirSync(BACKUP_DIR)) {
    if (!file.startsWith('pm-desk-') || !file.endsWith('.db')) continue;
    const path = join(BACKUP_DIR, file);
    if (statSync(path).mtimeMs < cutoff) {
      rmSync(path);
      removed += 1;
    }
  }

  if (removed > 0) console.log(`Pruned ${removed} backup(s) older than ${KEEP_DAYS} days.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
