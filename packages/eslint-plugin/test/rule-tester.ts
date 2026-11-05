/**
 * The shared `RuleTester` harness for shell rules: ESLint's own `RuleTester`,
 * configured once with this plugin and `language: "sh/sh"`, so every rule's
 * fixtures run through the real flat-config, language, and rule-loading path
 * (including ESLint's `meta.languages` check), not a hand-built approximation.
 *
 * Each test case may carry its own `languageOptions` (`dialect`,
 * `minBashVersion`, `directivePrefix`), typed as {@link ShellLanguageOptions}, so
 * dialect- and version-sensitive rules can be exercised case by case.
 *
 * `RuleTester` defines its suites through `describe`/`it`; this module wires
 * those to vitest, so `runShellRuleTests` is called at a test file's top level
 * (or inside a `describe`) like any other suite definition.
 *
 * @see https://eslint.org/docs/latest/integrate/nodejs-api#ruletester
 * @see https://eslint.org/docs/latest/extend/custom-rules
 */
import { RuleTester } from 'eslint';
import type { RuleDefinition } from '@eslint/core';
import { describe, it } from 'vitest';
import shPlugin from '../src/index.js';
import type { ShellLanguageOptions } from '../src/language/shell-language-options.js';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

/** A passing case; `languageOptions` are the shell language's options. @internal */
export interface ShellValidTestCase extends Omit<RuleTester.ValidTestCase, 'languageOptions'> {
  readonly languageOptions?: ShellLanguageOptions;
}

/** A failing case; `languageOptions` are the shell language's options. @internal */
export interface ShellInvalidTestCase extends Omit<RuleTester.InvalidTestCase, 'languageOptions'> {
  readonly languageOptions?: ShellLanguageOptions;
}

/** The fixtures for one rule, in `RuleTester.run`'s shape. @internal */
export interface ShellRuleTests {
  readonly valid: readonly (string | ShellValidTestCase)[];
  readonly invalid: readonly ShellInvalidTestCase[];
}

/**
 * A `RuleTester` whose base config selects this plugin's shell language.
 * Separate instances are cheap; one per call keeps suites independent.
 */
function createShellRuleTester(): RuleTester {
  return new RuleTester({
    plugins: { sh: shPlugin },
    language: 'sh/sh',
  });
}

/**
 * Defines the `RuleTester` suite for `rule` under `name`, linting every case as
 * shell (`language: "sh/sh"`) with this plugin registered under `sh`.
 *
 * @internal
 */
export function runShellRuleTests(name: string, rule: RuleDefinition, tests: ShellRuleTests): void {
  createShellRuleTester().run(name, rule, {
    valid: [...tests.valid],
    invalid: [...tests.invalid],
  });
}
