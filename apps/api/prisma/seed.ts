/**
 * Bootstraps the very first admin. There is no public signup route, so without
 * this there would be no way into a fresh database.
 *
 * Safe to re-run: it creates nothing that already exists.
 *
 *   pnpm db:seed
 */
import { randomInt } from 'node:crypto';

import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

function temporaryPassword(length = 14): string {
  let out = '';
  for (let i = 0; i < length; i += 1) out += ALPHABET[randomInt(ALPHABET.length)];
  return out;
}

/**
 * The starter tag list. Tags are admin-managed on purpose, so a sensible set
 * exists from day one rather than everyone coining their own spelling.
 */
const DEFAULT_TAGS: { name: string; group: string }[] = [
  { name: 'wordpress', group: 'TECH' },
  { name: 'shopify', group: 'TECH' },
  { name: 'react', group: 'TECH' },
  { name: 'laravel', group: 'TECH' },
  { name: 'mobile-app', group: 'TECH' },
  { name: 'seo', group: 'SERVICE' },
  { name: 'branding', group: 'SERVICE' },
  { name: 'ecommerce', group: 'SERVICE' },
  { name: 'content', group: 'SERVICE' },
  { name: 'fixed-bid', group: 'COMMERCIAL' },
  { name: 'retainer', group: 'COMMERCIAL' },
  { name: 'amc', group: 'COMMERCIAL' },
  { name: 'escalated', group: 'FLAG' },
  { name: 'vip', group: 'FLAG' },
  { name: 'on-hold', group: 'FLAG' },
];

const DEFAULT_TEAMS = [
  { name: 'Development', description: 'Web and application build' },
  { name: 'Design', description: 'UI, UX and brand' },
  { name: 'Digital', description: 'SEO, content and performance marketing' },
];

async function main(): Promise<void> {
  const email = (process.env.SEED_ADMIN_EMAIL ?? 'admin@azkashine.com').toLowerCase();
  const name = process.env.SEED_ADMIN_NAME ?? 'AZKASHINE Admin';

  const existing = await prisma.user.findUnique({ where: { email } });

  if (existing) {
    console.log(`Admin already present: ${email} — left untouched.`);
  } else {
    const supplied = process.env.SEED_ADMIN_PASSWORD?.trim();
    const password = supplied || temporaryPassword();

    await prisma.user.create({
      data: {
        email,
        name,
        role: 'ADMIN',
        designation: 'Administrator',
        passwordHash: await bcrypt.hash(password, 12),
        // Even a password set from the env has to be changed at first sign-in,
        // so it never stays as the one sitting in a file.
        mustChangePassword: true,
      },
    });

    console.log('\n  Admin account created');
    console.log(`  email    ${email}`);
    console.log(`  password ${password}`);
    console.log('  You will be asked to change it at first sign-in.\n');
  }

  const teamCount = await prisma.team.count({ where: { deletedAt: null } });
  if (teamCount === 0) {
    await prisma.team.createMany({ data: DEFAULT_TEAMS });
    console.log(`Seeded ${DEFAULT_TEAMS.length} starter teams.`);
  }

  // Added individually so re-running tops up the list without touching tags
  // that are already in use.
  let addedTags = 0;
  for (const tag of DEFAULT_TAGS) {
    const exists = await prisma.tag.findUnique({ where: { name: tag.name } });
    if (!exists) {
      await prisma.tag.create({ data: tag });
      addedTags += 1;
    }
  }
  if (addedTags > 0) console.log(`Seeded ${addedTags} starter tags.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => void prisma.$disconnect());
