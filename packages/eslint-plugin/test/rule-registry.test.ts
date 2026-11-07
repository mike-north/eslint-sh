/**
 * The built-in rule registry (`src/rules/index.ts`) is the single source of
 * the plugin object's `rules` (issue #89 criterion 3), and a config that
 * enables no rules is a valid, working state (criterion 6): the plugin still
 * parses and lints shell files.
 *
 * @see design/PACKAGES.md — `@eslint-sh/eslint-plugin` plugin object:
 *   `rules: Record<string, RuleModule>`
 */
import { describe, expect, it } from 'vitest';
import plugin from '../src/index.js';
import { rules } from '../src/rules/index.js';
import { noAssociativeArrays } from '../src/rules/compat/no-associative-arrays.js';
import { noCaseModification } from '../src/rules/compat/no-case-modification.js';
import { noCoproc } from '../src/rules/compat/no-coproc.js';
import { noDeclareG } from '../src/rules/compat/no-declare-g.js';
import { noDoubleBracket } from '../src/rules/compat/no-double-bracket.js';
import { noLastpipeSemantics } from '../src/rules/compat/no-lastpipe-semantics.js';
import { noLet } from '../src/rules/compat/no-let.js';
import { noMapfile } from '../src/rules/compat/no-mapfile.js';
import { noNegativeArrayIndex } from '../src/rules/compat/no-negative-array-index.js';
import { noSource } from '../src/rules/compat/no-source.js';
import { noAppendAllRedirect } from '../src/rules/compat/no-append-all-redirect.js';
import { noBraceSequencePaddingStep } from '../src/rules/compat/no-brace-sequence-padding-step.js';
import { noCaseAttributes } from '../src/rules/compat/no-case-attributes.js';
import { noCaseFallthrough } from '../src/rules/compat/no-case-fallthrough.js';
import { noEpochVariables } from '../src/rules/compat/no-epoch-variables.js';
import { noFdVariable } from '../src/rules/compat/no-fd-variable.js';
import { noGlobstar } from '../src/rules/compat/no-globstar.js';
import { noNameref } from '../src/rules/compat/no-nameref.js';
import { noNounsetEmptyArray } from '../src/rules/compat/no-nounset-empty-array.js';
import { noParameterTransformation } from '../src/rules/compat/no-parameter-transformation.js';
import { noPipeAll } from '../src/rules/compat/no-pipe-all.js';
import { noPrintfTimeFormat } from '../src/rules/compat/no-printf-time-format.js';
import { noTestV } from '../src/rules/compat/no-test-v.js';
import { noUnicodeEscape } from '../src/rules/compat/no-unicode-escape.js';
import { noWaitN } from '../src/rules/compat/no-wait-n.js';
import { ruleDocsUrl } from '../src/rules/create-rule.js';
import { requireNetworkWrapper } from '../src/rules/require-network-wrapper.js';
import { requireStrictMode } from '../src/rules/require-strict-mode.js';
import { verifyShell } from './helpers.js';

describe('rule registry (criterion 3)', () => {
  it('is the plugin object’s rules, not a copy assembled elsewhere', () => {
    expect(plugin.rules).toBe(rules);
  });
});

