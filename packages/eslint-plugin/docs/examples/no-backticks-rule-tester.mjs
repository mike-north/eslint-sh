/**
 * The "test your rule" example from the custom-rule tutorial
 * (`../custom-rule-tutorial.md`, step 11). It tests the step 8 rule
 * (`./no-backticks-rule.mjs`) with ESLint's own `RuleTester`, and a small
 * inline rule that offers a suggestion rather than an automatic fix.
 *
 * `RuleTester` needs two settings to run shell rules: the plugin registered
 * under `plugins`, and `language: 'sh/sh'`. Leaving either out
 * makes `RuleTester` throw a configuration error before it checks any case;
 * the tutorial quotes both messages.
 *
 * Run it with `node no-backticks-rule-tester.mjs`. `RuleTester` uses
 * `describe`/`it` when the test runner defines them, and otherwise throws on
 * the first failing case, so a quiet exit means every case passed.
 *
 * This file and `./no-backticks-rule.mjs` ship in the `@eslint-sh/eslint-plugin`
 * package only (`docs/examples/`); the umbrella `eslint-sh` package does not
 * include them. To import from the umbrella instead, change the plugin import
 * below and the one in `./no-backticks-rule.mjs` to `eslint-sh`.
 *
 * @see ../custom-rule-tutorial.md — the tutorial this example backs
 * @see https://eslint.org/docs/latest/integrate/nodejs-api#ruletester
 */
import { RuleTester } from 'eslint';
import sh, { defineShellRule } from '@eslint-sh/eslint-plugin';
import noBackticks from './no-backticks-rule.mjs';

const tester = new RuleTester({
  plugins: { sh },
  language: 'sh/sh',
});

tester.run('no-backticks', noBackticks, {
  valid: [
    // An empty file, and a command substitution that already uses `$(…)`.
    { code: '' },
    { code: 'now=$(date +%s)\n' },
  ],
  invalid: [
    {
      code: 'now=`date +%s`\n',
      // `messageId` checks which message fired; `line` and `column` check where.
      errors: [{ messageId: 'backticks', line: 1, column: 5 }],
      // `output` is the file after ESLint applies the fix.
      output: 'now=$(date +%s)\n',
    },
    {
      // Multibyte text before and inside the substitutions.
      code: 'echo "héllo `id -u` 🎉" `date`\n',
      errors: [{ messageId: 'backticks' }, { messageId: 'backticks' }],
      output: 'echo "héllo $(id -u) 🎉" $(date)\n',
    },
  ],
});

/**
 * A rule that only suggests: it reports `which` and offers `command -v`, which
 * the reader chooses to apply. A rule with suggestions declares
 * `hasSuggestions: true`.
 */
const noWhich = defineShellRule({
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    docs: { description: 'prefer `command -v` over `which`' },
    schema: [],
    messages: {
      noWhich: '`which` is not portable.',
      useCommandV: 'Use `command -v` instead.',
    },
  },
  create(context) {
    return {
      CallExpr(node) {
        const [name] = node.args ?? [];
        if (name === undefined || context.sourceCode.getText(name) !== 'which') {
          return;
        }
        context.report({
          node: name,
          messageId: 'noWhich',
          suggest: [
            { messageId: 'useCommandV', fix: (fixer) => fixer.replaceText(name, 'command -v') },
          ],
        });
      },
    };
  },
});

tester.run('no-which', noWhich, {
  valid: [{ code: 'command -v ls\n' }],
  invalid: [
    {
      code: 'which ls\n',
      // `output: null` asserts that the rule has no automatic fix.
      output: null,
      errors: [
        {
          messageId: 'noWhich',
          suggestions: [{ messageId: 'useCommandV', output: 'command -v ls\n' }],
        },
      ],
    },
  ],
});
