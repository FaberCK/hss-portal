import { type LucideIcon } from 'lucide-react';
import { type ComponentType } from 'react';

/** Props every subsystem page receives from the `/s/[subsystem]` host. */
export interface SubsystemPageProps {
  /** Path segments after `/s/<key>/` (empty for the module's start page). */
  path: string[];
}

/**
 * Frontend half of a subsystem (plan.md section 5.2). Its texts live in the message
 * namespace `subsystems.<key>` (`messages/<locale>/subsystems.<key>.json`), whose
 * `name` and `description` the dashboard tile uses.
 */
export interface WebSubsystem {
  /** Same key as the API manifest. */
  key: string;
  /** Tile icon. */
  icon: LucideIcon;
  /** Renders the module under `/s/<key>/...`. */
  Page: ComponentType<SubsystemPageProps>;
}
