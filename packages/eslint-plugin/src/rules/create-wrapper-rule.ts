/**
 * `createWrapperRule`: the public factory for "command X must be run through
 * wrapper Y" rules, such as network calls that must go through a retry or
 * audit wrapper.
 *
 * Which commands need a wrapper, and which wrapper, is project policy, so this
 * package ships no wrapper name. A rule pack binds both by calling the factory
 * (`createWrapperRule({ commands: ['curl'], wrapper: 'with-retry' })`), and
 * `sh/require-network-wrapper` is the built-in instance whose wrapper comes
 * from the user's rule options.
 *
 * "Run through" is decided from `sh-ast/analyze`'s transparent-wrapper
 * resolution, never by reading words locally: each command site's argv0 is
 * followed through the default wrapper table (`sudo`, `env`, `nohup`, …), the
 * bound wrapper, and any command with modeled subcommands, and the resulting
 * chain says what runs and what it runs inside. A listed command is wrapped
 * exactly when the bound wrapper appears earlier in that chain, so
 * `retry curl x` and `retry sudo curl x` are wrapped, while `sudo curl x` and
 * the `curl` in `retry echo "$(curl x)"` are not.
 *
 * Facts that cannot be known statically are never guessed: a site whose chain
 * stops at a dynamic word or an unrecognized wrapper flag before reaching a
 * listed command does not report, and neither does a subcommand that is not
 * static. Commands inside command strings (`bash -c '…'`) are not commands to
 * this analysis and are out of scope.
 */
import type { RuleDefinition } from '@eslint/core';
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-ast/analyze';
import type { Argv0ChainWord, WrapperSpec } from 'sh-ast/analyze';
import { createRule } from './create-rule.js';
import type { ShellRuleContext, ShellRuleDefinition, ShellRuleVisitor } from './create-rule.js';

/**
 * Restricts a listed command to some of its subcommands, for commands such as
 * `git` where only some subcommands are in scope (`git fetch` is a network
 * call, `git status` is not).
 *
 * The flag fields describe the command's own options that may appear before
 * the subcommand (`git -C dir fetch`), in `sh-ast/analyze`'s `WrapperSpec`
 * vocabulary. The subcommand is found the way a wrapped command is: options
 * the command declares are skipped, and a flag it does not declare leaves the
 * subcommand unknown, so the invocation is not reported.
 *
 * @public
 */
export interface WrapperRuleSubcommands {
  /** The subcommands that make an invocation of the command count, such as `['fetch', 'push']`. */
  readonly names: readonly string[];
  /** The command's options before the subcommand that take no operand (`--bare`). */
  readonly noArgFlags?: readonly string[];
  /** The command's options before the subcommand that take one operand (`-C <dir>`). */
  readonly argFlags?: readonly string[];
  /**
   * The command's options after which it runs no subcommand at all
   * (`git --version fetch` prints the version). An invocation with one of
   * these is never reported.
   */
  readonly stopsChainFlags?: readonly string[];
}

/**
 * What a "must be run through a wrapper" rule enforces. Passed to
 * {@link createWrapperRule}.
 *
 * @public
 */
export interface WrapperRuleConfig {
  /**
   * The command names that must be run through the wrapper, matched against a
   * command's exact static name (`curl`, not `/usr/bin/curl`).
   */
  readonly commands: readonly string[];
  /**
   * The wrapper the commands must be run through. A string names a wrapper
   * that takes no options of its own (`retry curl x`), unless it names one of
   * `sh-ast/analyze`'s default transparent wrappers (`timeout`, `nice`, …),
   * whose known option shape is used. A `WrapperSpec` declares the wrapper's
   * option shape, so that `retry -n 3 curl x` is recognized as `curl` run
   * through `retry`; any of its `names` counts as the wrapper.
   */
  readonly wrapper: string | WrapperSpec;
  /**
   * Listed commands that count only with some subcommands, keyed by command
   * name. A listed command with no entry here counts with any arguments.
   */
  readonly subcommands?: Readonly<Record<string, WrapperRuleSubcommands>>;
}

/**
 * The message ids a wrapper rule reports with: `unwrappedCommand` names the
 * command (with its subcommand, when one was matched) and the wrapper.
 *
 * @public
 */
export type WrapperRuleMessageId = 'unwrappedCommand';

/**
 * The messages every wrapper rule reports with. Shared so that a rule which
 * delegates to the factory (`sh/require-network-wrapper`) declares exactly the
 * messages the factory's listeners report.
 *
 * @internal
 */
export const WRAPPER_RULE_MESSAGES: Readonly<Record<WrapperRuleMessageId, string>> = {
  unwrappedCommand: '`{{command}}` must be run through `{{wrapper}}`.',
};

