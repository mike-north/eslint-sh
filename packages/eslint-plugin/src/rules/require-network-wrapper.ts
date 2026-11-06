/**
 * `sh/require-network-wrapper`: every network command must be run through the
 * project's configured wrapper (a retry, audit, or proxy helper).
 *
 * This is the built-in instance of `createWrapperRule`: the commands
 * default to common network clients, and the wrapper comes from the user's
 * shared `settings: { sh: { networkWrapper: 'with-retry' } }` or the local
 * `wrapper` option. Conflicting values throw, so policies cannot silently disagree. The wrapper has **no default**.
 * Which wrapper guards network calls is a project's policy, and a generic
 * linter must not invent it, so with neither set the rule is inert: it
 * registers no listeners, reports nothing, and never analyzes the file.
 *
 * `git` counts only for the subcommands that talk to a remote (`fetch`,
 * `clone`, `pull`, `push`), found after git's own global options
 * (`git -C dir fetch`).
 *
 * This policy checks represented, statically identified commands. Opaque executable
 * syntax is outside that named-command scope; no-dynamic-invocation reports those
 * inventory limits when a project requires execution completeness.
 */
import { configurationMessage } from '../configuration-message.js';
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-analysis';
import type { WrapperSpec } from 'sh-analysis';
import { createRule } from './create-rule.js';
import { WRAPPER_RULE_MESSAGES, buildWrapperRule } from './create-wrapper-rule.js';
import type {
  WrapperRuleConfig,
  WrapperRuleLocalInvocation,
  WrapperRuleMessageId,
  WrapperRuleSubcommands,
} from './create-wrapper-rule.js';
import type { ShellRuleVisitor } from './define-shell-rule.js';
import {
  networkWrapperSpec,
  readNetworkWrapperSetting,
  sameWrapperSpec,
} from './resolve-network-wrapper.js';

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
 * configured `commands`, or `additionalCommands`.
 */
const NETWORK_SUBCOMMANDS: Readonly<Record<string, WrapperRuleSubcommands>> = {
  git: GIT_NETWORK_SUBCOMMANDS,
};

/**
 * The invocations of the default network commands that touch no network:
 * their version and help output, and `git clone` from a local path. These
 * are the rule's own binding of the factory's `localInvocations`; the factory
 * names no command.
 *
 * `curl --help all` is curl's full help listing, and `-V` and `-h` are the
 * short forms of `--version` and `--help`. The argument lists match exactly,
 * so `curl --version https://example.com`, which still makes the request, is
 * reported. A clone source is local when it is a path (`./x`, `../x`, `/x`) or
 * a `file://` URL; a dynamic source or a remote URL is not, and only the
 * source decides, so a dynamic destination does not matter. The `git clone`
 * option lists follow git-clone(1), minus the options that can reach a
 * remote whatever the source is: `--recurse-submodules`, `--recursive` and
 * `--remote-submodules` (a local repository's `.gitmodules` may point at a
 * remote URL) and `--bundle-uri` (which fetches the bundle from its URL). Such
 * a clone is not provably local and is reported. `--no-recurse-submodules`
 * only turns recursion off, so it is skipped.
 *
 * @see https://git-scm.com/docs/git-clone
 */
