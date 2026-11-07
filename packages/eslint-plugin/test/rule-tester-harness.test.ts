/**
 * The shared shell `RuleTester` harness (`./rule-tester.ts`) runs a rule built
 * with `createRule` against `sh/sh`: valid cases pass, invalid cases report,
 * and per-case `languageOptions` (`dialect`, `minBashVersion`) reach the rule.
 *
 * The in-test rules below are deliberately trivial; what is under test is the
 * harness wiring, not rule logic. Expected reports are derived by hand from
 * each rule's stated behavior and the input source text.
 *
 * @see https://eslint.org/docs/latest/integrate/nodejs-api#ruletester
 */
import { describe } from 'vitest';
import { createRule } from '../src/rules/create-rule.js';
import { runShellRuleTests } from './rule-tester.js';

/** Reports every `eval` command. */
const noEvalCommand = createRule<[], 'eval'>({
  name: 'harness-no-eval',
  meta: {
    type: 'problem',
    docs: { description: 'harness probe: report `eval` commands' },
    schema: [],
    messages: { eval: 'eval found' },
  },
  create(context) {
    return {
      "CallExpr[args.0.parts.0.value='eval']"(node) {
        context.report({ node, messageId: 'eval' });
      },
    };
  },
});

/** Reports the root `File` once, naming the dialect and shell version it was linted as. */
const reportLanguageOptions = createRule<[], 'seen'>({
  name: 'harness-language-options',
  meta: {
    type: 'suggestion',
    docs: { description: 'harness probe: echo the effective language options' },
    schema: [],
    messages: { seen: 'dialect={{dialect}} minBashVersion={{minBashVersion}}' },
  },
  create(context) {
    const { dialect, minBashVersion } = context.languageOptions;
    return {
      File(node) {
        context.report({
          node,
          messageId: 'seen',
          data: { dialect, minBashVersion: String(minBashVersion) },
        });
      },
    };
  },
});

describe('shell RuleTester harness (issue #89 criterion 4)', () => {
  runShellRuleTests('harness-no-eval', noEvalCommand, {
    valid: ['echo hello\n', { code: 'printf "%s\\n" eval\n' }],
    invalid: [
      {
        code: 'eval "$cmd"\n',
        // `eval "$cmd"` spans columns 1–12 of line 1 (11 characters).
        errors: [{ messageId: 'eval', line: 1, column: 1, endLine: 1, endColumn: 12 }],
      },
      {
        code: 'echo ok\neval x\n',
        errors: [{ messageId: 'eval', line: 2, column: 1, endLine: 2, endColumn: 7 }],
      },
    ],
  });

  runShellRuleTests('harness-language-options', reportLanguageOptions, {
    valid: [],
    invalid: [
      {
        // No per-case options: the language's default dialect is `bash` and
        // no shell version is assumed.
        code: 'echo default\n',
        errors: [{ message: 'dialect=bash minBashVersion=undefined' }],
      },
      {
        code: 'echo posix\n',
        languageOptions: { dialect: 'posix' },
        errors: [{ message: 'dialect=posix minBashVersion=undefined' }],
      },
      {
        code: 'echo old bash\n',
        languageOptions: { dialect: 'bash', minBashVersion: '3.2' },
        errors: [{ message: 'dialect=bash minBashVersion=3.2' }],
      },
    ],
  });
});
