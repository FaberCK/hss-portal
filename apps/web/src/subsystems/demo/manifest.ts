import { FlaskConical } from 'lucide-react';
import { type WebSubsystem } from '../types';
import { DemoPage } from './demo-page';

/** Frontend module of the `demo` subsystem (API side: `apps/api/src/subsystems/demo`). */
export const demoSubsystem: WebSubsystem = {
  key: 'demo',
  icon: FlaskConical,
  Page: DemoPage,
};
