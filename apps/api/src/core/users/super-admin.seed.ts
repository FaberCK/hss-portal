import { hash } from '@node-rs/argon2';
import { eidSchema, emailSchema, PASSWORD_MIN_LENGTH } from '@portal/shared';
import { type PrismaClient } from '../../generated/prisma/client.js';

/** Credentials of the first Super Admin, from `SEED_SUPERADMIN_*`. */
export interface SuperAdminSeed {
  email: string | undefined;
  password: string | undefined;
  /** Login EID (Phase 6a); `SUPERADMIN` when not set. */
  eid?: string | undefined;
}

/** EID of the first Super Admin when `SEED_SUPERADMIN_EID` is not set. */
const DEFAULT_SUPER_ADMIN_EID = 'SUPERADMIN';

/** What {@link ensureSuperAdmin} did. */
export type SuperAdminSeedResult = 'created' | 'exists' | 'eid-added' | 'skipped';

/**
 * Creates the first Super Admin if no account with that e-mail exists (plan.md section 8).
 *
 * Idempotent and safe to run on every deployment: an existing account is not modified
 * (its password may long have been changed), with one exception: an account from before
 * Phase 6a without an EID gets the seed EID if it is free. Nobody else could set it, since
 * administrators do not edit their own account in the admin panel and the profile does not
 * change the EID. The seeded account must change its password at the first sign-in, so
 * the value from the environment is only a bootstrap secret.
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
  const eid = eidSchema.parse(seed.eid || DEFAULT_SUPER_ADMIN_EID);
  const existing = await prisma.user.findUnique({
    where: { email },
    select: { id: true, eid: true },
  });
  if (existing) {
    if (existing.eid !== null || (await prisma.user.count({ where: { eid } })) > 0) {
      return 'exists';
    }
    await prisma.user.update({ where: { id: existing.id }, data: { eid } });
    return 'eid-added';
  }
  if ((await prisma.user.count({ where: { eid } })) > 0) {
    throw new Error(`SEED_SUPERADMIN_EID ${eid} is already used by another account`);
  }

  await prisma.user.create({
    data: {
      email,
      eid,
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
