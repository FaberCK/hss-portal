import { Controller, Get, VERSION_NEUTRAL } from '@nestjs/common';

/** Response body of the liveness probe. */
export interface LivenessResponse {
  /** Always `"ok"` when the process can serve HTTP. */
  status: 'ok';
}

/**
 * Health endpoints used by Docker healthchecks, Caddy and deploy smoke tests.
 *
 * Version-neutral so the probe URL (`/api/health`) never changes between API versions.
 * The readiness probe (`/api/health/ready`, DB + Redis) arrives with the database in Phase 1.
 */
@Controller({ path: 'health', version: VERSION_NEUTRAL })
export class HealthController {
  /**
   * Liveness: the process is up and the HTTP stack responds. Deliberately checks no
   * dependencies, so a database outage does not make the orchestrator restart the API.
   */
  @Get()
  liveness(): LivenessResponse {
    return { status: 'ok' };
  }
}
