import { Module, type OnModuleInit } from '@nestjs/common';
import { SubsystemRegistry } from '../../core/subsystems/subsystem-registry.js';
import { TemplateController } from './template.controller.js';
import { TEMPLATE_MANIFEST } from './template.manifest.js';

/**
 * Template subsystem module (not loaded: it is not listed in `../index.ts`). Registers
 * the manifest in `onModuleInit`; the registry synchronizes it after startup.
 */
@Module({ controllers: [TemplateController] })
export class TemplateSubsystemModule implements OnModuleInit {
  constructor(private readonly registry: SubsystemRegistry) {}

  /** Registers the manifest. */
  onModuleInit(): void {
    this.registry.register(TEMPLATE_MANIFEST);
  }
}
