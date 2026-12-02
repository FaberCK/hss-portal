import { hash } from '@node-rs/argon2';
import { emailSchema, PASSWORD_MIN_LENGTH } from '@portal/shared';
import { type PrismaClient } from '../../generated/prisma/client.js';

/** Credentials of the first Super Admin, from `SEED_SUPERADMIN_*`. */
export interface SuperAdminSeed {
  email: string | undefined;
  password: string | undefined;
}

/** What {@link ensureSuperAdmin} did. */
export type SuperAdminSeedResult = 'created' | 'exists' | 'skipped';

/**
 * Creates the first Super Admin if no account with that e-mail exists (plan.md section 8).
 *
 * Idempotent and safe to run on every deployment: an existing account is never modified
 * (its password may long have been changed). The seeded account must change its password
 * at the first sign-in, so the value from the environment is only a bootstrap secret.
 * Missing variables skip the step instead of failing, so deployments without them work.
 * @param prisma Database client.
 * @param seed E-mail and initial password.
 */
export async function ensureSuperAdmin(
  prisma: PrismaClient,
  seed: SuperAdminSeed,
): Promise<SuperAdminSeedResult> {
  if (!seed.email || !seed.password) return 'skipped';
  const email = emailSchema.parse(seed.email);
  if (seed.password.length < PASSWORD_MIN_LENGTH) {
    throw new Error(
      `SEED_SUPERADMIN_PASSWORD must have at least ${PASSWORD_MIN_LENGTH} characters`,
    );
  }
  if ((await prisma.user.count({ where: { email } })) > 0) return 'exists';

  await prisma.user.create({
    data: {
      email,
      passwordHash: await hash(seed.password),
      firstName: 'Super',
      lastName: 'Admin',
      globalRole: 'SUPER_ADMIN',
      status: 'ACTIVE',
      mustChangePassword: true,
      passwordChangedAt: new Date(),
    },
  });
  return 'created';
}
