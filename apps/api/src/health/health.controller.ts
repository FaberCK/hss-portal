import { Controller, Get, HttpStatus, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ErrorCode } from '@portal/shared';
import { Public } from '../common/auth/public.decorator.js';
import { AppException } from '../common/errors/app.exception.js';
import { ApiErrors } from '../common/swagger/api-errors.decorator.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../redis/redis.module.js';

/** Response body of the liveness probe. */
export interface LivenessResponse {
  /** Always `"ok"` when the process can serve HTTP. */
  status: 'ok';
}

/** Result of one dependency check. */
export type DependencyStatus = 'up' | 'down';

/** Response body of the readiness probe. */
export interface ReadinessResponse {
  /** `"ok"` when every dependency is up. */
  status: 'ok';
  /** Per-dependency status. */
  checks: { database: DependencyStatus; redis: DependencyStatus };
}

/** A dependency that does not answer within this time counts as down. */
const CHECK_TIMEOUT_MS = 2000;

/**
 * Resolves to `up` when the check succeeds within {@link CHECK_TIMEOUT_MS}, `down` otherwise.
 * Never rejects, so one failing dependency does not hide the status of the other.
 */
async function probe(check: () => Promise<unknown>): Promise<DependencyStatus> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), CHECK_TIMEOUT_MS);
  });
  try {
    await Promise.race([check(), timeout]);
    return 'up';
  } catch {
    return 'down';
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Health endpoints used by Docker healthchecks, Caddy and deploy smoke tests.
 *
 * Version-neutral so the probe URLs (`/api/health`, `/api/health/ready`) never change
 * between API versions. Public: probes run without credentials.
 */
@ApiTags('health')
@Public()
@Controller({ path: 'health', version: VERSION_NEUTRAL })
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  /**
   * Liveness: the process is up and the HTTP stack responds. Deliberately checks no
   * dependencies, so a database outage does not make the orchestrator restart the API.
   */
  @Get()
  @ApiOperation({ summary: 'Liveness probe' })
  liveness(): LivenessResponse {
    return { status: 'ok' };
  }

  /** Readiness: PostgreSQL and Redis answer. 503 SERVICE_UNAVAILABLE otherwise. */
  @Get('ready')
  @ApiOperation({ summary: 'Readiness probe (database and Redis)' })
  @ApiOkResponse({ description: '{ status: "ok", checks: { database, redis } }' })
  @ApiErrors(HttpStatus.SERVICE_UNAVAILABLE)
  async readiness(): Promise<ReadinessResponse> {
    const [database, redis] = await Promise.all([
      probe(() => this.prisma.$queryRaw`SELECT 1`),
      probe(() => this.redis.ping()),
    ]);
    const checks = { database, redis };
    if (database === 'down' || redis === 'down') {
      throw new AppException(
        HttpStatus.SERVICE_UNAVAILABLE,
        ErrorCode.SERVICE_UNAVAILABLE,
        'A dependency is not available',
        { checks },
      );
    }
    return { status: 'ok', checks };
  }
}
