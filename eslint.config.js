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
      // Every export states its release tag; API Extractor enforces the same on the built entry.
      '@api-extractor-tools/missing-release-tag': 'error',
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
                'eslint-sh',
                'eslint-sh/*',
                '@eslint/core',
              ],
              message:
                'Example packs import public ESLint adapters, sh-ast syntax, sh-analysis observations, and eslint types only.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['packages/eslint-plugin/src/rules/**/*.{js,mjs,cjs,ts,tsx,mts,cts}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'sh-analysis',
              importNames: [
                'describeWord',
                'resolveWord',
                'wordFilenameExpansions',
                'enumerateCommands',
                'resolveArgv0',
              ],
              message: 'Use the dialect-aware word and command helpers in the language adapter.',
            },
          ],
          patterns: [
            {
              group: ['**/word-resolution.js'],
              importNames: ['resolvePublicWord', 'withLfWordFacts'],
              message: 'Use the dialect-aware word and command helpers in the language adapter.',
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'MemberExpression:matches([property.name=/^resolve(Word(Text)?|PublicWord)$/], [property.value=/^resolve(Word(Text)?|PublicWord)$/])',
          message: 'Use the dialect-aware word and command helpers in the language adapter.',
        },
        {
          selector:
            'ObjectPattern > Property:matches([key.name=/^resolve(Word(Text)?|PublicWord)$/], [key.value=/^resolve(Word(Text)?|PublicWord)$/])',
          message: 'Use the dialect-aware word and command helpers in the language adapter.',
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
