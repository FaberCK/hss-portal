'use client';

import {
  type AdminScopeList,
  type GrantList,
  type ListUsersQuery,
  type MembershipList,
  type OrgTree,
  type Paginated,
  type SubsystemList,
  type User,
} from '@portal/shared';
import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/lib/api/client';

/**
 * Query keys of the administration. Everything starts with `admin`, so a change can
 * refresh all admin data with one `invalidateQueries({ queryKey: adminKeys.all })`
 * (simple and correct: a structure change can alter lists, scopes and names anywhere).
 */
export const adminKeys = {
  all: ['admin'] as const,
  tree: ['admin', 'tree'] as const,
  hubs: ['admin', 'hubs'] as const,
  /** The department catalog (optionally searched). */
  departments: (search: string) => ['admin', 'departments', search] as const,
  /** Catalog and assigned departments of one property. */
  propertyDepartments: (id: string) => ['admin', 'property-departments', id] as const,
  subsystems: ['admin', 'subsystems'] as const,
  /** Roles and permissions of one subsystem. */
  subsystemCatalog: (key: string) => ['admin', 'subsystems', key] as const,
  /** One page of users. */
  users: (query: Partial<ListUsersQuery>) => ['admin', 'users', query] as const,
  /** One user. */
  user: (id: string) => ['admin', 'user', id] as const,
  /** A user's memberships. */
  memberships: (id: string) => ['admin', 'user', id, 'memberships'] as const,
  /** An Admin's scope entries. */
  adminScopes: (id: string) => ['admin', 'user', id, 'admin-scopes'] as const,
  /** A user's subsystem grants. */
  grants: (id: string) => ['admin', 'user', id, 'grants'] as const,
  /** One page of audit entries. */
  audit: (query: object) => ['admin', 'audit', query] as const,
};

/** The structure tree, filtered by the caller's scope on the API. */
export function useOrgTree() {
  return useQuery({
    queryKey: adminKeys.tree,
    queryFn: (): Promise<OrgTree> => unwrap(api.GET('/api/v1/org/tree')),
  });
}

/** Registered subsystems. */
export function useSubsystems() {
  return useQuery({
    queryKey: adminKeys.subsystems,
    queryFn: (): Promise<SubsystemList> => unwrap(api.GET('/api/v1/subsystems')),
  });
}

/**
 * Roles and permissions of one subsystem.
 * @param key Subsystem key; nothing is loaded while it is undefined.
 */
export function useSubsystemCatalog(key: string | undefined) {
  return useQuery({
    queryKey: adminKeys.subsystemCatalog(key ?? ''),
    enabled: key !== undefined,
    queryFn: async () => {
      const path = { key: key ?? '' };
      const [roles, permissions] = await Promise.all([
        unwrap(api.GET('/api/v1/subsystems/{key}/roles', { params: { path } })),
        unwrap(api.GET('/api/v1/subsystems/{key}/permissions', { params: { path } })),
      ]);
      return { roles: roles.items, permissions: permissions.items };
    },
  });
}

/**
 * One page of users.
 * @param query Filters, sorting and page.
 */
export function useUsers(query: Partial<ListUsersQuery>) {
  return useQuery({
    queryKey: adminKeys.users(query),
    queryFn: (): Promise<Paginated<User>> => {
      // Booleans travel as "true"/"false" in the query string.
      const { missingEid, ...rest } = query;
      const params = {
        query: { ...rest, ...(missingEid === undefined ? {} : { missingEid: String(missingEid) }) },
      };
      return unwrap(api.GET('/api/v1/users', { params }));
    },
    placeholderData: (previous) => previous,
  });
}

/**
 * One user.
 * @param id User id.
 */
export function useUser(id: string) {
  return useQuery({
    queryKey: adminKeys.user(id),
    queryFn: (): Promise<User> =>
      unwrap(api.GET('/api/v1/users/{id}', { params: { path: { id } } })),
  });
}

/**
 * A user's department memberships (those the caller can see).
 * @param id User id.
 */
export function useMemberships(id: string) {
  return useQuery({
    queryKey: adminKeys.memberships(id),
    queryFn: (): Promise<MembershipList> =>
      unwrap(api.GET('/api/v1/users/{id}/memberships', { params: { path: { id } } })),
  });
}

/**
 * An Admin's scope entries (Super Admins only).
 * @param id User id.
 * @param enabled Load only when the caller may read them.
 */
export function useAdminScopes(id: string, enabled: boolean) {
  return useQuery({
    queryKey: adminKeys.adminScopes(id),
    enabled,
    queryFn: (): Promise<AdminScopeList> =>
      unwrap(api.GET('/api/v1/users/{id}/admin-scopes', { params: { path: { id } } })),
  });
}

/**
 * A user's subsystem grants (those the caller can see).
 * @param id User id.
 */
export function useGrants(id: string) {
  return useQuery({
    queryKey: adminKeys.grants(id),
    queryFn: (): Promise<GrantList> =>
      unwrap(api.GET('/api/v1/users/{id}/subsystem-grants', { params: { path: { id } } })),
  });
}
