import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { APP_CONFIG } from '../config/config.module.js';
import { type AppConfig } from '../config/env.js';
import { PrismaClient } from '../generated/prisma/client.js';

/**
 * The application's database client.
 *
 * Prisma 7 talks to PostgreSQL through the `pg` driver adapter (no native query engine).
 * The connection pool is created lazily on the first query, so startup does not fail
 * when the database is briefly unavailable; `/api/health/ready` reports that state.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    super({ adapter: new PrismaPg({ connectionString: config.databaseUrl }) });
  }

  /** Closes the pool on shutdown so in-flight connections are released cleanly. */
  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}

/** Transaction client handed to `$transaction` callbacks. */
export type PrismaTx = Parameters<Parameters<PrismaService['$transaction']>[0]>[0];