/** The rule name `createRule` receives for every factory-made rule; only its docs page is used. */
const WRAPPER_RULE_NAME = 'wrapper-rule';

/** The page, relative to this package's `docs/`, documenting every factory-made rule. */
const WRAPPER_RULES_DOCS_PAGE = 'wrapper-rules.md';

/**
 * A validated, lookup-ready form of a {@link WrapperRuleConfig}: everything a
 * rule's listeners need, computed once when the rule is created.
 */
interface CompiledWrapperRule {
  /** Listed command names. */
  readonly commands: ReadonlySet<string>;
  /** Every name the bound wrapper is recognized by. */
  readonly wrapperNames: ReadonlySet<string>;
  /** The wrapper's names as they appear in messages: `retry`, or `retry` or `with-retry`. */
  readonly wrapperLabel: string;
  /** Subcommand restrictions by listed command name. */
  readonly subcommands: ReadonlyMap<string, ReadonlySet<string>>;
  /** The full wrapper table passed to `resolveInvokedCommand` for every site. */
  readonly transparentWrappers: readonly WrapperSpec[];
}

/** `true` when `value` is an array of non-empty strings. */
function isStringArray(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) &&
    value.every((item: unknown) => typeof item === 'string' && item.length > 0)
  );
}

/**
 * Checks `config` and builds its lookup form. Throws `TypeError` naming the
 * offending field, so a malformed binding fails when a rule pack is loaded
 * rather than in the middle of linting a file.
 */
function compileWrapperRule(config: WrapperRuleConfig): CompiledWrapperRule {
  const { commands, wrapper, subcommands = {} } = config as Partial<WrapperRuleConfig>;
  if (!isStringArray(commands)) {
    throw new TypeError('createWrapperRule: `commands` must be an array of non-empty strings');
  }

  let wrapperSpec: WrapperSpec;
  if (typeof wrapper === 'string' && wrapper.length > 0) {
    wrapperSpec = DEFAULT_TRANSPARENT_WRAPPERS.find((spec) => spec.names.includes(wrapper)) ?? {
      names: [wrapper],
    };
  } else if (
    typeof wrapper === 'object' &&
    isStringArray((wrapper as Partial<WrapperSpec>).names) &&
    wrapper.names.length > 0
  ) {
    wrapperSpec = wrapper;
  } else {
    throw new TypeError(
      'createWrapperRule: `wrapper` must be a non-empty string or a WrapperSpec with non-empty `names`',
    );
  }

  const subcommandSpecs: WrapperSpec[] = [];
  const subcommandNames = new Map<string, ReadonlySet<string>>();
  for (const [command, restriction] of Object.entries(subcommands)) {
    if (!isStringArray(restriction.names) || restriction.names.length === 0) {
      throw new TypeError(
        `createWrapperRule: \`subcommands.${command}.names\` must be a non-empty array of non-empty strings`,
      );
    }
    subcommandNames.set(command, new Set(restriction.names));
    // Modeling the command as a transparent wrapper makes `resolveArgv0`
    // locate its subcommand exactly as it locates a wrapped command: the
    // declared options are skipped, and an undeclared flag stops the chain.
    subcommandSpecs.push({
      names: [command],
      ...(restriction.noArgFlags && { noArgFlags: restriction.noArgFlags }),
      ...(restriction.argFlags && { argFlags: restriction.argFlags }),
      ...(restriction.stopsChainFlags && { stopsChainFlags: restriction.stopsChainFlags }),
    });
  }

  // `resolveArgv0` uses the first entry whose names match, so an entry this
  // rule supplies replaces any default entry with the same name rather than
  // competing with it.
  const supplied = [wrapperSpec, ...subcommandSpecs];
  const suppliedNames = new Set(supplied.flatMap((spec) => spec.names));
  const transparentWrappers = [
    ...supplied,
    ...DEFAULT_TRANSPARENT_WRAPPERS.filter(
      (spec) => !spec.names.some((name) => suppliedNames.has(name)),
    ),
  ];

  return {
    commands: new Set(commands),
    wrapperNames: new Set(wrapperSpec.names),
    wrapperLabel: wrapperSpec.names.join('` or `'),
    subcommands: subcommandNames,
    transparentWrappers,
  };
}

/** The static text of a chain word, or `null` when it is not static. */
function staticText(word: Argv0ChainWord | undefined): string | null {
  return word?.static === true ? word.text : null;
}

/**
 * Builds the listeners that enforce `compiled` for one file. Every command
 * site in the file, including those inside command substitutions and
 * functions, is checked once.
 */
