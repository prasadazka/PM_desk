/**
 * Starts the API against a throwaway test database, for the e2e suite.
 *
 * The suite used to run against the development database. That meant every
 * run left logins, projects and notices behind in the data someone was
 * actually looking at, and burned project codes — the first real project
 * would not have been AZK-0001. Tests get their own file now, which is
 * deleted and rebuilt on each run so they always start from a known state.
 *
 * Env it respects:
 *   PMDESK_TEST_PORT     the port to listen on (default 3100)
 *   PMDESK_TEST_DB       where to put the file (default prisma/pm-desk-test.db)
 *   PMDESK_ADMIN_PASSWORD  passed to the seed, as in development
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const API_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = process.env.PMDESK_TEST_PORT ?? '3100';
const DB_PATH = resolve(API_DIR, process.env.PMDESK_TEST_DB ?? 'prisma/pm-desk-test.db');

if (!process.env.PMDESK_ADMIN_PASSWORD) {
  console.error('Set PMDESK_ADMIN_PASSWORD before running the e2e suite.');
  process.exit(1);
}

/** Prisma wants a URL; everything else wants a path. */
const DATABASE_URL = `file:${DB_PATH.replace(/\\/g, '/')}`;

const env = {
  ...process.env,
  DATABASE_URL,
  PORT,
  NODE_ENV: 'test',
  // No timer firing underneath the tests. They call the sweep when they mean to.
  NOTIFICATION_SWEEP_CRON: 'off',
  // Uploads go beside the test database, not into the real storage folder.
  STORAGE_DIR: join(API_DIR, 'storage-test'),
};

function run(label, command, args) {
  const result = spawnSync(command, args, {
    cwd: API_DIR,
    env,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.status !== 0) {
    console.error(`${label} failed (exit ${result.status})`);
    process.exit(result.status ?? 1);
  }
}

// A fresh file every run: a test that depends on what a previous run left
// behind is a test that passes for the wrong reason.
for (const suffix of ['', '-journal', '-wal', '-shm']) {
  const file = `${DB_PATH}${suffix}`;
  if (existsSync(file)) rmSync(file, { force: true });
}
rmSync(env.STORAGE_DIR, { recursive: true, force: true });

console.log(`[test-api] database ${DB_PATH}`);
run('migrate', 'pnpm', ['exec', 'prisma', 'migrate', 'deploy']);
run('seed', 'pnpm', ['exec', 'tsx', 'prisma/seed.ts']);
// The seed makes every new admin change its password at first sign-in. Right
// for a real deployment, impossible for a test run, so this database's admin
// is made ready to use.
run('test admin', 'node', ['scripts/prepare-test-admin.mjs']);
// Its own output directory: `nest build` wipes the one it writes to, and
// sharing `dist` with the development server pulled that server's own code
// out from under it mid-run.
run('build', 'pnpm', ['exec', 'nest', 'build', '-p', 'tsconfig.test-build.json']);

console.log(`[test-api] listening on http://localhost:${PORT}/api/v1`);
const api = spawn('node', ['dist-test/main.js'], {
  cwd: API_DIR,
  env,
  stdio: 'inherit',
  shell: false,
});

const stop = () => {
  api.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
api.on('exit', (code) => process.exit(code ?? 0));
