import { Global, Module } from '@nestjs/common';
import { AccessService } from './access.service.js';
import { ScopeGuard } from './scope.guard.js';

/** Portal-level authorization: `AccessService` and `ScopeGuard`, available everywhere. */
@Global()
@Module({ providers: [AccessService, ScopeGuard], exports: [AccessService, ScopeGuard] })
export class AccessModule {}
