import { randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { AuditAction, ErrorCode, type Session as SessionDto } from '@portal/shared';
import { getRequestContext } from '../../common/context/request-context.js';
import { AppException } from '../../common/errors/app.exception.js';
import { APP_CONFIG } from '../../config/config.module.js';
import { type AppConfig } from '../../config/env.js';
import { type SessionRevokeReason } from '../../generated/prisma/client.js';
import { PrismaService, type PrismaTx } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { TokenService } from './token.service.js';

/** A freshly issued refresh token and the session family it belongs to. */
export interface IssuedRefreshToken {
  userId: string;
  familyId: string;
  refreshToken: string;
  expiresAt: Date;
}

const MS_PER_DAY = 86_400_000;

/**
 * Server-side sessions with refresh token rotation and reuse detection (plan.md section 8).
 *
 * Model: every sign-in starts a *family* (one device). Each refresh token is one row; a
 * refresh revokes the presented row (reason ROTATED) and inserts its successor in the same
 * family. Consequences:
 *
 *  - A stolen refresh token is single-use: whoever refreshes first invalidates it for the
 *    other party.
 *  - If a token that was already rotated is presented again, either the legitimate client
 *    or an attacker holds a copy. The server cannot tell which, so it revokes the whole
 *    family (REUSE_DETECTED); both must sign in again, and the event is audited.
 *  - Access tokens carry the family id, and `JwtAuthGuard` checks the family is live, so
 *    revoking a family also ends its access tokens immediately.
 *
 * The expiry slides: each rotation grants a full `REFRESH_TTL_DAYS` again, so active users
 * stay signed in and idle devices expire.
 */
@Injectable()
export class SessionsService {
  private readonly logger = new Logger(SessionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /**
   * Starts a new session family for a successful sign-in.
   * @param tx Transaction of the sign-in.
   * @param userId The signed-in user.
   */
  async start(tx: PrismaTx, userId: string): Promise<IssuedRefreshToken> {
    return this.insertToken(tx, { userId, familyId: randomUUID(), rotatedFromId: null });
  }

  /**
   * Exchanges a refresh token for a new one (rotation). Throws `AUTH_REFRESH_INVALID`
   * for unknown/expired/revoked tokens and `AUTH_REFRESH_REUSED` (after revoking the
   * family) when a rotated token is replayed.
   * @param refreshToken Raw token from the cookie.
   */
  async rotate(refreshToken: string): Promise<IssuedRefreshToken> {
    const hash = this.tokens.hashToken(refreshToken);
    const current = await this.prisma.session.findUnique({
      where: { refreshTokenHash: hash },
      select: {
        id: true,
        familyId: true,
        userId: true,
        expiresAt: true,
        revokedAt: true,
        revokeReason: true,
        user: { select: { status: true, deletedAt: true } },
      },
    });
    if (!current) throw refreshInvalid();

    if (current.revokedAt) {
      if (current.revokeReason === 'ROTATED') await this.handleReuse(current);
      throw refreshInvalid();
    }
    const userCanRefresh =
      !current.user.deletedAt &&
      (current.user.status === 'ACTIVE' || current.user.status === 'LOCKED');
    if (current.expiresAt <= new Date() || !userCanRefresh) throw refreshInvalid();

    return this.prisma
      .$transaction(async (tx) => {
        // Claim the token atomically: of two concurrent refreshes with the same token only
        // one updates the row; the other sees count 0 and is treated as a replay.
        const claimed = await tx.session.updateMany({
          where: { id: current.id, revokedAt: null },
          data: { revokedAt: new Date(), revokeReason: 'ROTATED' },
        });
        if (claimed.count === 0) {
          // Leave the transaction before revoking the family so the revocation is not
          // rolled back by the error below.
          return null;
        }
        return this.insertToken(tx, {
          userId: current.userId,
          familyId: current.familyId,
          rotatedFromId: current.id,
        });
      })
      .then(async (issued) => {
        if (issued) return issued;
        await this.handleReuse(current);
        throw refreshInvalid();
      });
  }

  /**
   * Revokes one session family of a user (sign-out, "revoke this device").
   * @param userId Owner; families of other users are never touched.
   * @param familyId Family to revoke.
   * @param reason Why.
   * @param tx Optional transaction.
   * @returns Whether a live family was revoked.
   */
  async revokeFamily(
    userId: string,
    familyId: string,
    reason: SessionRevokeReason,
    tx: PrismaTx = this.prisma,
  ): Promise<boolean> {
    const result = await tx.session.updateMany({
      where: { userId, familyId, revokedAt: null },
      data: { revokedAt: new Date(), revokeReason: reason },
    });
    return result.count > 0;
  }

  /**
   * Revokes all sessions of a user, optionally keeping one (password change keeps the
   * device that made the change).
   * @param tx Transaction of the triggering change.
   * @param userId Owner.
   * @param reason Why.
   * @param exceptFamilyId Family to keep.
   */
  async revokeAll(
    tx: PrismaTx,
    userId: string,
    reason: SessionRevokeReason,
    exceptFamilyId?: string,
  ): Promise<number> {
    const result = await tx.session.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(exceptFamilyId ? { NOT: { familyId: exceptFamilyId } } : {}),
      },
      data: { revokedAt: new Date(), revokeReason: reason },
    });
    return result.count;
  }

  /**
   * Finds the owner and family of a refresh token without changing anything (sign-out).
   * @param refreshToken Raw token from the cookie.
   */
  async findByRefreshToken(
    refreshToken: string,
  ): Promise<{ userId: string; familyId: string } | null> {
    return this.prisma.session.findUnique({
      where: { refreshTokenHash: this.tokens.hashToken(refreshToken) },
      select: { userId: true, familyId: true },
    });
  }

  /**
   * Lists the live session families (devices) of a user.
   * @param userId Owner.
   * @param currentFamilyId Family of the calling request, flagged `current`.
   */
  async list(userId: string, currentFamilyId: string): Promise<SessionDto[]> {
    const live = await this.prisma.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    if (live.length === 0) return [];
    // The family's first token tells when the user signed in on that device.
    const starts = await this.prisma.session.groupBy({
      by: ['familyId'],
      where: { familyId: { in: live.map((row) => row.familyId) } },
      _min: { createdAt: true },
    });
    const startedAt = new Map(starts.map((row) => [row.familyId, row._min.createdAt]));
    return live.map((row) => ({
      id: row.familyId,
      userAgent: row.userAgent,
      ip: row.ip,
      createdAt: (startedAt.get(row.familyId) ?? row.createdAt).toISOString(),
      lastUsedAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      current: row.familyId === currentFamilyId,
    }));
  }

  private async insertToken(
    tx: PrismaTx,
    input: { userId: string; familyId: string; rotatedFromId: string | null },
  ): Promise<IssuedRefreshToken> {
    const refreshToken = this.tokens.generateOpaqueToken();
    const expiresAt = new Date(Date.now() + this.config.auth.refreshTtlDays * MS_PER_DAY);
    const context = getRequestContext();
    await tx.session.create({
      data: {
        familyId: input.familyId,
        userId: input.userId,
        refreshTokenHash: this.tokens.hashToken(refreshToken),
        rotatedFromId: input.rotatedFromId,
        expiresAt,
        ip: context?.ip ?? null,
        userAgent: context?.userAgent ?? null,
      },
    });
    return { userId: input.userId, familyId: input.familyId, refreshToken, expiresAt };
  }

  /** Revokes the family of a replayed token and records the incident. */
  private async handleReuse(token: { userId: string; familyId: string }): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const revoked = await this.revokeFamily(token.userId, token.familyId, 'REUSE_DETECTED', tx);
      await this.audit.record(tx, {
        action: AuditAction.AUTH_REFRESH_REUSE_DETECTED,
        entityType: 'USER',
        entityId: token.userId,
        after: { sessionId: token.familyId, familyWasLive: revoked },
      });
    });
    this.logger.warn(`Refresh token reuse detected; session family revoked`);
    throw new AppException(
      HttpStatus.UNAUTHORIZED,
      ErrorCode.AUTH_REFRESH_REUSED,
      'Refresh token reuse detected; the session was revoked',
    );
  }
}

function refreshInvalid(): AppException {
  return new AppException(
    HttpStatus.UNAUTHORIZED,
    ErrorCode.AUTH_REFRESH_INVALID,
    'The refresh token is invalid or expired; sign in again',
  );
}
