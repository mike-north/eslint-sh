/** Lints real long-chain source in a separate process through the public plugin. */
import { Linter } from 'eslint';
import plugin from '../dist/index.js';

const shape = process.argv[2];
const links = 10_000;
const source =
  shape === 'arithmetic'
    ? `echo $((1${' + 1'.repeat(links)}))\n`
    : `${shape === 'report' ? 'eval x' : 'a'}${' && a'.repeat(links)}\n`;
const linter = new Linter();
const messages = linter.verify(
  source,
  {
    files: ['**/*.sh'],
    plugins: { sh: plugin },
    language: 'sh/sh',
    rules: { 'sh/no-eval': 'error' },
  },
  { filename: 'chain.sh' },
);
process.stdout.write(JSON.stringify(messages));
