import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCode, idSchema } from '@portal/shared';
import { type FastifyRequest } from 'fastify';
import {
  MANAGED_SCOPE_KEY,
  type ManagedEntity,
  type ManagedScopeOptions,
} from '../../common/auth/auth.decorators.js';
import { AppException, notFound, unprocessable } from '../../common/errors/app.exception.js';
import { AccessService } from './access.service.js';

/** Methods that only read; everything else needs write access. */
const READ_METHODS = new Set(['GET', 'HEAD']);

/** Entity names used in 404 messages. */
const ENTITY_NAMES: Record<ManagedEntity, string> = {
  ORGANIZATION: 'Organization',
  DIVISION: 'Division',
  PROPERTY: 'Property',
  DEPARTMENT: 'Department',
  HUB: 'Hub',
  USER: 'User',
};

/**
 * Scope check for routes marked `@ManagedScope(...)` (plan.md section 7.5). Runs after
 * `RolesGuard`, so the caller already has an allowed role.
 *
 * Super Admins pass. For everyone else the addressed id is checked with
 * `AccessService.canManage` (a database query), and on `PATCH`, the body's fields with
 * `AccessService.assertEditableFields`. An id outside the scope is reported as missing
 * (404, or 422 `ORG_PARENT_NOT_FOUND` for a parent in a create body), exactly like an id
 * that does not exist, so the answer never reveals what lies outside the scope.
 *
 * Guards run before validation pipes, so the id is still raw input here: it is checked
 * to be a UUID first and rejected with the pipe's `VALIDATION_FAILED` shape otherwise.
 */
@Injectable()
export class ScopeGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly access: AccessService,
  ) {}

  /** Checks the caller's scope against the addressed entity. */
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const options = this.reflector.get<ManagedScopeOptions | undefined>(
      MANAGED_SCOPE_KEY,
      context.getHandler(),
    );
    if (!options) return true;

    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const user = request.user;
    if (!user) {
      throw new AppException(HttpStatus.UNAUTHORIZED, ErrorCode.AUTH_REQUIRED, 'Sign in first');
    }
    if (user.globalRole === 'SUPER_ADMIN') return true;

    const [location, field] = options.source.split(':') as ['param' | 'body', string];
    const container = (location === 'param' ? request.params : request.body) as
      Record<string, unknown> | undefined;
    const id = container?.[field];
    if (!idSchema.safeParse(id).success) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        ErrorCode.VALIDATION_FAILED,
        `Invalid request ${location}`,
        { location, issues: [{ path: field, code: 'invalid_format', message: 'Invalid UUID' }] },
      );
    }

    const mode = READ_METHODS.has(request.method) ? 'read' : 'write';
    const allowed = await this.access.canManage(user, options.entity, id as string, mode);
    if (!allowed) {
      if (options.deny === 'parent') {
        throw unprocessable(
          ErrorCode.ORG_PARENT_NOT_FOUND,
          `${ENTITY_NAMES[options.entity]} does not exist`,
          { parent: ENTITY_NAMES[options.entity], parentId: id },
        );
      }
      throw notFound(ENTITY_NAMES[options.entity], id as string);
    }
    // Field rules apply to a PATCH of the addressed entity itself: not to a parent named in
    // a body, nor to sub-resources such as `PUT /properties/:id/departments`.
    if (request.method === 'PATCH' && location === 'param') {
      this.access.assertEditableFields(user, options.entity, request.body);
    }
    return true;
  }
}
