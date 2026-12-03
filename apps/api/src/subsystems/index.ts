import { type Type } from '@nestjs/common';
import { loadConfig } from '../config/env.js';
import { DemoSubsystemModule } from './demo/demo.module.js';

/**
 * The business subsystems compiled into this build, as Nest modules for `AppModule`.
 * A new subsystem is added here (see README.md); feature flags decide at startup.
 * Subsystems left out stay in the database as unregistered: invisible, grants kept.
 * @param env Environment to read the flags from (defaults to `process.env`).
 */
export function subsystemModules(env: NodeJS.ProcessEnv = process.env): Type[] {
  const { subsystems } = loadConfig(env);
  return [...(subsystems.demo ? [DemoSubsystemModule] : [])];
}
