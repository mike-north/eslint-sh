import { Linter } from 'eslint';
import { plugin } from './language.mjs';
import { parseSync } from './bridge.mjs';

const linter = new Linter();
const base = {
  files: ['**/*.sh'],
  plugins: { spike: plugin },
  language: 'spike/sh',
  rules: { 'spike/prefer-printf': 'error' },
};

// 1) Unused disable directive should be reported natively
const unused = linter.verify(
  '# eslint-disable-next-line spike/prefer-printf -- not needed\nprintf hi\n',
  [{ ...base, linterOptions: { reportUnusedDisableDirectives: 'error' } }], 'a.sh');
console.log('1) unused directive report:', unused.map(m => `${m.line}:${m.column} ${m.message}`));

// 2) Parse error surfaces as lint message, not crash
const bad = linter.verify('if true; then\n', [base], 'b.sh');
console.log('2) parse error:', bad.map(m => `${m.line}:${m.column} fatal=${m.fatal} ${m.message}`));

// 3) Warm throughput on a ~700-line script
const big = Array.from({length: 100}, (_, i) =>
  `f${i}() {\n  local x="v${i} 🎉"\n  if [ -n "$x" ]; then\n    echo "$x" | tr a-z A-Z\n  fi\n}\ncase "$1" in a) f${i};; esac\n`).join('');
console.log('   script lines:', big.split('\n').length);
for (let i = 0; i < 3; i++) parseSync(big); // warm
const t0 = performance.now();
const N = 20;
for (let i = 0; i < N; i++) parseSync(big);
console.log(`3) warm parse: ${((performance.now() - t0) / N).toFixed(1)} ms/file avg`);
