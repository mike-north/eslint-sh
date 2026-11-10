/**
 * `no-root-commands`: flags commands that need root privileges in a container entrypoint.
 *
 * Containers should run as an unprivileged user, so an entrypoint that installs packages, creates
 * users or changes ownership either fails at run time or silently forces the image to stay root.
 * Those steps belong in the image build. What "needs root" is a project decision, so the rule is
 * configured with the commands that count rather than shipping an opinion about every tool.
 *
 * A command is reported when the command that actually runs (after transparent wrappers such as
 * `env`, `nice` or `exec`; by basename, so `/usr/sbin/useradd` counts) is listed, or when it is run through a privilege wrapper (`sudo`), which
 * asks for root whatever it runs. A listed command may be restricted to some subcommands
 * (`apt-get install`), located the way `createWrapperRule` locates them: declared options are
 * skipped, and an option that takes an operand has its operand skipped too. A subcommand the file
 * cannot determine (`apt-get "$verb"`) is never reported, matching the plugin's rule of not
 * guessing.
 *
 * `createWrapperRule` was tried first and does not fit: it can only require that a wrapper
 * precedes a listed command, and cannot flag the command itself.
 *
 * This policy checks represented, statically identified commands. Opaque executable
 * syntax is outside that named-command scope; no-dynamic-invocation reports those
 * inventory limits when a project requires execution completeness.
 */
import { defineShellRule } from '@eslint-sh/eslint-plugin';
import type { ShellCommandSite, WrapperSpec } from '@eslint-sh/eslint-plugin';
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-analysis';

/** The options of the rule's one options object; every field has a default. @public */
export interface NoRootCommandsOptions {
  /** Commands that need root whenever they run. Replaces the default list. */
  readonly commands?: readonly string[];
  /**
   * Commands that need root only for some subcommands, keyed by command name. `argFlags` lists the
   * command's options that take an operand, so the operand is not mistaken for the subcommand.
   */
  readonly subcommands?: Readonly<
    Record<string, { readonly names: readonly string[]; readonly argFlags?: readonly string[] }>
  >;
  /** Wrappers that ask for root, whatever they run. Defaults to `['sudo']`. */
  readonly privilegeWrappers?: readonly string[];
}

type Options = [NoRootCommandsOptions?];

/** What a project that sets no `commands` gets: tools that edit system state an image build owns. */
const DEFAULT_COMMANDS: readonly string[] = [
  'addgroup',
  'adduser',
  'chroot',
  'groupadd',
  'mount',
  'umount',
  'useradd',
  'usermod',
];

/**
 * `apt-get` and `apk` need root only to change the package set, not to query it. `argFlags` lists
 * each tool's global options that take an operand, so `apt-get -t stable install` and
 * `apk --repository URL add` find `install` and `add` instead of mistaking the operand for the
 * subcommand. Attached forms (`-oKey=value`, `--option=Key=value`) are single words and need no
 * entry.
 */
const DEFAULT_SUBCOMMANDS: NonNullable<NoRootCommandsOptions['subcommands']> = {
  'apt-get': {
    names: ['install', 'remove', 'purge', 'upgrade', 'update'],
    argFlags: [
      '-c',
      '-o',
      '-t',
      '--config-file',
      '--option',
      '--target-release',
      '--default-release',
    ],
  },
  apk: {
    names: ['add', 'del', 'upgrade', 'update'],
    argFlags: [
      '-X',
      '-p',
      '--repository',
      '--root',
      '--repositories-file',
      '--keys-dir',
      '--cache-dir',
      '--arch',
    ],
  },
};

/** The last path component of `text` (the whole text when it has no slash). */
function basename(text: string): string {
  return text.slice(text.lastIndexOf('/') + 1);
}

/**
 * One resolved word of a command line. Derived from `ShellCommandSite` because the plugin's
 * `WordResolution` export is not described in its documentation.
 */
type ResolvedWord = ShellCommandSite['argv'][number];

/**
 * The first word after the command that is a subcommand: options are skipped, along with the
 * operand of each option in `argFlags`. `null` when a word that is not statically known comes
 * first, because the subcommand is then unknowable.
 */
