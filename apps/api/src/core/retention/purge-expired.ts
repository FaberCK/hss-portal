import { AuditAction } from '@portal/shared';
import { type PrismaClient } from '../../generated/prisma/client.js';

/** Days an ended session or link is kept before it is deleted (plan.md section 15, Q9). */
export const TOKEN_RETENTION_DAYS = 30;

/** Rows deleted by one {@link purgeExpiredTokens} run, per table. */
export interface PurgeResult {
  sessions: number;
  passwordResetTokens: number;
  emailChangeTokens: number;
  invitations: number;
}

/**
 * Deletes sign-in sessions and e-mail links that ended more than
 * {@link TOKEN_RETENTION_DAYS} days ago (retention decision, plan.md section 15 Q9: only
 * expired tokens are purged; the audit log is kept indefinitely). Run daily by cron via
 * `node dist/cli/purge-expired.js` (docs/operations.md).
 *
 * Sessions are deleted per family, never row by row: rotated rows of a family that is
 * still in use are what refresh-token reuse detection matches a replayed old token
 * against (SessionsService). A family goes only when every row in it ended (revoked or
 * expired) before the cutoff, so a live sign-in keeps its whole history.
 *
 * Links (password reset, e-mail change, invitation) are single use: a row ended when it
 * was used, revoked by a newer link or expired. Nothing reads ended links except the
 * check that rejects them, and an unknown token is rejected the same way.
 *
 * The deletions and one `system.tokens_purged` audit entry with the counts (no actor: the
 * system) commit together.
 * @param prisma Prisma client (the CLI's own; this runs outside the Nest app).
 * @param now Reference time (tests pass a fixed one).
 * @returns Number of deleted rows per table.
 */
export async function purgeExpiredTokens(
  prisma: PrismaClient,
  now: Date = new Date(),
): Promise<PurgeResult> {
  const cutoff = new Date(now.getTime() - TOKEN_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const ended = (column: 'usedAt' | 'acceptedAt') => ({
    OR: [
      { expiresAt: { lt: cutoff } },
      { revokedAt: { lt: cutoff } },
      { [column]: { lt: cutoff } },
    ],
  });
  return prisma.$transaction(async (tx) => {
    // A row ended at its revocation, or at its expiry if never revoked; the family ended
    // at the latest such moment of its rows.
    const sessions = await tx.$executeRaw`
      DELETE FROM sessions
      WHERE family_id IN (
        SELECT family_id FROM sessions
        GROUP BY family_id
        HAVING max(coalesce(revoked_at, expires_at)) < ${cutoff}
      )`;
    const passwordResetTokens = (
      await tx.passwordResetToken.deleteMany({
        where: { OR: [{ expiresAt: { lt: cutoff } }, { usedAt: { lt: cutoff } }] },
      })
    ).count;
    const emailChangeTokens = (await tx.emailChangeToken.deleteMany({ where: ended('usedAt') }))
      .count;
    const invitations = (await tx.invitation.deleteMany({ where: ended('acceptedAt') })).count;
    const result = { sessions, passwordResetTokens, emailChangeTokens, invitations };
    await tx.auditLog.create({
      data: {
        action: AuditAction.SYSTEM_TOKENS_PURGED,
        entityType: 'SYSTEM',
        entityId: null,
        actorUserId: null,
        after: { ...result, cutoff: cutoff.toISOString() },
      },
    });
    return result;
  });
}
