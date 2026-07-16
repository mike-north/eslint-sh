import { Linter } from 'eslint';
import { plugin } from './language.mjs';

const linter = new Linter();
const src = [
  '#!/usr/bin/env bash',
  'set -euo pipefail',
  'msg="héllo 🎉 wörld"',
  'echo "$msg"',
  '# eslint-disable-next-line spike/prefer-printf -- legacy output',
  'echo "suppressed"',
  'grep -q h <<< "$msg" && echo "found"',
].join('\n') + '\n';

const config = [{
  files: ['**/*.sh'],
  plugins: { spike: plugin },
  language: 'spike/sh',
  languageOptions: { dialect: 'bash' },
  rules: { 'spike/prefer-printf': 'error' },
}];

const messages = linter.verify(src, config, 'demo.sh');
console.log('--- messages:');
for (const m of messages) console.log(` ${m.line}:${m.column} ${m.ruleId ?? '(core)'} ${m.message}`);

const { fixed, output } = linter.verifyAndFix(src, config, 'demo.sh');
console.log('--- fixed:', fixed);
console.log(output);
