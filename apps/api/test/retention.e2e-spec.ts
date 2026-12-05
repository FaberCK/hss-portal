import { randomUUID } from 'node:crypto';
import { AuditAction } from '@portal/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { purgeExpiredTokens } from '../src/core/retention/purge-expired.js';
import { createTestApp, createUser, resetState, type TestApp } from './support/app.js';

const DAY = 24 * 60 * 60 * 1000;

/** Daily purge of ended sessions and links (plan.md Phase 7, section 15 Q9). */
describe('token retention (e2e)', () => {
  let t: TestApp;
  const now = new Date();
  const daysAgo = (days: number) => new Date(now.getTime() - days * DAY);

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.app.close();
  });
  beforeEach(async () => {
    await resetState(t);
  });

  /** Inserts one session row of a family. */
  async function session(
    userId: string,
    familyId: string,
    data: { expiresAt: Date; revokedAt?: Date },
  ): Promise<string> {
    const row = await t.prisma.session.create({
      data: { userId, familyId, refreshTokenHash: randomUUID(), ...data },
    });
    return row.id;
  }

  it('deletes whole session families that ended more than 30 days ago, nothing live', async () => {
    const user = await createUser(t);
    // Ended 40 days ago: one rotated row, one that expired.
    const dead = randomUUID();
    await session(user.id, dead, { expiresAt: daysAgo(40), revokedAt: daysAgo(45) });
    await session(user.id, dead, { expiresAt: daysAgo(40) });
    // Still signed in; its old rotated row must stay for reuse detection.
    const live = randomUUID();
    const rotated = await session(user.id, live, {
      expiresAt: daysAgo(35),
      revokedAt: daysAgo(40),
    });
    const current = await session(user.id, live, { expiresAt: new Date(now.getTime() + DAY) });
    // Signed out 10 days ago: kept until the retention period has passed.
    const recent = randomUUID();
    const recentRow = await session(user.id, recent, {
      expiresAt: new Date(now.getTime() + DAY),
      revokedAt: daysAgo(10),
    });

    const result = await purgeExpiredTokens(t.prisma, now);
    expect(result.sessions).toBe(2);
    const left = await t.prisma.session.findMany({ select: { id: true } });
    expect(left.map((r) => r.id).sort()).toEqual([rotated, current, recentRow].sort());
  });

  it('deletes used, revoked and expired links after 30 days and keeps pending ones', async () => {
    const user = await createUser(t);
    const hash = () => randomUUID();
    const future = new Date(now.getTime() + DAY);
    await t.prisma.passwordResetToken.createMany({
      data: [
        { userId: user.id, tokenHash: hash(), expiresAt: daysAgo(39), usedAt: daysAgo(40) },
        { userId: user.id, tokenHash: hash(), expiresAt: daysAgo(10) },
        { userId: user.id, tokenHash: hash(), expiresAt: future },
      ],
    });
    const change = { userId: user.id, newEmail: 'new@example.test' };
    await t.prisma.emailChangeToken.createMany({
      data: [
        { ...change, tokenHash: hash(), expiresAt: future, revokedAt: daysAgo(31) },
        { ...change, tokenHash: hash(), expiresAt: daysAgo(31) },
        { ...change, tokenHash: hash(), expiresAt: future },
      ],
    });
    const invite = { userId: user.id, email: user.email, locale: 'en' };
    await t.prisma.invitation.createMany({
      data: [
        { ...invite, tokenHash: hash(), expiresAt: daysAgo(20), acceptedAt: daysAgo(33) },
        { ...invite, tokenHash: hash(), expiresAt: daysAgo(60) },
        { ...invite, tokenHash: hash(), expiresAt: future },
      ],
    });

    expect(await purgeExpiredTokens(t.prisma, now)).toEqual({
      sessions: 0,
      passwordResetTokens: 1,
      emailChangeTokens: 2,
      invitations: 2,
    });
    expect(await t.prisma.passwordResetToken.count()).toBe(2);
    expect(await t.prisma.emailChangeToken.count()).toBe(1);
    expect(await t.prisma.invitation.count()).toBe(1);
    // The account itself is untouched.
    expect(await t.prisma.user.count({ where: { id: user.id } })).toBe(1);
  });

  it('records each run in the audit log as a system action', async () => {
    const user = await createUser(t);
    await session(user.id, randomUUID(), { expiresAt: daysAgo(31) });
    await purgeExpiredTokens(t.prisma, now);
    // A second run finds nothing and still leaves a trace.
    expect(await purgeExpiredTokens(t.prisma, now)).toEqual({
      sessions: 0,
      passwordResetTokens: 0,
      emailChangeTokens: 0,
      invitations: 0,
    });
    const entries = await t.prisma.auditLog.findMany({
      where: { action: AuditAction.SYSTEM_TOKENS_PURGED },
      orderBy: { createdAt: 'asc' },
    });
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      entityType: 'SYSTEM',
      entityId: null,
      actorUserId: null,
      after: { sessions: 1, cutoff: daysAgo(30).toISOString() },
    });
  });
});
