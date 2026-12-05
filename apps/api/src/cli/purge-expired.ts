/**
 * Daily retention job: `node dist/cli/purge-expired.js` (cron on the VPS runs it in the
 * api container, docs/operations.md). Deletes sessions and e-mail links that ended more
 * than 30 days ago; see `purgeExpiredTokens`.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { purgeExpiredTokens } from '../core/retention/purge-expired.js';
import { PrismaClient } from '../generated/prisma/client.js';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL is not set.');

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
try {
  const result = await purgeExpiredTokens(prisma);
  console.log(`Purged expired tokens: ${JSON.stringify(result)}`);
} finally {
  await prisma.$disconnect();
}
