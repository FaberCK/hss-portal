import { type CanActivate, type ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCode, idSchema } from '@portal/shared';
import { type FastifyRequest } from 'fastify';
import {
  SUBSYSTEM_PERMISSION_KEY,
  type SubsystemPermissionOptions,
} from '../../common/auth/auth.decorators.js';
import { AppException, notFound } from '../../common/errors/app.exception.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { AccessService, type GrantTarget } from './access.service.js';

/**
 * Permission check for subsystem routes marked `@RequireSubsystemPermission(...)`
 * (plan.md sections 7.2 and 7.5). Runs last, after `ScopeGuard`.
 *
 *  - unknown subsystem, or one the running code does not register: 404;
 *  - subsystem switched off by a Super Admin: 403 `SUBSYSTEM_DISABLED`;
 *  - no live grant with the permission on the addressed unit or above it: 403
 *    `SUBSYSTEM_PERMISSION_DENIED` (`details.permission` names what is missing).
 *
 * The decision itself is `AccessService.hasPermission`; this guard only reads the
 * route's metadata and the addressed unit's id. Guards run before validation pipes, so
 * the id is checked to be a UUID here (400 `VALIDATION_FAILED` otherwise).
 */
@Injectable()
export class SubsystemPermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  /** Checks the caller's grants against the route's required permission. */
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const options = this.reflector.getAllAndOverride<SubsystemPermissionOptions | undefined>(
      SUBSYSTEM_PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!options) return true;

    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const user = request.user;
    if (!user) {
      throw new AppException(HttpStatus.UNAUTHORIZED, ErrorCode.AUTH_REQUIRED, 'Sign in first');
    }

    const subsystem = await this.prisma.subsystem.findUnique({
      where: { key: options.subsystem },
      select: { status: true, registered: true },
    });
    if (!subsystem || !subsystem.registered) throw notFound('Subsystem', options.subsystem);
    if (subsystem.status !== 'ACTIVE') {
      throw new AppException(
        HttpStatus.FORBIDDEN,
        ErrorCode.SUBSYSTEM_DISABLED,
        'This subsystem is disabled',
        { subsystem: options.subsystem },
      );
    }

    let target: GrantTarget | undefined;
    if (options.scope) {
      const [location, field] = options.scope.from.split(':') as [
        'param' | 'body' | 'query',
        string,
      ];
      const container = (
        location === 'param' ? request.params : location === 'body' ? request.body : request.query
      ) as Record<string, unknown> | undefined;
      const id = container?.[field];
      if (!idSchema.safeParse(id).success) {
        throw new AppException(
          HttpStatus.BAD_REQUEST,
          ErrorCode.VALIDATION_FAILED,
          `Invalid request ${location}`,
          { location, issues: [{ path: field, code: 'invalid_format', message: 'Invalid UUID' }] },
        );
      }
      target = { type: options.scope.type, id: id as string };
    }

    if (await this.access.hasPermission(user, options.subsystem, options.permission, target)) {
      return true;
    }
    throw new AppException(
      HttpStatus.FORBIDDEN,
      ErrorCode.SUBSYSTEM_PERMISSION_DENIED,
      'You do not have this permission',
      { subsystem: options.subsystem, permission: options.permission },
    );
  }
}
