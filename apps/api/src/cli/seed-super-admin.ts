/**
 * Production entry point of the Super Admin seed: `node dist/cli/seed-super-admin.js`.
 * Run by the `migrate` one-off service after migrations (docker-compose.prod.yml).
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { ensureSuperAdmin } from '../core/users/super-admin.seed.js';
import { PrismaClient } from '../generated/prisma/client.js';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL is not set.');

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
try {
  const result = await ensureSuperAdmin(prisma, {
    email: process.env.SEED_SUPERADMIN_EMAIL,
    password: process.env.SEED_SUPERADMIN_PASSWORD,
    eid: process.env.SEED_SUPERADMIN_EID,
  });
  console.log(`Super Admin seed: ${result}`);
} finally {
  await prisma.$disconnect();
}
