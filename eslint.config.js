import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';
import eslintConfigPrettier from 'eslint-config-prettier';
import apiExtractorPlugin from '@api-extractor-tools/eslint-plugin';

export default defineConfig(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/api-report/**',
      '**/docs/**',
      '**/temp/**',
      '**/api-report-combined/**',
      '**/api-docs-temp/**',
    ],
  },
  {
    files: ['**/*.ts', '**/*.tsx'],
    extends: [
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
      apiExtractorPlugin.configs.recommended,
    ],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // The example pack proves the plugin's extension points through public API alone, so its
    // sources may not reach into the plugin's internals. `examples/third-party-pack/test/
    // public-api-only.test.ts` enforces the same boundary as an allowlist.
    files: ['examples/*/src/**/*.ts'],
    rules: {
      // An example pack is private and has no API report, so release tags carry no meaning here.
      '@api-extractor-tools/missing-release-tag': 'off',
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
