import { HttpStatus, Injectable } from '@nestjs/common';
import { ErrorCode } from '@portal/shared';
import { RedisService } from '../../redis/redis.module.js';
import { AppException } from '../errors/app.exception.js';

/** Outcome of counting one event against a limit. */
export interface RateLimitResult {
  /** Events in the current window, including this one. */
  count: number;
  /** True while `count` is within the limit. */
  allowed: boolean;
  /** Seconds until the window resets. */
  retryAfterSeconds: number;
}

/** Prefix of every rate-limit key in Redis. */
const KEY_PREFIX = 'rl:';

/**
 * Fixed-window counters in Redis (plan.md section 8: rate limiting per IP and per account).
 *
 * Redis keeps the counters shared between API instances and survives API restarts. A
 * fixed window is simple and good enough for brute-force protection; precision at window
 * edges does not matter here.
 */
@Injectable()
export class RateLimiterService {
  constructor(private readonly redis: RedisService) {}

  /**
   * Counts one event and reports whether it is within the limit.
   * @param key Counter name, e.g. `login:ip:1.2.3.4`. Must not contain secrets.
   * @param limit Allowed events per window.
   * @param windowSeconds Window length.
   */
  async hit(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
    const redisKey = KEY_PREFIX + key;
    // INCR and EXPIRE NX in one round trip; NX keeps the window anchored at its first event.
    const results = await this.redis
      .multi()
      .incr(redisKey)
      .expire(redisKey, windowSeconds, 'NX')
      .ttl(redisKey)
      .exec();
    const count = Number(results?.[0]?.[1] ?? 0);
    const ttl = Number(results?.[2]?.[1] ?? windowSeconds);
    return {
      count,
      allowed: count <= limit,
      retryAfterSeconds: ttl > 0 ? ttl : windowSeconds,
    };
  }

  /**
   * Reads a counter without changing it.
   * @param key Counter name.
   */
  async peek(key: string): Promise<{ count: number; retryAfterSeconds: number }> {
    const redisKey = KEY_PREFIX + key;
    const [count, ttl] = await Promise.all([this.redis.get(redisKey), this.redis.ttl(redisKey)]);
    return { count: Number(count ?? 0), retryAfterSeconds: Math.max(ttl, 0) };
  }

  /**
   * Deletes a counter (e.g. failed sign-ins after a successful one).
   * @param key Counter name.
   */
  async reset(key: string): Promise<void> {
    await this.redis.del(KEY_PREFIX + key);
  }

  /**
   * Counts one event and throws 429 `RATE_LIMITED` when over the limit.
   * @param key Counter name.
   * @param limit Allowed events per window.
   * @param windowSeconds Window length.
   */
  async consume(key: string, limit: number, windowSeconds: number): Promise<void> {
    const result = await this.hit(key, limit, windowSeconds);
    if (!result.allowed) {
      throw new AppException(
        HttpStatus.TOO_MANY_REQUESTS,
        ErrorCode.RATE_LIMITED,
        'Too many requests',
        {
          retryAfterSeconds: result.retryAfterSeconds,
        },
      );
    }
  }
}
