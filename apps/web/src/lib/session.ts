'use client';

import { type Me, type MeAccess } from '@portal/shared';
import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '@/lib/api/client';

/** Query keys of the signed-in user's data; invalidate them after profile changes. */
export const sessionKeys = {
  me: ['me'] as const,
  access: ['me', 'access'] as const,
  sessions: ['me', 'sessions'] as const,
};

/** The signed-in user's profile (`GET /me`). */
export function useMe() {
  return useQuery({
    queryKey: sessionKeys.me,
    queryFn: (): Promise<Me> => unwrap(api.GET('/api/v1/me')),
  });
}

/**
 * What the signed-in user may do (`GET /me/access`). For building the UI only: the API
 * authorizes every request itself (plan.md section 5).
 */
export function useMeAccess() {
  return useQuery({
    queryKey: sessionKeys.access,
    queryFn: (): Promise<MeAccess> => unwrap(api.GET('/api/v1/me/access')),
  });
}
