/**
 * The plugin boundary: registered runtime language, instance types and rule helpers.
 * Language/source classes are type-only here; ESLint owns their construction and
 * supplies validated source instances to rules through the registered language.
 */
import type { ConfigObject, Plugin } from '@eslint/core';
import { createAgentAuthoredConfig } from './configs/agent-authored.js';
import { createBash32Config } from './configs/bash-3-2.js';
import { createPosixPortableConfig } from './configs/posix-portable.js';
import { createRecommendedConfig } from './configs/recommended.js';
import { ShellLanguage } from './language/shell-language.js';
import { createDisableJustificationProcessor } from './processors/disable-justification.js';
import { rules } from './rules/index.js';
import { readPackageVersion } from './version.js';

export type { ShellLanguage } from './language/shell-language.js';
export type { ShellSourceCode } from './language/shell-source-code.js';
export type {
  NormalizedShellLanguageOptions,
  ShellLanguageOptions,
  ShellLanguageOptionsJSON,
} from './language/shell-language-options.js';

/*
 * Types defined by `sh-analysis` and re-exported (type-only) solely because they appear in this
 * plugin's own public signatures, so a rule author can name them without a second import:
 * - `Argv0Resolution`: result of `ShellCommandSite#resolveInvokedCommand` and
 *   `ShellSourceCode#resolveInvokedCommand`.
 * - `ResolveArgv0Options`: the options parameter of those same two methods.
 * - `CommandContext`: the `context` frames of `ShellCommandSite` and `ShellCommandUncertainty`.
 * - `WordFacts`: `ShellCommandSite#argvFacts`.
 * - `WordResolution`: `ShellCommandSite#argv`/`argv0` and the result of `ShellSourceCode#resolveWord`.
 * They are contract, not a forwarding surface: sh-analysis keeps ownership of their meaning.
 */
export type { Argv0Resolution } from 'sh-analysis';
export type { CommandContext, ResolveArgv0Options, WordFacts, WordResolution } from 'sh-analysis';
export type {
  ShellCommandSite,
  ShellCommandInventory,
  ShellCommandUncertainty,
} from './language/command-resolution.js';
export type {
  ShellComment,
  ShellFile,
  ShellNode,
  ShellNodeField,
  ShellNodeMap,
  ShellNodeOf,
  ShellNodeType,
  ShellPosition,
} from './language/syntax-view.js';
export type { ShellDialect } from './language/shell-language-options.js';
export type {
  DeclarationConvention,
  DeclaredCommand,
  FileDeclaredCommand,
  LintedFile,
  DescribedDeclaredCommand,
  ScriptDeclaredCommand,
} from './declaration-conventions/declaration-convention.js';
export { getDeclaredCommands } from './declaration-conventions/get-declared-commands.js';
export { commentPragma } from './declaration-conventions/comment-pragma.js';
export { resolveTransparentWrappers } from './rules/resolve-transparent-wrappers.js';
export type { TransparentWrappersBindingContext } from './rules/resolve-transparent-wrappers.js';
export { resolveDeclarationConvention } from './rules/resolve-declaration-convention.js';
export { defineShellRule } from './rules/define-shell-rule.js';
export type {
  ShellListener,
  ShellRule,
  ShellRuleContext,
  ShellRuleMeta,
  ShellRuleSpec,
  ShellRuleVisitor,
  ShellTypedListeners,
} from './rules/define-shell-rule.js';
export { createDisableJustificationProcessor };
export { createWrapperRule } from './rules/create-wrapper-rule.js';
export type {
  WrapperRuleConfig,
  WrapperRuleLocalInvocation,
  WrapperRuleLocalOperand,
  WrapperRuleSubcommands,
} from './rules/create-wrapper-rule.js';
/*
 * `WrapperSpec` is defined by `sh-analysis` and re-exported (type-only) solely because it appears
 * in this plugin's public signatures: `WrapperRuleConfig#wrapper` and `resolveTransparentWrappers`.
 */
export type { WrapperSpec } from 'sh-analysis';