const NETWORK_LOCAL_INVOCATIONS: Readonly<Record<string, WrapperRuleLocalInvocation>> = {
  curl: {
    argLists: [['--version'], ['-V'], ['--help'], ['-h'], ['--help', 'all'], ['-h', 'all']],
  },
  wget: { argLists: [['--version'], ['-V'], ['--help'], ['-h']] },
  'git clone': {
    localOperand: {
      localPrefixes: ['./', '../', '/', 'file://'],
      noArgFlags: [
        '-l',
        '--local',
        '--no-hardlinks',
        '-s',
        '--shared',
        '--dissociate',
        '-q',
        '--quiet',
        '-v',
        '--verbose',
        '--progress',
        '-n',
        '--no-checkout',
        '--bare',
        '--mirror',
        '--single-branch',
        '--no-single-branch',
        '--no-tags',
        '--shallow-submodules',
        '--no-shallow-submodules',
        '--sparse',
        '--reject-shallow',
        '--no-reject-shallow',
        '--no-recurse-submodules',
        '--also-filter-submodules',
        '-4',
        '--ipv4',
        '-6',
        '--ipv6',
      ],
      argFlags: [
        '-o',
        '--origin',
        '-b',
        '--branch',
        '-u',
        '--upload-pack',
        '--reference',
        '--reference-if-able',
        '--separate-git-dir',
        '--depth',
        '--shallow-since',
        '--shallow-exclude',
        '-c',
        '--config',
        '--template',
        '--filter',
        '-j',
        '--jobs',
        '--server-option',
        '--ref-format',
      ],
    },
  },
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
   * `WrapperSpec` declaring the wrapper's option shape. Unset falls back to
   * `settings: { sh: { networkWrapper: 'with-retry' } }`; conflicting values
   * throw instead of overriding the shared policy. With neither, the rule is inert.
   */
  readonly wrapper?: string | WrapperSpec;
  /** Commands checked in addition to `commands` (or its default). */
  readonly additionalCommands?: readonly string[];
}

/** A JSON-schema array of non-empty strings. */
const STRING_LIST_SCHEMA = {
  type: 'array',
  items: { type: 'string', minLength: 1 },
} as const;

/**
 * The JSON-expressible form of a `WrapperSpec`, for the `wrapper` option.
 * Assignment-like operands are skipped only under an explicit
 * `assignmentOperands` grammar (`shell-identifier`, `env`, or `sudo`);
 * omission leaves them available as command candidates. `noArgFlagPattern`
 * is a `RegExp`, so a rule pack needing a flag pattern binds its wrapper
 * with `createWrapperRule` instead of JSON configuration.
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
    shellBuiltin: { type: 'boolean' },
  },
  required: ['names'],
  additionalProperties: false,
} as const;

/**
 * Resolves the factory config this rule enforces for one set of options, or
 * `null` when no wrapper is configured. The configured rule ID names local
 * options; shared project facts always retain the canonical settings.sh path.
 */
function wrapperRuleConfig(
  options: RequireNetworkWrapperOptions | undefined,
  settings: Readonly<Record<string, unknown>>,
  ruleId: string,
): WrapperRuleConfig | null {
  const shared = readNetworkWrapperSetting(settings);
  if (options?.wrapper !== undefined && shared !== undefined) {
    const configured = options.wrapper;
    const option =
      typeof configured === 'string'
        ? (DEFAULT_TRANSPARENT_WRAPPERS.find((spec) => spec.names.includes(configured)) ?? {
            names: [configured],
          })
        : configured;
    const network = networkWrapperSpec(settings);
    if (network !== null && !sameWrapperSpec(option, network)) {
      throw Object.assign(
        new Error(
          configurationMessage(
            `rules[${JSON.stringify(ruleId)}].wrapper`,
            'conflicts with settings.sh.networkWrapper; configure one shared network policy',
            configured,
          ),
        ),
        { code: 'ESLINT_SH_WRAPPER_CONFLICT' },
      );
    }
  }
  const wrapper = shared ?? options?.wrapper;
  if (wrapper === undefined) return null;
  return {
    // An explicit replacement (even []) selects the base; additions extend it.
    // The factory normalizes names to a set, so overlap never multiplies reports.
    commands: [
      ...(options?.commands ?? DEFAULT_NETWORK_COMMANDS),
      ...(options?.additionalCommands ?? []),
    ],
    wrapper,
    subcommands: NETWORK_SUBCOMMANDS,
    localInvocations: NETWORK_LOCAL_INVOCATIONS,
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
          additionalCommands: STRING_LIST_SCHEMA,
        },
        additionalProperties: false,
      },
    ],
    messages: WRAPPER_RULE_MESSAGES,
  },
  create(context): ShellRuleVisitor {
    const config = wrapperRuleConfig(context.options[0], context.settings, context.id);
    if (config === null) return {};
    // The check itself is the rule `createWrapperRule` makes for this config
    // (`buildWrapperRule` is that factory, typed for built-in rules); this
    // rule only derives the config from the user's options and reports
    // through its own context.
    return buildWrapperRule<[RequireNetworkWrapperOptions?]>(config).create(context);
  },
});
