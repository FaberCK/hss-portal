// Single ESLint entry point for the whole monorepo; see packages/config/eslint.
import { portalConfig } from '@portal/config/eslint';

export default portalConfig({ tsconfigRootDir: import.meta.dirname });
