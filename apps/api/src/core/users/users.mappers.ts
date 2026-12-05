import { isSupportedLocale, type Locale, type User } from '@portal/shared';
import { type User as UserRow } from '../../generated/prisma/client.js';

/**
 * Converts a user row to the admin DTO. The password hash and lockout counters never
 * leave the API; audit snapshots use this DTO too, so hashes never reach the audit log.
 * @param row User row.
 */
export function toUserDto(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    eid: row.eid,
    firstName: row.firstName,
    lastName: row.lastName,
    phone: row.phone,
    status: row.status,
    globalRole: row.globalRole,
    organizationId: row.organizationId,
    locale: toLocale(row.locale),
    timezone: row.timezone,
    mustChangePassword: row.mustChangePassword,
    lockedUntil: row.lockedUntil?.toISOString() ?? null,
    lastLoginAt: row.lastLoginAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Narrows a stored locale to a supported one (a locale removed from the registry reads
 * as "no preference" instead of breaking responses).
 * @param value Stored value.
 */
export function toLocale(value: string | null): Locale | null {
  return isSupportedLocale(value) ? value : null;
}
