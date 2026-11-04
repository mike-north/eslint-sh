/**
 * The built-in rule registry: the one and only place this package's rules are
 * listed. The plugin object's `rules` is this record, so a rule is shipped
 * exactly when it appears here.
 *
 * Adding a rule means one line here (`'<rule-name>': <ruleModule>,`, keyed by
 * the same name passed to `createRule`) plus the rule's own files: its module
 * under `src/rules/`, its tests, and its docs page at
 * `docs/rules/<rule-name>.md` (a test fails if a registered rule has no docs
 * page, or a docs page has no registered rule). A namespaced name such as
 * `compat/no-mapfile` keeps its namespace as a directory: the module is
 * `src/rules/compat/no-mapfile.ts` and the page `docs/rules/compat/no-mapfile.md`.
 *
 * Every entry is built with `createRule` (see `./create-rule.ts`), so every
 * entry declares `meta.languages: ["sh/sh"]` and a `meta.docs.url` pointing at
 * its docs page. An empty registry is a valid state: the plugin then ships
 * `rules: {}` and remains usable for consumer-supplied rules.
 */
import type { RuleDefinition } from '@eslint/core';
import { noAssociativeArrays } from './compat/no-associative-arrays.js';
import { noCaseModification } from './compat/no-case-modification.js';
import { noCoproc } from './compat/no-coproc.js';
import { noDeclareG } from './compat/no-declare-g.js';
import { noDoubleBracket } from './compat/no-double-bracket.js';
import { noLastpipeSemantics } from './compat/no-lastpipe-semantics.js';
import { noLet } from './compat/no-let.js';
import { noMapfile } from './compat/no-mapfile.js';
import { noNegativeArrayIndex } from './compat/no-negative-array-index.js';
import { noSource } from './compat/no-source.js';
import { compatShebangMatchesDialect } from './compat/shebang-matches-dialect.js';
import { maxScriptComplexity } from './max-script-complexity.js';
import { noDynamicInvocation } from './no-dynamic-invocation.js';
import { noEval } from './no-eval.js';
import { noSecretEnvReads } from './no-secret-env-reads.js';
import { noSecretFlags } from './no-secret-flags.js';
import { noUncheckedCd } from './no-unchecked-cd.js';
import { noUndeclaredCommands } from './no-undeclared-commands.js';
import { noUnusedDeclarations } from './no-unused-declarations.js';
import { preferLocal } from './prefer-local.js';
import { quoteExpansions } from './quote-expansions.js';
import { requireNetworkWrapper } from './require-network-wrapper.js';
import { requireShebang } from './require-shebang.js';
import { requireStrictMode } from './require-strict-mode.js';
import { requireTtyGuard } from './require-tty-guard.js';

/**
 * Built-in rules keyed by rule name (without the `sh/` namespace a user writes
 * in their config).
 *
 * @internal
 */
export const rules: Record<string, RuleDefinition> = {
  'compat/no-associative-arrays': noAssociativeArrays,
  'compat/no-case-modification': noCaseModification,
  'compat/no-coproc': noCoproc,
  'compat/no-declare-g': noDeclareG,
  'compat/no-double-bracket': noDoubleBracket,
  'compat/no-lastpipe-semantics': noLastpipeSemantics,
  'compat/no-let': noLet,
  'compat/no-mapfile': noMapfile,
  'compat/no-negative-array-index': noNegativeArrayIndex,
  'compat/no-source': noSource,
  'compat/shebang-matches-dialect': compatShebangMatchesDialect,
  'max-script-complexity': maxScriptComplexity,
  'no-dynamic-invocation': noDynamicInvocation,
  'no-eval': noEval,
  'no-secret-env-reads': noSecretEnvReads,
  'no-secret-flags': noSecretFlags,
  'no-unchecked-cd': noUncheckedCd,
  'no-undeclared-commands': noUndeclaredCommands,
  'no-unused-declarations': noUnusedDeclarations,
  'prefer-local': preferLocal,
  'quote-expansions': quoteExpansions,
  'require-network-wrapper': requireNetworkWrapper,
  'require-shebang': requireShebang,
  'require-strict-mode': requireStrictMode,
  'require-tty-guard': requireTtyGuard,
};
