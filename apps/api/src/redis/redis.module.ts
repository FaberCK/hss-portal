import { Global, Inject, Injectable, Module, type OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import { APP_CONFIG } from '../config/config.module.js';
import { type AppConfig } from '../config/env.js';

/**
 * Shared Redis connection (permission cache, rate limiting, token blacklist in later
 * phases).
 *
 * `lazyConnect` keeps startup independent of Redis availability, and a small
 * `maxRetriesPerRequest` makes commands fail fast instead of hanging a request when Redis
 * is down; readiness reporting covers the outage.
 */
@Injectable()
export class RedisService extends Redis implements OnModuleDestroy {
  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    super(config.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1 });
  }

  /** Closes the connection on shutdown. */
  onModuleDestroy(): void {
    this.disconnect();
  }
}

/** Provides {@link RedisService} to every module. */
@Global()
@Module({ providers: [RedisService], exports: [RedisService] })
export class RedisModule {}
