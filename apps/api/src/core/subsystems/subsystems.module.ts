import { Global, Module } from '@nestjs/common';
import { GrantsService } from './grants.service.js';
import { SubsystemRegistry } from './subsystem-registry.js';
import { SubsystemsController } from './subsystems.controller.js';
import { SubsystemsService } from './subsystems.service.js';

/**
 * Subsystem registry, catalog and grants (plan.md sections 5.2 and 6.3). Global, so
 * every subsystem module can inject `SubsystemRegistry` to register its manifest.
 */
@Global()
@Module({
  controllers: [SubsystemsController],
  providers: [SubsystemRegistry, SubsystemsService, GrantsService],
  exports: [SubsystemRegistry, GrantsService],
})
export class SubsystemsModule {}
