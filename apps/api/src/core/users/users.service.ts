import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AuditAction,
  type CreateUserInput,
  ErrorCode,
  type GlobalRole,
  type ListUsersQuery,
  type Paginated,
  type UpdateUserInput,
  type User,
} from '@portal/shared';
import { type AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import { AppException, conflict, notFound } from '../../common/errors/app.exception.js';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service.js';
import { type Prisma } from '../../generated/prisma/client.js';
import { PrismaService, type PrismaTx } from '../../prisma/prisma.service.js';
import { AccessService } from '../access/access.service.js';
import { AuditService } from '../audit/audit.service.js';
import { AccountLinksService } from '../auth/account-links.service.js';
import { accountFailureKey } from '../auth/auth.service.js';
import { SessionsService } from '../auth/sessions.service.js';
import { lockActiveParent, pageArgs } from '../org/org-integrity.js';
import { MembershipsService } from './memberships.service.js';
import { toUserDto } from './users.mappers.js';

const ENTITY = 'USER';

/** Relation needed to address e-mails in the user's locale. */
const WITH_ORG_LOCALE = { organization: { select: { defaultLocale: true } } } as const;

/**
 * User management by administrators (plan.md sections 6.2 and 10).
 *
 * Who may call what is decided by `RolesGuard`/`ScopeGuard` and `AccessService`: lists
 * are filtered by the caller's scope in the query; single-user routes are scope-checked
 * before they get here; Admin-specific limits on create/update (USER accounts only, no
 * role changes, membership required) come from `AccessService` as well.
 *
 * Invariants protected here:
 *  - accounts are created INVITED and activated by the invitee (plan.md section 15 q6);
 *  - the portal always keeps at least one ACTIVE Super Admin;
 *  - administrators cannot disable themselves or change their own role (no accidental
 *    lock-out, no self-escalation path).
 */
@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly links: AccountLinksService,
    private readonly sessions: SessionsService,
    private readonly rateLimiter: RateLimiterService,
    private readonly access: AccessService,
    private readonly memberships: MembershipsService,
  ) {}

  /**
   * Lists non-deleted users with filters and search (name, e-mail or EID), restricted to
   * the caller's scope.
   * @param query Parsed list query.
   * @param actor The signed-in caller.
   */
  async list(query: ListUsersQuery, actor: AuthenticatedUser): Promise<Paginated<User>> {
    const scope = await this.access.scopeOf(actor);
    const filters: Prisma.UserWhereInput = {
      deletedAt: null,
      status: query.status,
      globalRole: query.globalRole,
      organizationId: query.organizationId,
      ...(query.missingEid === true ? { eid: null } : {}),
      ...(query.missingEid === false ? { eid: { not: null } } : {}),
      // Membership filters are ANDed with the scope below, so an Admin asking for a
      // property outside their scope simply gets an empty list. `departmentId` is a
      // catalog department: users working in it at any (or the given) property.
      ...(query.propertyId || query.departmentId
        ? {
            memberships: {
              some: {
                propertyDepartment: {
                  deletedAt: null,
                  ...(query.propertyId ? { propertyId: query.propertyId } : {}),
                  ...(query.departmentId ? { departmentId: query.departmentId } : {}),
                },
              },
            },
          }
        : {}),
      ...(query.search
        ? {
            OR: [
              { email: { contains: query.search, mode: 'insensitive' } },
              { eid: { contains: query.search, mode: 'insensitive' } },
              { firstName: { contains: query.search, mode: 'insensitive' } },
              { lastName: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const where: Prisma.UserWhereInput = { AND: [filters, this.access.userWhere(scope)] };
    // `nulls` is only valid on nullable columns (Prisma rejects it elsewhere at runtime).
    const primary: Prisma.UserOrderByWithRelationInput[] =
      query.sort === 'lastName'
        ? [{ lastName: query.order }, { firstName: query.order }]
        : query.sort === 'lastLoginAt' || query.sort === 'eid'
          ? [{ [query.sort]: { sort: query.order, nulls: 'last' } }]
          : [{ [query.sort]: query.order }];
    const orderBy = [...primary, { id: 'asc' as const }];
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({ where, orderBy, ...pageArgs(query) }),
      this.prisma.user.count({ where }),
    ]);
    return { items: rows.map(toUserDto), total, page: query.page, pageSize: query.pageSize };
  }

  /** Returns one user; 404 if missing or deleted. */
  async get(id: string): Promise<User> {
    const row = await this.prisma.user.findFirst({ where: { id, deletedAt: null } });
    if (!row) throw notFound('User', id);
    return toUserDto(row);
  }

  /**
   * Creates an INVITED account and e-mails the invitation. If the mail cannot be sent the
   * account still exists (503 with `details.userId`); re-send with `POST /users/:id/invite`.
   * @param input New user's data.
   * @param actor Administrator creating the account.
   */
  async create(input: CreateUserInput, actor: AuthenticatedUser): Promise<User> {
    this.access.assertMayCreateUser(actor, input);
    const scope = await this.access.scopeOf(actor);
    const created = await this.prisma.$transaction(async (tx) => {
      if (input.organizationId) {
        await lockActiveParent(tx, 'organizations', input.organizationId, 'Organization');
      }
      // Soft-deleted accounts keep their address: one e-mail always means one person in
      // the audit log.
      if ((await tx.user.count({ where: { email: input.email } })) > 0) {
        throw conflict(ErrorCode.USER_EMAIL_TAKEN, 'The e-mail is already used', {
          email: input.email,
        });
      }
      await assertEidFree(tx, input.eid);
      const row = await tx.user.create({
        data: {
          email: input.email,
          eid: input.eid,
          firstName: input.firstName,
          lastName: input.lastName,
          phone: input.phone ?? null,
          globalRole: input.globalRole,
          organizationId: input.organizationId ?? null,
          locale: input.locale ?? null,
          timezone: input.timezone ?? null,
          status: 'INVITED',
        },
        include: WITH_ORG_LOCALE,
      });
      await this.audit.record(tx, {
        action: AuditAction.USER_CREATED,
        entityType: ENTITY,
        entityId: row.id,
        after: toUserDto(row),
      });
      if (input.memberships?.length) {
        // Same transaction: an Admin's new user is never visible without its membership.
        await this.memberships.replaceInTx(tx, row.id, input.memberships, scope);
      }
      return row;
    });

    await this.sendInvitation(created, actor);
    return toUserDto(created);
  }

  /**
   * Updates profile fields and/or the role.
   * @param id Target user.
   * @param input Fields to change.
   * @param actor Administrator making the change.
   */
  async update(id: string, input: UpdateUserInput, actor: AuthenticatedUser): Promise<User> {
    this.access.assertMayUpdateUser(actor, input);
    let scopesChanged = false;
    const updated = await this.prisma.$transaction(async (tx) => {
      const before = await this.lockUser(tx, id);
      // Accounts from before Phase 6a get their EID with the next save: it is a login name
      // now, and the users list flags accounts without one.
      if (before.eid === null && input.eid === undefined) {
        throw new AppException(
          HttpStatus.UNPROCESSABLE_ENTITY,
          ErrorCode.USER_EID_REQUIRED,
          'Set an EID for this account',
        );
      }
      if (input.eid !== undefined && input.eid !== before.eid) {
        await assertEidFree(tx, input.eid, id);
      }
      const roleChanges = input.globalRole !== undefined && input.globalRole !== before.globalRole;
      if (roleChanges) {
        if (id === actor.id) {
          throw selfModification('Administrators cannot change their own role');
        }
        if (input.globalRole !== 'SUPER_ADMIN' && !before.organizationId) {
          // Only Super Admins may live outside an organization.
          throw new AppException(
            HttpStatus.BAD_REQUEST,
            ErrorCode.VALIDATION_FAILED,
            'Users without an organization can only be SUPER_ADMIN',
            {
              location: 'body',
              issues: [{ path: 'globalRole', code: 'custom', message: 'organization required' }],
            },
          );
        }
        if (before.globalRole === 'SUPER_ADMIN') await this.assertNotLastSuperAdmin(tx, id);
      }
      const after = await tx.user.update({ where: { id }, data: input });
      // Scopes belong to the ADMIN role: leaving it removes them, so a later promotion
      // starts from an empty scope instead of reviving an old one.
      let removedScopes = 0;
      if (roleChanges && before.globalRole === 'ADMIN') {
        removedScopes = (await tx.adminScope.deleteMany({ where: { userId: id } })).count;
      }
      scopesChanged = roleChanges;
      await this.audit.record(tx, {
        action: AuditAction.USER_UPDATED,
        entityType: ENTITY,
        entityId: id,
        before: toUserDto(before),
        after: {
          ...toUserDto(after),
          ...(removedScopes > 0 && { removedAdminScopes: removedScopes }),
        },
      });
      return toUserDto(after);
    });
    if (scopesChanged) await this.access.invalidate();
    return updated;
  }

  /**
   * Disables an account and signs it out everywhere.
   * @param id Target user.
   * @param actor Administrator.
   */
  async disable(id: string, actor: AuthenticatedUser): Promise<User> {
    if (id === actor.id) throw selfModification('Administrators cannot disable themselves');
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockUser(tx, id);
      if (before.status === 'DISABLED') throw invalidStatus(before.status);
      if (before.globalRole === 'SUPER_ADMIN') await this.assertNotLastSuperAdmin(tx, id);
      const after = await tx.user.update({
        where: { id },
        data: { status: 'DISABLED', lockedUntil: null },
      });
      const revoked = await this.sessions.revokeAll(tx, id, 'ACCOUNT_DISABLED');
      // Pending invitations of a disabled account must not activate it.
      await tx.invitation.updateMany({
        where: { userId: id, acceptedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.audit.record(tx, {
        action: AuditAction.USER_DISABLED,
        entityType: ENTITY,
        entityId: id,
        before: toUserDto(before),
        after: { ...toUserDto(after), revokedTokens: revoked },
      });
      return toUserDto(after);
    });
  }

  /**
   * Re-enables a DISABLED account (back to ACTIVE, or INVITED if it never set a password)
   * or unlocks a LOCKED one.
   * @param id Target user.
   */
  async enable(id: string): Promise<User> {
    const result = await this.prisma.$transaction(async (tx) => {
      const before = await this.lockUser(tx, id);
      if (before.status !== 'DISABLED' && before.status !== 'LOCKED') {
        throw invalidStatus(before.status);
      }
      const status = before.passwordHash ? 'ACTIVE' : 'INVITED';
      const after = await tx.user.update({
        where: { id },
        data: { status, lockedUntil: null, failedLoginCount: 0 },
      });
      await this.audit.record(tx, {
        action: AuditAction.USER_ENABLED,
        entityType: ENTITY,
        entityId: id,
        before: toUserDto(before),
        after: toUserDto(after),
      });
      return after;
    });
    // Unlocking must also clear the failure window, or the next sign-in is refused again.
    await this.rateLimiter.reset(accountFailureKey(result.id));
    return toUserDto(result);
  }

  /**
   * E-mails the user a password reset link (e.g. on request by phone).
   * @param id Target user (ACTIVE or LOCKED).
   */
  async sendPasswordReset(id: string): Promise<void> {
    const user = await this.prisma.user.findFirst({
      where: { id, deletedAt: null },
      include: WITH_ORG_LOCALE,
    });
    if (!user) throw notFound('User', id);
    if (user.status !== 'ACTIVE' && user.status !== 'LOCKED') throw invalidStatus(user.status);
    await this.audit.record(this.prisma, {
      action: AuditAction.AUTH_PASSWORD_RESET_REQUESTED,
      entityType: ENTITY,
      entityId: id,
      after: { requestedBy: 'admin' },
    });
    await this.links.sendPasswordReset(user, { bestEffort: false });
  }

  /**
   * Sends a new invitation to an INVITED user; older links stop working.
   * @param id Target user.
   * @param actor Administrator.
   */
  async resendInvitation(id: string, actor: AuthenticatedUser): Promise<void> {
    const user = await this.prisma.user.findFirst({
      where: { id, deletedAt: null },
      include: WITH_ORG_LOCALE,
    });
    if (!user) throw notFound('User', id);
    if (user.status !== 'INVITED') throw invalidStatus(user.status);
    await this.sendInvitation(user, actor);
  }

  private async sendInvitation(
    user: {
      id: string;
      email: string;
      firstName: string;
      locale: string | null;
      organization: { defaultLocale: string } | null;
    },
    actor: AuthenticatedUser,
  ): Promise<void> {
    const inviter = await this.prisma.user.findUniqueOrThrow({
      where: { id: actor.id },
      select: { id: true, firstName: true, lastName: true },
    });
    await this.audit.record(this.prisma, {
      action: AuditAction.USER_INVITED,
      entityType: ENTITY,
      entityId: user.id,
      after: { email: user.email },
    });
    try {
      await this.links.sendInvitation(user, inviter);
    } catch (error) {
      if (error instanceof AppException) {
        // Tell the client which account exists, so it can retry the invitation.
        throw new AppException(error.getStatus(), error.code, error.message, {
          ...error.details,
          userId: user.id,
        });
      }
      throw error;
    }
  }

  /** Locks the user row for the rest of the transaction; 404 if missing or deleted. */
  private async lockUser(tx: PrismaTx, id: string) {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM users WHERE id = ${id}::uuid AND deleted_at IS NULL FOR UPDATE`;
    if (rows.length === 0) throw notFound('User', id);
    return tx.user.findUniqueOrThrow({ where: { id } });
  }

  /**
   * Refuses to remove the last ACTIVE Super Admin. All Super Admin rows are locked first,
   * so two concurrent demotions cannot each believe the other one remains.
   */
  private async assertNotLastSuperAdmin(tx: PrismaTx, leavingId: string): Promise<void> {
    const role: GlobalRole = 'SUPER_ADMIN';
    const rows = await tx.$queryRaw<Array<{ id: string; status: string }>>`
      SELECT id, status::text AS status FROM users
      WHERE global_role = ${role}::global_role AND deleted_at IS NULL
      FOR UPDATE`;
    const remaining = rows.filter((row) => row.id !== leavingId && row.status === 'ACTIVE');
    if (remaining.length === 0) {
      throw conflict(
        ErrorCode.USER_LAST_SUPER_ADMIN,
        'At least one active Super Admin must remain',
      );
    }
  }
}

function selfModification(message: string): AppException {
  return new AppException(HttpStatus.FORBIDDEN, ErrorCode.USER_SELF_MODIFICATION, message);
}

function invalidStatus(status: string): AppException {
  return conflict(ErrorCode.USER_INVALID_STATUS, `Not possible while the user is ${status}`, {
    status,
  });
}

/**
 * Fails with `USER_EID_TAKEN` if another account, deleted ones included, uses the EID
 * (like e-mail addresses: one login name always means one person in the audit log).
 * The unique index backs this up against concurrent requests.
 * @param tx Transaction client.
 * @param eid Normalized (upper-case) EID.
 * @param exceptId The account being updated.
 */
export async function assertEidFree(tx: PrismaTx, eid: string, exceptId?: string): Promise<void> {
  const taken = await tx.user.count({
    where: { eid, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
  });
  if (taken > 0) {
    throw conflict(ErrorCode.USER_EID_TAKEN, 'The EID is already used', { eid });
  }
}
