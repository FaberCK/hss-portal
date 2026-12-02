/**
 * Shared ESLint flat config for the whole monorepo.
 *
 * Besides the usual TypeScript/React rules it enforces two project conventions
 * from plan.md section 2 with tooling instead of discipline:
 *  - English, meaningful doc comments on exported symbols (`eslint-plugin-jsdoc`
 *    + the local `portal/english-comments` rule);
 *  - no hard-coded user-facing strings in JSX (`eslint-plugin-i18next`).
 */
import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import prettier from 'eslint-config-prettier';
import nextVitals from 'eslint-config-next/core-web-vitals';
import i18next from 'eslint-plugin-i18next';
import jsdoc from 'eslint-plugin-jsdoc';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { englishCommentsRule } from './rules/english-comments.js';

/** Local plugin holding project-specific rules. */
const portalPlugin = {
  meta: { name: 'portal' },
  rules: { 'english-comments': englishCommentsRule },
};

/** Tests, configs and scripts are exempt from the doc-comment requirement. */
const NON_PRODUCTION_FILES = [
  '**/*.{spec,test,e2e-spec}.{ts,tsx}',
  '**/test/**',
  '**/*.config.{ts,js,mjs,cjs}',
];

/**
 * Builds the monorepo ESLint configuration.
 * @param {object} options
 * @param {string} options.tsconfigRootDir Absolute path of the repo root (for type-aware rules).
 * @param {string} [options.webDir] Path of the Next.js app relative to the repo root.
 * @returns {import('eslint').Linter.Config[]}
 */
export function portalConfig({ tsconfigRootDir, webDir = 'apps/web' }) {
  const webFiles = [`${webDir}/**/*.{ts,tsx,js,jsx,mjs}`];

  return defineConfig(
    globalIgnores([
      '**/node_modules/**',
      '**/dist/**',
      '**/.next/**',
      '**/coverage/**',
      '**/next-env.d.ts',
      '.husky/_/**',
    ]),

    js.configs.recommended,

    // Type-aware TypeScript rules (catch floating promises, unsafe any, ...).
    {
      files: ['**/*.{ts,tsx}'],
      extends: [tseslint.configs.recommendedTypeChecked],
      languageOptions: {
        parserOptions: { projectService: true, tsconfigRootDir },
      },
      rules: {
        '@typescript-eslint/consistent-type-imports': [
          'error',
          // Nest DI relies on runtime class references in constructor signatures
          // (emitDecoratorMetadata), so type-only imports must not be forced there.
          {
            prefer: 'type-imports',
            fixStyle: 'inline-type-imports',
            disallowTypeAnnotations: false,
          },
        ],
        '@typescript-eslint/no-unused-vars': [
          'error',
          { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
        ],
      },
    },

    // Default globals: Node for everything, browser added for the web app below.
    {
      languageOptions: { globals: { ...globals.node } },
    },

    // English-only comments everywhere.
    {
      plugins: { portal: portalPlugin },
      rules: { 'portal/english-comments': 'error' },
    },

    // Doc comments on exported production symbols.
    {
      files: ['**/*.{ts,tsx}'],
      ignores: NON_PRODUCTION_FILES,
      plugins: { jsdoc },
      settings: { jsdoc: { mode: 'typescript' } },
      rules: {
        'jsdoc/require-jsdoc': [
          'error',
          {
            publicOnly: true,
            require: {
              FunctionDeclaration: true,
              ClassDeclaration: true,
              ArrowFunctionExpression: true,
              FunctionExpression: true,
            },
            contexts: [
              'TSInterfaceDeclaration',
              'TSTypeAliasDeclaration',
              'TSEnumDeclaration',
              'ExportNamedDeclaration > VariableDeclaration',
            ],
          },
        ],
        'jsdoc/require-description': ['error', { contexts: ['any'] }],
        'jsdoc/check-alignment': 'error',
        'jsdoc/no-types': 'error',
        'jsdoc/check-tag-names': [
          'error',
          { definedTags: ['remarks', 'defaultValue', 'packageDocumentation', 'typeParam'] },
        ],
      },
    },

    // Next.js app: Next/React rules, browser globals, no literal UI strings.
    // Some entries of eslint-config-next carry their own repo-wide `files` glob, so every
    // entry is re-scoped to the web app explicitly.
    ...nextVitals.map((config) => ({ ...config, files: webFiles })),
    {
      files: webFiles,
      languageOptions: { globals: { ...globals.browser } },
      // Explicit React version: "detect" fails because ESLint runs from the repo root,
      // where `react` is not installed.
      settings: { next: { rootDir: webDir }, react: { version: '19.0' } },
    },
    {
      files: [`${webDir}/src/**/*.tsx`],
      ignores: NON_PRODUCTION_FILES,
      plugins: { i18next },
      rules: {
        // All user-facing text must come from the message catalogs (plan.md section 9).
        'i18next/no-literal-string': [
          'error',
          {
            mode: 'jsx-only',
            'jsx-attributes': {
              include: ['alt', 'aria-label', 'aria-description', 'title', 'placeholder', 'label'],
            },
          },
        ],
      },
    },

    // Plain JS files (configs) are not part of any tsconfig project.
    {
      files: ['**/*.{js,mjs,cjs}'],
      extends: [tseslint.configs.disableTypeChecked],
    },

    // Must stay last: turns off stylistic rules that conflict with Prettier.
    prettier,
  );
}
