import { Module, type OnModuleInit } from '@nestjs/common';
import { SubsystemRegistry } from '../../core/subsystems/subsystem-registry.js';
import { DemoController } from './demo.controller.js';
import { DEMO_MANIFEST } from './demo.manifest.js';

/** The `demo` subsystem: registers its manifest and serves its example API. */
@Module({ controllers: [DemoController] })
export class DemoSubsystemModule implements OnModuleInit {
  constructor(private readonly registry: SubsystemRegistry) {}

  /** Registers the manifest; the registry synchronizes it once the app has started. */
  onModuleInit(): void {
    this.registry.register(DEMO_MANIFEST);
  }
}
