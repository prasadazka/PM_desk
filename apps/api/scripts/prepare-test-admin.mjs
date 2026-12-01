/**
 * Makes the seeded admin usable by the e2e suite.
 *
 * The seed deliberately forces a password change at first sign-in, even when
 * the password came from the environment, so one sitting in a file never
 * stays in use. That is right for a real deployment and wrong for a test
 * run, which needs to sign in and get on with it.
 *
 * So the suite's database — and only that one — gets the admin's password set
 * to PMDESK_ADMIN_PASSWORD with the change requirement cleared. The seed
 * itself is untouched.
 */
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const password = process.env.PMDESK_ADMIN_PASSWORD;
if (!password) {
  console.error('[test-admin] PMDESK_ADMIN_PASSWORD is not set.');
  process.exit(1);
}

const url = process.env.DATABASE_URL ?? '';
if (!url.includes('-test')) {
  // A guard, not a formality: this script hands out a known password, and
  // running it against the development database would do exactly that.
  console.error(`[test-admin] refusing to run against ${url || '(unset)'} — not a test database.`);
  process.exit(1);
}

const prisma = new PrismaClient();
const email = (process.env.SEED_ADMIN_EMAIL ?? 'admin@azkashine.com').toLowerCase();

const updated = await prisma.user.updateMany({
  where: { email },
  data: {
    passwordHash: await bcrypt.hash(password, 12),
    mustChangePassword: false,
    isActive: true,
    failedLoginCount: 0,
    lockedUntil: null,
  },
});

if (updated.count === 0) {
  console.error(`[test-admin] no account for ${email} — did the seed run?`);
  process.exit(1);
}

console.log(`[test-admin] ${email} ready`);
await prisma.$disconnect();
