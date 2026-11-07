import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';
import eslintConfigPrettier from 'eslint-config-prettier';
import eslintComments from '@eslint-community/eslint-plugin-eslint-comments';
import apiExtractorPlugin from '@api-extractor-tools/eslint-plugin';

export default defineConfig(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/api-report/**',
      '**/temp/**',
      '**/api-report-combined/**',
      '**/api-docs-temp/**',
    ],
  },
  {
    files: ['**/*.{ts,tsx,mts,cts}'],
    extends: [
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
      apiExtractorPlugin.configs.recommended,
    ],
    plugins: { 'eslint-comments': eslintComments },
    // Flat ESLint uses native reporting; the plugin rule remains enabled for the policy.
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Suppressions must explain their own scope and must still suppress a real diagnostic.
      'eslint-comments/require-description': ['error', { ignore: ['eslint-enable'] }],
      'eslint-comments/no-unused-disable': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // Tutorial snippets are compiled examples rather than package exports.
    files: ['packages/*/docs/examples/**/*.ts'],
    rules: { '@api-extractor-tools/missing-release-tag': 'off' },
  },
  {
    // The example pack proves the plugin's extension points through public API alone, so its
    // sources may not reach into the plugin's internals. `examples/third-party-pack/test/
    // public-api-only.test.ts` enforces the same boundary as an allowlist.
    files: ['examples/*/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '**/packages/**',
                '../*',
                '@eslint-sh/eslint-plugin/*',
                '!@eslint-sh/eslint-plugin/syntax',
                '!@eslint-sh/eslint-plugin/syntax/analyze',
                'eslint-sh',
                'eslint-sh/*',
                'sh-ast',
                'sh-ast/*',
                '@eslint/core',
              ],
              message:
                'Example packs import only the documented entry points of @eslint-sh/eslint-plugin (and eslint for plugin and config types).',
            },
          ],
        },
      ],
    },
  },
  {
    rules: {
      'no-plusplus': 'off',
    },
  },
  eslintConfigPrettier,
);
