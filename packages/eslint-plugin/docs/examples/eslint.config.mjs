// eslint.config.mjs
//
// The custom-rule tutorial's exact flat-config wiring
// (`../custom-rule-tutorial.md`, step 3). `test/custom-rule-tutorial.test.ts`
// imports this file's default export directly and runs it through a real
// `eslint` `Linter.verify()` — not a reconstruction of this shape — so the
// documented wiring is genuinely tested.
import sh from '@eslint-sh/eslint-plugin'; // or the umbrella: import sh from 'eslint-sh'
import noRmRf from './no-rm-rf-rule.mjs';

export default [
  {
    // Extensionless scripts need `bin/?*`: ESLint never lints a file matched only by `bin/*` or `bin/**`.
    files: ['**/*.sh', '**/*.bash', 'bin/?*'],
    plugins: {
      sh,
      'my-rules': { rules: { 'no-rm-rf': noRmRf } },
    },
    language: 'sh/sh',
    rules: {
      'my-rules/no-rm-rf': 'error',
    },
  },
];
