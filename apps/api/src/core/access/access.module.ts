import { Global, Module } from '@nestjs/common';
import { AccessService } from './access.service.js';
import { ScopeGuard } from './scope.guard.js';
import { SubsystemPermissionGuard } from './subsystem-permission.guard.js';

/**
 * Portal-level authorization: `AccessService`, `ScopeGuard` and
 * `SubsystemPermissionGuard`, available everywhere.
 */
@Global()
@Module({
  providers: [AccessService, ScopeGuard, SubsystemPermissionGuard],
  exports: [AccessService, ScopeGuard, SubsystemPermissionGuard],
})
export class AccessModule {}