describe('registered rules', () => {
  // Assert membership, not an exact key set: each built-in rule adds its own entry.
  it('registers sh/no-secret-flags', () => {
    expect(plugin.rules).toHaveProperty('no-secret-flags');
  });

  it('registers sh/no-dynamic-invocation', () => {
    expect(plugin.rules).toHaveProperty('no-dynamic-invocation');
  });

  it('registers sh/max-script-complexity', () => {
    expect(plugin.rules).toHaveProperty('max-script-complexity');
  });

  it('registers sh/no-unchecked-cd', () => {
    expect(plugin.rules).toHaveProperty('no-unchecked-cd');
  });

  it('registers sh/no-eval', () => {
    expect(plugin.rules).toHaveProperty('no-eval');
  });

  it('registers sh/require-shebang', () => {
    expect(plugin.rules).toHaveProperty('require-shebang');
  });

  it('registers sh/require-strict-mode under its rule name', () => {
    expect(plugin.rules['require-strict-mode']).toBe(requireStrictMode);
  });

  it('registers sh/no-undeclared-commands', () => {
    expect(plugin.rules).toHaveProperty('no-undeclared-commands');
  });

  it('registers sh/require-network-wrapper under its rule name', () => {
    expect(plugin.rules['require-network-wrapper']).toBe(requireNetworkWrapper);
  });

  it('registers sh/no-unused-declarations', () => {
    expect(plugin.rules).toHaveProperty('no-unused-declarations');
  });

  it('registers the compat rules under the compat/ namespace', () => {
    expect(plugin.rules['compat/no-associative-arrays']).toBe(noAssociativeArrays);
    expect(plugin.rules['compat/no-mapfile']).toBe(noMapfile);
    expect(plugin.rules['compat/no-case-modification']).toBe(noCaseModification);
    expect(plugin.rules['compat/no-coproc']).toBe(noCoproc);
    expect(plugin.rules['compat/no-declare-g']).toBe(noDeclareG);
    expect(plugin.rules['compat/no-lastpipe-semantics']).toBe(noLastpipeSemantics);
    expect(plugin.rules['compat/no-negative-array-index']).toBe(noNegativeArrayIndex);
    expect(plugin.rules['compat/no-double-bracket']).toBe(noDoubleBracket);
    expect(plugin.rules['compat/no-let']).toBe(noLet);
    expect(plugin.rules['compat/no-source']).toBe(noSource);
    expect(plugin.rules['compat/no-append-all-redirect']).toBe(noAppendAllRedirect);
    expect(plugin.rules['compat/no-brace-sequence-padding-step']).toBe(noBraceSequencePaddingStep);
    expect(plugin.rules['compat/no-case-attributes']).toBe(noCaseAttributes);
    expect(plugin.rules['compat/no-case-fallthrough']).toBe(noCaseFallthrough);
    expect(plugin.rules['compat/no-epoch-variables']).toBe(noEpochVariables);
    expect(plugin.rules['compat/no-fd-variable']).toBe(noFdVariable);
    expect(plugin.rules['compat/no-globstar']).toBe(noGlobstar);
    expect(plugin.rules['compat/no-nameref']).toBe(noNameref);
    expect(plugin.rules['compat/no-nounset-empty-array']).toBe(noNounsetEmptyArray);
    expect(plugin.rules['compat/no-parameter-transformation']).toBe(noParameterTransformation);
    expect(plugin.rules['compat/no-pipe-all']).toBe(noPipeAll);
    expect(plugin.rules['compat/no-printf-time-format']).toBe(noPrintfTimeFormat);
    expect(plugin.rules['compat/no-test-v']).toBe(noTestV);
    expect(plugin.rules['compat/no-unicode-escape']).toBe(noUnicodeEscape);
    expect(plugin.rules['compat/no-wait-n']).toBe(noWaitN);
  });

  it('links a namespaced rule to the docs page in its namespace directory', () => {
    expect(ruleDocsUrl('compat/no-mapfile')).toBe(
      'https://github.com/mike-north/eslint-sh/blob/main/packages/eslint-plugin/docs/rules/compat/no-mapfile.md',
    );
    expect(noMapfile.meta.docs?.url).toBe(ruleDocsUrl('compat/no-mapfile'));
  });
});

describe('zero-rule state (criterion 6)', () => {
  // With no rule enabled in the config, the plugin still parses and lints.
  it('still lints a valid shell file cleanly with no rules', () => {
    expect(verifyShell('#!/usr/bin/env bash\necho "hello"\n')).toEqual([]);
  });

  it('still reports shell syntax errors with no rules', () => {
    // `if` without `fi` cannot parse; the language reports it as a fatal message.
    const messages = verifyShell('if true; then\n  echo hi\n');
    expect(messages).toHaveLength(1);
    expect(messages[0]?.fatal).toBe(true);
  });
});
