import { AsyncLocalStorage } from 'node:async_hooks';
import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { type FastifyRequest } from 'fastify';
import { Observable } from 'rxjs';

/** Who made the current request and from where; recorded with every audit entry. */
export interface RequestContext {
  /** Signed-in user (set by JwtAuthGuard); null on public routes. */
  actorUserId: string | null;
  /** Client IP (from X-Forwarded-For, Fastify `trustProxy` is on). */
  ip: string | null;
  /** Raw User-Agent header, truncated. */
  userAgent: string | null;
}

const storage = new AsyncLocalStorage<RequestContext>();

/**
 * Returns the context of the request being handled, or `undefined` outside a request
 * (seed scripts, background jobs).
 */
export function getRequestContext(): RequestContext | undefined {
  return storage.getStore();
}

/** Longest User-Agent kept in audit records; real ones are far shorter. */
const MAX_USER_AGENT_LENGTH = 512;

/**
 * Captures the request context for the rest of the request's async call chain.
 *
 * AsyncLocalStorage (instead of passing the request around) lets services deep in the
 * call graph, such as the audit service, read the actor without every method signature
 * carrying it. The handler is subscribed inside `storage.run()`, so all of its async
 * continuations see the context.
 */
@Injectable()
export class RequestContextInterceptor implements NestInterceptor {
  /** Runs the handler inside the request's context. */
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const userAgent = request.headers['user-agent'];
    const requestContext: RequestContext = {
      // Guards run before interceptors, so JwtAuthGuard has already resolved the user.
      actorUserId: request.user?.id ?? null,
      ip: request.ip ?? null,
      userAgent: typeof userAgent === 'string' ? userAgent.slice(0, MAX_USER_AGENT_LENGTH) : null,
    };

    return new Observable((subscriber) =>
      storage.run(requestContext, () => next.handle().subscribe(subscriber)),
    );
  }
}

/**
 * Runs `fn` with an explicit context; for tests and non-HTTP entry points.
 * @param context Context to expose to `fn`.
 * @param fn Work to run.
 */
export function runWithRequestContext<T>(context: RequestContext, fn: () => T): T {
  return storage.run(context, fn);
}
