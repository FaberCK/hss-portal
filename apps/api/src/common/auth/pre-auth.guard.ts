import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ErrorCode } from '@portal/shared';
import { APP_CONFIG } from '../../config/config.module.js';
import { type AppConfig } from '../../config/env.js';
import { AppException } from '../errors/app.exception.js';
import { IS_PUBLIC_KEY } from './public.decorator.js';

/**
 * TEMPORARY global guard until authentication exists (Phase 2 replaces it with
 * `JwtAuthGuard`).
 *
 * Phase 1 ships management endpoints before login exists. To keep "deny by default"
 * true from the first commit, non-public routes are refused in production and only
 * reachable in development/test, where they are needed to build and test the API.
 */
@Injectable()
export class PreAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Allows public routes always, other routes only outside production. */
  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic || this.config.nodeEnv !== 'production') return true;
    throw new AppException(
      HttpStatus.UNAUTHORIZED,
      ErrorCode.AUTH_REQUIRED,
      'Authentication is not available yet; only public routes are served in production',
    );
  }
}
