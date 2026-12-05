import { Inject, Injectable } from '@nestjs/common';
import { AuditAction, type Me, type Session, type UpdateMeInput } from '@portal/shared';
import { type AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { notFound } from '../../common/errors/app.exception.js';
import { APP_CONFIG } from '../../config/config.module.js';
import { type AppConfig } from '../../config/env.js';
import { I18nService } from '../../i18n/i18n.service.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { toLocale, toUserDto } from '../users/users.mappers.js';
import { SessionsService } from './sessions.service.js';

/**
 * The signed-in user's own profile, preferences and devices (`/me`). Everything here
 * acts on the caller only; ids come from the authenticated user, never from the request.
 */
@Injectable()
export class MeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionsService,
    private readonly audit: AuditService,
    private readonly i18n: I18nService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /**
   * Returns the profile with effective locale and time zone resolved.
   * @param userId The signed-in user.
   */
  async getProfile(userId: string): Promise<Me> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { organization: { select: { defaultLocale: true, defaultTimezone: true } } },
    });
    return {
      id: user.id,
      email: user.email,
      eid: user.eid,
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone,
      globalRole: user.globalRole,
      organizationId: user.organizationId,
      locale: toLocale(user.locale),
      timezone: user.timezone,
      effectiveLocale: this.i18n.resolveLocale(user.locale, user.organization?.defaultLocale),
      effectiveTimezone:
        user.timezone ?? user.organization?.defaultTimezone ?? this.config.i18n.defaultTimezone,
      mustChangePassword: user.mustChangePassword,
      lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    };
  }

  /**
   * Updates own name, phone and preferences (language, time zone).
   * @param user The signed-in user.
   * @param input Fields to change.
   */
  async updateProfile(user: AuthenticatedUser, input: UpdateMeInput): Promise<Me> {
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.user.findUniqueOrThrow({ where: { id: user.id } });
      const after = await tx.user.update({ where: { id: user.id }, data: input });
      await this.audit.record(tx, {
        action: AuditAction.USER_PROFILE_UPDATED,
        entityType: 'USER',
        entityId: user.id,
        before: toUserDto(before),
        after: toUserDto(after),
      });
    });
    return this.getProfile(user.id);
  }

  /**
   * Lists the caller's signed-in devices.
   * @param user The signed-in user.
   */
  listSessions(user: AuthenticatedUser): Promise<Session[]> {
    return this.sessions.list(user.id, user.sessionId);
  }

  /**
   * Signs one of the caller's devices out. 404 for unknown ids and for other users'
   * sessions (indistinguishable on purpose).
   * @param user The signed-in user.
   * @param sessionId Session (family) id from the list.
   */
  async revokeSession(user: AuthenticatedUser, sessionId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const revoked = await this.sessions.revokeFamily(user.id, sessionId, 'USER_REVOKED', tx);
      if (!revoked) throw notFound('Session', sessionId);
      await this.audit.record(tx, {
        action: AuditAction.AUTH_SESSION_REVOKED,
        entityType: 'USER',
        entityId: user.id,
        after: { sessionId, current: sessionId === user.sessionId },
      });
    });
  }
}
