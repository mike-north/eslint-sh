import sh from '@eslint-sh/eslint-plugin';
import noSampleCommand from './no-sample-command-rule.mjs';

export default [
  {
    files: ['**/*.sh'],
    plugins: { sh, local: { rules: { 'no-sample-command': noSampleCommand } } },
    language: 'sh/sh',
    rules: { 'local/no-sample-command': 'warn' },
  },
];
