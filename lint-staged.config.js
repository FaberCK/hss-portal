/**
 * Pre-commit checks on staged files only (fast). The full suite runs in CI and via `make check`.
 */
export default {
  '*.{ts,tsx,js,mjs,cjs}': ['eslint --max-warnings=0 --no-warn-ignored', 'prettier --write'],
  '*.{json,md,yml,yaml,css}': ['prettier --write'],
};
