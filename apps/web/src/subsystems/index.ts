import { demoSubsystem } from './demo/manifest';
import { type WebSubsystem } from './types';

/**
 * Frontend modules of the subsystems, by key. A subsystem appears on the dashboard and
 * under `/s/<key>` only if the API also reports it in `/me/access` (granted, active).
 * Add new subsystems here (see README.md).
 */
export const WEB_SUBSYSTEMS: Readonly<Record<string, WebSubsystem>> = {
  [demoSubsystem.key]: demoSubsystem,
};