/* eslint-disable @api-extractor-tools/public-on-non-exported -- `plugin` is exported below as
   `export default plugin`; the rule only recognizes inline exports. */
/**
 * The `@eslint-sh/eslint-plugin` plugin object, this package's default
 * export (`import sh from '@eslint-sh/eslint-plugin'`). `languages.sh` provides
 * `ShellLanguage` / `ShellSourceCode`, selected in a flat config via
 * `language: "sh/sh"` (`namespace: "sh"`). `meta.version` is read from this
 * package's own `package.json` at runtime — never hardcoded (see
 * `version.ts`).
 *
 * `rules` holds the plugin's built-in rules, each built with
 * `defineShellRule` (so each declares `meta.languages: ["sh/sh"]`) and
 * linking its docs page from `meta.docs.url`. Consumers can also supply their
 * own rules, built with the same `defineShellRule`, while sharing parsing,
 * selectors, source coordinates, and directive semantics.
 *
 * Select `processors['require-disable-justification']` as
 * `processor: 'sh/require-disable-justification'` to require reasons on
 * shell disable directives. Use {@link createDisableJustificationProcessor}
 * to select which rule IDs the policy covers.
 *
 * `configs.recommended` is the `sh/recommended` preset: a single config
 * object carrying `plugins: { sh }` and `language: "sh/sh"` but no `files`,
 * so it inherits the globs of the entry that extends it:
 * `{ files: [...], extends: [sh.configs.recommended] }`. It enables the
 * convention-free policy rules. The rules index at
 * https://github.com/mike-north/eslint-sh/blob/main/packages/eslint-plugin/docs/rules/README.md
 * describes preset membership and available autofixes.
 * `configs['agent-authored']` is the strict `sh/agent-authored` preset for
 * machine-written, human-reviewed scripts:
 * every `recommended` rule plus the contract rules, all at `error`.
 * `configs['bash-3.2']` and `configs['posix-portable']` are deployment-target
 * packs: the first sets `languageOptions.minBashVersion: "3.2"` and enables
 * the version-gated `compat/*` rules except the opt-in
 * `compat/no-nounset-empty-array`; the second sets
 * `languageOptions.dialect: "posix"`, enables the effective `compat/*` rules and the
 * shebang/dialect check; it reports named constructs
 * that fail on dash, not every non-POSIX construct, and leaves `local`,
 * `echo -e` and the rest of shellcheck's SC3xxx catalog to shellcheck. Every
 * shipped config is a
 * single object with no `files`; the two packs also carry `languageOptions`,
 * because the target they name is their meaning. Beyond plugin registration
 * and naming, target packs contain only language, languageOptions, and rules
 * whose findings depend on that target. The shebang check belongs because it
 * compares the declared interpreter with the target dialect. Error-handling
 * policy comes from composing recommended, whose POSIX default is `set -eu`.
 * The Bash-only empty-array nounset check cannot report under POSIX and is
 * omitted from posix-portable.
 *
 * Re-exported, unchanged, as the default export of the `eslint-sh` umbrella
 * package: importing this package or the umbrella package both yield the
 * same plugin object.
 *
 * @public
 */
const plugin = {
  meta: {
    name: '@eslint-sh/eslint-plugin',
    version: readPackageVersion(),
    namespace: 'sh',
  },
  languages: {
    sh: new ShellLanguage(),
  },
  rules,
  processors: { 'require-disable-justification': createDisableJustificationProcessor() },
  // Filled in below: each shipped config registers this very object under
  // `plugins.sh`, so the plugin must exist before its configs can.
  configs: {} as {
    recommended: ConfigObject;
    'agent-authored': ConfigObject;
    'bash-3.2': ConfigObject;
    'posix-portable': ConfigObject;
  },
} satisfies Plugin;
/* eslint-enable @api-extractor-tools/public-on-non-exported */

plugin.configs.recommended = createRecommendedConfig(plugin);
plugin.configs['agent-authored'] = createAgentAuthoredConfig(plugin);
plugin.configs['bash-3.2'] = createBash32Config(plugin);
plugin.configs['posix-portable'] = createPosixPortableConfig(plugin);

export default plugin;