function wrapperRuleListeners<RuleOptions extends unknown[]>(
  compiled: CompiledWrapperRule,
  context: ShellRuleContext<RuleOptions, WrapperRuleMessageId>,
): ShellRuleVisitor {
  const { sourceCode } = context;
  return {
    File() {
      for (const site of sourceCode.getCommandSites()) {
        const { chain } = site.resolveInvokedCommand({
          transparentWrappers: compiled.transparentWrappers,
        });
        const finding = findListedCommand(compiled, chain);
        if (finding === null || finding.wrapped) continue;
        context.report({
          node: site.node,
          messageId: 'unwrappedCommand',
          data: { command: finding.command, wrapper: compiled.wrapperLabel },
        });
      }
    },
  };
}

/** A listed command found in a resolution chain, and whether the wrapper encloses it. */
interface ListedCommandFinding {
  /** The command as named in the message: `curl`, or `git fetch` with its subcommand. */
  readonly command: string;
  /** `true` when the bound wrapper appears earlier in the chain. */
  readonly wrapped: boolean;
}

/**
 * Finds the first listed command in `chain` (outermost first) that counts,
 * and whether the wrapper encloses it. A command restricted to subcommands
 * counts only when the next chain word is one of them. The scan stops at the
 * first word that is not static: `resolveArgv0` never resolves past one.
 */
function findListedCommand(
  compiled: CompiledWrapperRule,
  chain: readonly Argv0ChainWord[],
): ListedCommandFinding | null {
  for (const [index, word] of chain.entries()) {
    const name = staticText(word);
    if (name === null) return null;
    if (!compiled.commands.has(name)) continue;

    let command = name;
    const allowed = compiled.subcommands.get(name);
    if (allowed !== undefined) {
      const subcommand = staticText(chain[index + 1]);
      if (subcommand === null || !allowed.has(subcommand)) continue;
      command = `${name} ${subcommand}`;
    }
    const wrapped = chain.slice(0, index).some((outer) => {
      const outerName = staticText(outer);
      return outerName !== null && compiled.wrapperNames.has(outerName);
    });
    return { command, wrapped };
  }
  return null;
}

/**
 * The wrapper-rule factory, typed for this package's rules: it is what
 * {@link createWrapperRule} returns, with the shell-specific rule type and an
 * options tuple chosen by the caller. A built-in rule whose config comes from
 * its own options (`sh/require-network-wrapper`) builds the factory's rule
 * per config and calls its `create` with its own context, so the options
 * tuple is that rule's. The factory's rule itself reads no options.
 *
 * @internal
 */
export function buildWrapperRule<RuleOptions extends unknown[] = []>(
  config: WrapperRuleConfig,
): ShellRuleDefinition<RuleOptions, WrapperRuleMessageId> {
  const compiled = compileWrapperRule(config);
  const listed = [...compiled.commands].map((command) => `\`${command}\``).join(', ');
  return createRule<RuleOptions, WrapperRuleMessageId>({
    name: WRAPPER_RULE_NAME,
    docsPage: WRAPPER_RULES_DOCS_PAGE,
    meta: {
      type: 'problem',
      docs: {
        description: `Require ${listed} to be run through \`${compiled.wrapperLabel}\``,
      },
      schema: [],
      messages: WRAPPER_RULE_MESSAGES,
    },
    create: (context) => wrapperRuleListeners(compiled, context),
  });
}

/**
 * Creates a rule that reports every listed command that is not run through
 * `config.wrapper`, for a rule pack's "must be wrapped by X" policies:
 *
 * ```js
 * import { createWrapperRule } from '@eslint-sh/eslint-plugin';
 *
 * export const requireAudit = createWrapperRule({
 *   commands: ['kubectl', 'terraform'],
 *   wrapper: 'audit-run',
 * });
 * ```
 *
 * The rule declares `meta.languages: ["sh/sh"]`, takes no options (the
 * config is bound here), and reports with message id `unwrappedCommand`,
 * naming the command and the wrapper. A listed command is wrapped when the
 * wrapper encloses it in `sh-ast/analyze`'s transparent-wrapper chain, so
 * `audit-run sudo kubectl apply` is wrapped. Commands inside `$(…)`, functions,
 * and pipelines are checked; a command whose name or subcommand is not static
 * is not reported.
 *
 * @param config - The commands, the wrapper they must be run through, and any
 * subcommand restrictions.
 * @returns An ESLint rule for the `sh/sh` language.
 * @throws TypeError when `config` is malformed (no `commands` array, an empty
 * wrapper name, or a subcommand restriction without `names`).
 *
 * @public
 */
export function createWrapperRule(config: WrapperRuleConfig): RuleDefinition {
  return buildWrapperRule(config);
}