function subcommandOf(
  operands: readonly ResolvedWord[],
  argFlags: readonly string[],
): string | null {
  for (let index = 0; index < operands.length; index++) {
    const word = operands[index];
    if (!word.static) return null;
    if (argFlags.includes(word.text)) {
      index++;
    } else if (!word.text.startsWith('-')) {
      return word.text;
    }
  }
  return null;
}

/** The wrapper table that follows the defaults plus any privilege wrapper they do not know. */
function wrapperTable(privilegeWrappers: readonly string[]): readonly WrapperSpec[] {
  const known = new Set(DEFAULT_TRANSPARENT_WRAPPERS.flatMap((spec) => spec.names));
  const extra = privilegeWrappers.filter((name) => !known.has(name));
  return extra.length === 0
    ? DEFAULT_TRANSPARENT_WRAPPERS
    : [...DEFAULT_TRANSPARENT_WRAPPERS, { names: extra }];
}

const noRootCommands = defineShellRule<Options, 'needsRoot' | 'viaPrivilegeWrapper'>({
  meta: {
    type: 'problem',
    docs: {
      description: 'disallow commands that need root in a container entrypoint',
    },
    schema: [
      {
        type: 'object',
        properties: {
          commands: { type: 'array', items: { type: 'string', minLength: 1 }, uniqueItems: true },
          subcommands: {
            type: 'object',
            additionalProperties: {
              type: 'object',
              properties: {
                names: { type: 'array', items: { type: 'string', minLength: 1 }, minItems: 1 },
                argFlags: { type: 'array', items: { type: 'string', minLength: 1 } },
              },
              required: ['names'],
              additionalProperties: false,
            },
          },
          privilegeWrappers: {
            type: 'array',
            items: { type: 'string', minLength: 1 },
            uniqueItems: true,
          },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      needsRoot: '`{{command}}` needs root; do it while building the image, not in the entrypoint.',
      viaPrivilegeWrapper:
        '`{{wrapper}}` asks for root; the entrypoint should already run as the service user.',
    },
  },
  create(context) {
    const [options = {}] = context.options;
    const commands = new Set(options.commands ?? DEFAULT_COMMANDS);
    const subcommands = options.subcommands ?? DEFAULT_SUBCOMMANDS;
    const privilegeWrappers = options.privilegeWrappers ?? ['sudo'];
    const transparentWrappers = wrapperTable(privilegeWrappers);

    /** Reports `site` when what it runs needs root; at most one report per command. */
    const check = (site: ShellCommandSite): void => {
      // Root policy names the programs being launched; a command string does
      // not change whether its interpreter is one of the configured programs.
      const resolution = site.resolveInvokedCommand({
        transparentWrappers,
        embeddedCommandInterpreters: [],
      });
      // Absolute wrappers stay in the chain after resolution passes them. Match
      // their basename here as well as when a path remains the effective word.
      const wrapper = resolution.chain.find(
        (word) =>
          word.static &&
          (privilegeWrappers.includes(word.text) ||
            privilegeWrappers.includes(basename(word.text))),
      );
      if (wrapper?.static) {
        context.report({
          node: site.node,
          messageId: 'viaPrivilegeWrapper',
          data: {
            wrapper: privilegeWrappers.includes(wrapper.text)
              ? wrapper.text
              : basename(wrapper.text),
          },
        });
        return;
      }

      const { effective, chainIndices } = resolution;
      if (!effective.static) return;
      // A command run by path is the command, as in `createWrapperRule`: `/usr/sbin/useradd`.
      const name = basename(effective.text);
      if (privilegeWrappers.includes(name)) {
        context.report({
          node: site.node,
          messageId: 'viaPrivilegeWrapper',
          data: { wrapper: name },
        });
        return;
      }
      if (Object.hasOwn(subcommands, name)) {
        const restriction = subcommands[name];
        const operands = site.argv.slice((chainIndices.at(-1) ?? 0) + 1);
        const subcommand = subcommandOf(operands, restriction.argFlags ?? []);
        if (subcommand !== null && restriction.names.includes(subcommand)) {
          context.report({
            node: site.node,
            messageId: 'needsRoot',
            data: { command: `${name} ${subcommand}` },
          });
        }
      } else if (commands.has(name)) {
        context.report({ node: site.node, messageId: 'needsRoot', data: { command: name } });
      }
    };

    return {
      File() {
        for (const site of context.sourceCode.getCommandInventory().commands) check(site);
      },
    };
  },
});

export { noRootCommands };
