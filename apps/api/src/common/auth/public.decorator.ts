import { SetMetadata } from '@nestjs/common';

/** Metadata key set by {@link Public}. */
export const IS_PUBLIC_KEY = 'portal:isPublic';

/**
 * Marks a route as reachable without authentication (health probes, login, ...).
 * Every other route requires an authenticated user: deny by default (plan.md section 7).
 */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC_KEY, true);
