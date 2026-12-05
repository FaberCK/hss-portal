'use client';

import { type GrantScopeType, type User } from '@portal/shared';
import { useMemo } from 'react';
import { useMe, useMeAccess } from '@/lib/session';

/** What the signed-in administrator may do, for showing or hiding controls. */
export interface AdminPermissions {
  /** Still loading `/me` or `/me/access`. */
  pending: boolean;
  /** SUPER_ADMIN or ADMIN: may open the administration. */
  isAdministrator: boolean;
  isSuperAdmin: boolean;
  /** Own user id (some actions make no sense on oneself). */
  selfId: string | undefined;
  /** Own organization (Admins create users there). */
  organizationId: string | null;
  /** Create, edit and delete organizations, divisions, properties, HUBs and catalog departments. */
  manageStructure: boolean;
  /** Edit a property (Admins: name and address of their own). */
  canEditProperty: (propertyId: string) => boolean;
  /** Choose which catalog departments a property has. */
  canManageDepartmentsOf: (propertyId: string) => boolean;
  /** Change a user's account (Admins: USER accounts only). */
  canEditUser: (user: Pick<User, 'id' | 'globalRole'>) => boolean;
  /** Levels on which this administrator can grant subsystem access. */
  grantableLevels: readonly GrantScopeType[];
}

const ALL_LEVELS: readonly GrantScopeType[] = [
  'ORGANIZATION',
  'DIVISION',
  'PROPERTY',
  'HUB',
  'DEPARTMENT',
];
const ADMIN_LEVELS: readonly GrantScopeType[] = ['PROPERTY', 'HUB', 'DEPARTMENT'];

/**
 * Mirrors the API's rules (`AccessService`) to hide controls that would only fail. This
 * is convenience, not security: the API checks every request itself, and anything shown
 * here by mistake is answered with 403/404 (plan.md section 5).
 */
export function useAdminPermissions(): AdminPermissions {
  const me = useMe();
  const access = useMeAccess();
  return useMemo(() => {
    const role = me.data?.globalRole;
    const management = access.data?.management;
    const isSuperAdmin = role === 'SUPER_ADMIN';
    const managed = (propertyId: string): boolean =>
      isSuperAdmin || (management?.propertyIds.includes(propertyId) ?? false);
    return {
      pending: me.isPending || access.isPending,
      isAdministrator: role === 'SUPER_ADMIN' || role === 'ADMIN',
      isSuperAdmin,
      selfId: me.data?.id,
      organizationId: me.data?.organizationId ?? null,
      manageStructure: isSuperAdmin,
      canEditProperty: managed,
      canManageDepartmentsOf: managed,
      canEditUser: (user) =>
        user.id !== me.data?.id &&
        (isSuperAdmin || (role === 'ADMIN' && user.globalRole === 'USER')),
      grantableLevels: isSuperAdmin ? ALL_LEVELS : ADMIN_LEVELS,
    };
  }, [me.data, me.isPending, access.data, access.isPending]);
}
