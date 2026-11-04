/**
 * `sh/require-network-wrapper`: every network command must be run through the
 * project's configured wrapper (a retry, audit, or proxy helper).
 *
 * This is the built-in instance of `createWrapperRule`: the commands
 * default to common network clients, and the wrapper comes from the user's
 * rule options. The wrapper has **no default**. Which wrapper guards network
 * calls is a project's policy, and a generic linter must not invent it, so
 * with no `wrapper` option the rule is inert: it registers no listeners,
 * reports nothing, and never analyzes the file.
 *
 * `git` counts only for the subcommands that talk to a remote (`fetch`,
 * `clone`, `pull`, `push`), found after git's own global options
 * (`git -C dir fetch`).
 */
import type { WrapperSpec } from 'sh-ast/analyze';
import { createRule } from './create-rule.js';
import { WRAPPER_RULE_MESSAGES, buildWrapperRule } from './create-wrapper-rule.js';
import type {
  WrapperRuleConfig,
  WrapperRuleMessageId,
  WrapperRuleSubcommands,
} from './create-wrapper-rule.js';
import type { ShellRuleVisitor } from './define-shell-rule.js';

/** The registry name of this rule (`sh/require-network-wrapper` in a user's config). */
const RULE_NAME = 'require-network-wrapper';

/**
 * The commands checked when the `commands` option is not set: clients whose
 * normal job is to talk to another host.
 */
const DEFAULT_NETWORK_COMMANDS: readonly string[] = [
  'curl',
  'wget',
  'nc',
  'ssh',
  'scp',
  'rsync',
  'git',
];

/**
 * `git`'s network subcommands, and the global options that may precede a
 * subcommand, so that `git -C dir fetch` is found as `fetch`.
 *
 * The option lists follow git(1)'s synopsis and OPTIONS. Options git treats
 * as "print something and exit" (`--version`, `--help`, the `--*-path`
 * queries, and `--exec-path` without a value) run no subcommand. An option not
 * listed here leaves the subcommand unknown, so the invocation is not
 * reported rather than guessed.
 *
 * @see https://git-scm.com/docs/git#_options
 */
const GIT_NETWORK_SUBCOMMANDS: WrapperRuleSubcommands = {
  names: ['fetch', 'clone', 'pull', 'push'],
  noArgFlags: [
    '-p',
    '--paginate',
    '-P',
    '--no-pager',
    '--no-replace-objects',
    '--no-lazy-fetch',
    '--no-optional-locks',
    '--no-advice',
    '--bare',
    '--literal-pathspecs',
    '--glob-pathspecs',
    '--noglob-pathspecs',
    '--icase-pathspecs',
  ],
  argFlags: [
    '-C',
    '-c',
    '--git-dir',
    '--work-tree',
    '--namespace',
    '--config-env',
    '--attr-source',
    // Only `--exec-path=<path>` reaches here: the bare flag is in
    // `stopsChainFlags`, which is checked first.
    '--exec-path',
  ],
  stopsChainFlags: [
    '-v',
    '--version',
    '-h',
    '--help',
    '--html-path',
    '--man-path',
    '--info-path',
    '--exec-path',
  ],
};

/**
 * The subcommand restrictions this rule always applies: `git` counts only for
 * its network subcommands, whether it comes from the default `commands`, a
 * configured `commands`, or `alsoTreatAsNetwork`.
 */
const NETWORK_SUBCOMMANDS: Readonly<Record<string, WrapperRuleSubcommands>> = {
  git: GIT_NETWORK_SUBCOMMANDS,
};

/**
 * The options of `sh/require-network-wrapper`.
 *
 * @internal
 */
export interface RequireNetworkWrapperOptions {
  /** Replaces the default network commands. */
  readonly commands?: readonly string[];
  /**
   * The wrapper network commands must be run through: a name, or a
   * `WrapperSpec` declaring the wrapper's option shape. Unset means the rule
   * is inert.
   */
  readonly wrapper?: string | WrapperSpec;
  /** Commands checked in addition to `commands` (or its default). */
  readonly alsoTreatAsNetwork?: readonly string[];
}

/** A JSON-schema array of non-empty strings. */
const STRING_LIST_SCHEMA = {
  type: 'array',
  items: { type: 'string', minLength: 1 },
} as const;

/**
 * The JSON-expressible form of a `WrapperSpec`, for the `wrapper` option.
 * `noArgFlagPattern` (a `RegExp`) and the legacy `skipAssignmentOperands` are
 * left out; a rule pack that needs them binds its wrapper with
 * `createWrapperRule` instead.
 */
const WRAPPER_SPEC_SCHEMA = {
  type: 'object',
  properties: {
    names: { ...STRING_LIST_SCHEMA, minItems: 1 },
    noArgFlags: STRING_LIST_SCHEMA,
    argFlags: STRING_LIST_SCHEMA,
    unresolvableFlags: STRING_LIST_SCHEMA,
    stopsChainFlags: STRING_LIST_SCHEMA,
    positionalOperandsBeforeCommand: { type: 'integer', minimum: 0 },
    assignmentOperands: { enum: ['shell-identifier', 'env', 'sudo'] },
  },
  required: ['names'],
  additionalProperties: false,
} as const;

/**
 * Resolves the factory config this rule enforces for one set of options, or
 * `null` when no wrapper is configured.
 */
function wrapperRuleConfig(
  options: RequireNetworkWrapperOptions | undefined,
): WrapperRuleConfig | null {
  const wrapper = options?.wrapper;
  if (wrapper === undefined) return null;
  return {
    commands: [
      ...(options?.commands ?? DEFAULT_NETWORK_COMMANDS),
      ...(options?.alsoTreatAsNetwork ?? []),
    ],
    wrapper,
    subcommands: NETWORK_SUBCOMMANDS,
  };
}

/**
 * The `sh/require-network-wrapper` rule module.
 *
 * @internal
 */
export const requireNetworkWrapper = createRule<
  [RequireNetworkWrapperOptions?],
  WrapperRuleMessageId
>({
  name: RULE_NAME,
  meta: {
    type: 'problem',
    docs: {
      description: 'Require network commands to be run through the configured wrapper',
    },
    schema: [
      {
        type: 'object',
        properties: {
          commands: STRING_LIST_SCHEMA,
          wrapper: { oneOf: [{ type: 'string', minLength: 1 }, WRAPPER_SPEC_SCHEMA] },
          alsoTreatAsNetwork: STRING_LIST_SCHEMA,
        },
        additionalProperties: false,
      },
    ],
    messages: WRAPPER_RULE_MESSAGES,
  },
  create(context): ShellRuleVisitor {
    const config = wrapperRuleConfig(context.options[0]);
    if (config === null) return {};
    // The check itself is the rule `createWrapperRule` makes for this config
    // (`buildWrapperRule` is that factory, typed for built-in rules); this
    // rule only derives the config from the user's options and reports
    // through its own context.
    return buildWrapperRule<[RequireNetworkWrapperOptions?]>(config).create(context);
  },
});
