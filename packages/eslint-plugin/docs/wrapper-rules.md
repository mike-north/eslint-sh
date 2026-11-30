# Wrapper rules

Many projects require some commands to run through a wrapper: network calls through a retry
helper, infrastructure changes through an audit logger, deploys through a lock. These are
"command X must be run through wrapper Y" policies. `createWrapperRule` builds a rule that
enforces one, and `sh/require-network-wrapper` is the built-in rule made with it.

Which commands need a wrapper, and which wrapper, is your project's policy. This plugin ships no
wrapper name. You bind both, either in a rule pack with `createWrapperRule` or in your config
with [`sh/require-network-wrapper`](./rules/require-network-wrapper.md)'s `wrapper` option.

Project wrapper facts are shared through
`settings: { sh: { transparentWrappers: ['with-retry'] } }`. This rule follows
those wrappers and the shared network wrapper; see [shared transparent wrappers](./transparent-wrappers.md).

## `createWrapperRule`

```ts
import type { RuleDefinition } from '@eslint/core';
import type { WrapperSpec } from '@eslint-sh/eslint-plugin';

interface WrapperRuleConfig {
  /** Command names that must be run through the wrapper. */
  readonly commands: readonly string[];
  /** The wrapper: a name, or a WrapperSpec that declares its options. */
  readonly wrapper: string | WrapperSpec;
  /** Listed commands that count only with some subcommands, keyed by command name. */
  readonly subcommands?: Readonly<Record<string, WrapperRuleSubcommands>>;
  /** Invocations that only act locally and are not reported, keyed by the command as the message names it. */
  readonly localInvocations?: Readonly<Record<string, WrapperRuleLocalInvocation>>;
  /** Overrides the rule's meta.docs.url and meta.docs.description. */
  readonly docs?: { readonly url?: string; readonly description?: string };
}

/** The command's own options before the subcommand use WrapperSpec's flag fields. */
interface WrapperRuleSubcommands
  extends Pick<WrapperSpec, 'noArgFlags' | 'argFlags' | 'stopsChainFlags'> {
  /** The subcommands that make an invocation count. */
  readonly names: readonly string[];
}

interface WrapperRuleLocalInvocation {
  /** Complete argument lists (after the command and its subcommand) that are local. */
  readonly argLists?: readonly (readonly string[])[];
  /** Local when the first operand is a static word starting with one of `localPrefixes`. */
  readonly localOperand?: Pick<WrapperSpec, 'noArgFlags' | 'argFlags'> & {
    readonly localPrefixes: readonly string[];
  };
}

function createWrapperRule(config: WrapperRuleConfig): RuleDefinition;
```

The returned rule:

- declares `meta.languages: ["sh/sh"]`, so ESLint applies it only to files linted with this
  plugin's shell language;
- takes no options, because the config is bound when the rule is made;
- reports message id `unwrappedCommand` on each command that should be wrapped and is not, naming
  the command and the wrapper: `` `kubectl` must be run through `audit-run`. ``
- has a `meta.docs.url` pointing at this page and a `meta.docs.description` naming the commands
  and the wrapper, unless `docs` overrides them. Set `docs.url` to your pack's own documentation,
  so the link in a lint report leads your users to your policy.

`createWrapperRule` throws a `TypeError` when the config is malformed: no `commands` array, an
empty wrapper name, a `WrapperSpec` with no `names`, a subcommand entry with no `names`, or a
`docs.url` or `docs.description` that is not a non-empty string, or a malformed `localInvocations`
entry.

## Example: a rule pack

This pack requires `kubectl` and `terraform apply`/`terraform destroy` to be run through its
`audit-run` wrapper. `audit-run` takes a `--ticket <id>` option, and terraform's `-no-color` may
come before its subcommand. This file ships with the package as
`docs/examples/audit-wrapper-pack.mjs`, and CI runs it.

```mjs
/**
 * A rule pack that requires infrastructure CLIs to be run through its
 * `audit-run` wrapper. From `../wrapper-rules.md`, and run in CI.
 */
import { createWrapperRule } from '@eslint-sh/eslint-plugin';

const requireAudit = createWrapperRule({
  commands: ['kubectl', 'terraform'],
  wrapper: { names: ['audit-run'], argFlags: ['--ticket'] },
  subcommands: {
    terraform: { names: ['apply', 'destroy'], noArgFlags: ['-no-color'] },
  },
});

export default { rules: { 'require-audit': requireAudit } };
```

Register the pack beside this plugin and turn the rule on:

```js
// eslint.config.js
import sh from '@eslint-sh/eslint-plugin';
import acme from './audit-wrapper-pack.mjs';

export default [
  {
    files: ['**/*.sh'],
    plugins: { sh, acme },
    language: 'sh/sh',
    rules: { 'acme/require-audit': 'error' },
  },
];
```

```sh
kubectl apply -f app.yaml                        # reported: kubectl is not wrapped
terraform -no-color apply                        # reported as `terraform apply`
audit-run --ticket OPS-1 kubectl apply -f a.yaml # clean
terraform plan                                   # clean: plan is not a listed subcommand
```

## What counts as wrapped

Every command in the file is checked: top level, in functions, in pipelines, in conditionals,
and inside command substitutions (`$(…)`).

For each command, the rule follows its command word through transparent wrappers, the way
`ShellSourceCode.resolveInvokedCommand` does. The default wrappers (`command`, `exec`, `env`,
`nohup`, `nice`, `time`, `timeout`, `sudo`) are followed, and so is your wrapper. The result is a
chain, outermost first: `retry sudo curl x` runs `retry`, then `sudo`, then `curl`.

- A listed command is **wrapped** when your wrapper appears earlier in its chain. So
  `retry curl x` and `retry sudo curl x` are wrapped, and so is `sudo retry curl x`.
- `sudo curl x` is **not** wrapped: `sudo` is not your wrapper.
- A command substitution is a separate command. In `retry echo "$(curl x)"`, `retry` wraps `echo`,
  and the `curl` inside `$(…)` is reported.
- `retry echo; curl x` is two commands, and `curl x` is reported.

### Declaring the wrapper's options

A wrapper given as a string is assumed to take no options of its own, so the word after it is
the command it runs. When your wrapper has options, give a `WrapperSpec` (from `sh-analysis`,
re-exported by this package) that declares them:

```js
wrapper: { names: ['retry'], argFlags: ['-n'] }  // retry -n 3 curl x  →  curl, wrapped
```

`noArgFlags` lists options without an operand and `argFlags` options with one. An `argFlags`
option is recognized as `-n 3` and `-n3`, and a `--long` one also as `--long=value`. Every listed
`names` entry counts as the wrapper. A wrapper string that names one of the default wrappers,
such as `timeout`, uses that wrapper's known option shape (`timeout 10 curl x`).

### What is never guessed

The rule reports only what it can determine from the source:

- A dynamic command word (`"$client" x`) is not a listed command.
- When the chain reaches an option your wrapper does not declare, the command it runs is unknown,
  and nothing is reported. Declare the option to have the command checked.
- When a command restricted to subcommands has an undeclared option or a dynamic word before
  its subcommand (`git "$op"`), the subcommand is unknown, and nothing is reported.
- Command strings run by another shell (`bash -c 'curl x'`) are text, not commands, and are not
  checked.

### Functions the file defines

A call to a function the file defines is not reported, wherever the function is defined (its
definition may come after the call). `curl() { retry command curl "$@"; }` followed by `curl x`
runs the function, not the external `curl`. This matches how
[`sh/no-undeclared-commands`](./rules/README.md) treats in-file functions. Only the command word
itself is looked up as a function. A real invocation inside the function (`command curl x`), a
call behind another wrapper (`sudo curl x`), and a call by path (`/usr/bin/curl x`) run the
external command and are still reported.

### Local-only invocations

Some invocations of a listed command never leave the machine. `localInvocations` names them,
keyed by the command as the message names it (`curl`, or `git clone` for a command with a
subcommand), so the factory itself knows no command:

- `argLists` are complete argument lists that are local. They match exactly:
  `{ curl: { argLists: [['--version'], ['--help']] } }` allows `curl --version` and `curl --help`
  but still reports `curl --version https://example.com`, which makes the request.
- `localOperand` makes the invocation local when its first operand, found after the declared
  `noArgFlags` and `argFlags` (a `--` ends the options), is a static word starting with one of
  `localPrefixes`. `{ 'git clone': { localOperand: { localPrefixes: ['./', '../', '/', 'file://'] } } }`
  allows `git clone ./x` and `git clone --depth 1 /srv/x.git`. Only the operand decides: words
  after it (`git clone ./x "$dest"`), and the value of a declared option (`--depth "$n"`), may be
  dynamic. An operand that is dynamic, or that follows an option the entry does not declare, is
  not known to be local and is reported. The whole argument list up to a literal `--` is read, not
  only up to the operand, because options may follow operands (`git clone ./x --recurse-submodules`):
  an option the entry does not declare anywhere before `--` makes the invocation not local, and
  words after `--` are operands. Leave an option out of the entry when it can make the
  command reach elsewhere (`--recurse-submodules`).

Anything that is not provably local is reported.

### Commands run by path

A command word that contains a slash is matched by its basename, so running a command by path
cannot bypass the policy. `/usr/bin/curl x` and `./bin/curl x` are `curl`, and the message names
`curl`. The same holds for wrappers: `/usr/local/bin/retry curl x` is `curl` run through `retry`,
with `retry`'s declared options, and `/usr/bin/sudo curl x` is `curl` run through `sudo`. Only the
whole basename is compared. A word like `"$dir"/curl` matches when analysis guarantees one field ending in `/curl`. Following a wrapper through an unresolved path or resolving a subcommand after it still requires an analyzable chain.

### Subcommands

`subcommands` restricts a listed command to some subcommands. The subcommand is the word the
command runs after its own options, located the way a wrapped command is located: options in
`noArgFlags` and `argFlags` are skipped, and an option in `stopsChainFlags` means no subcommand
runs. The message names the command with its subcommand: `` `git fetch` must be run through
`retry`. ``

A `WrapperSpec` may set `shellBuiltin: true` for a wrapper that runs inside the current shell.
Such entries match exact names: an executable such as `/tmp/command` is not the `command`
builtin and its argument words remain opaque. Omitted or false retains utility-wrapper path
matching. The same boolean field is accepted in the network-wrapper option and setting.

See [error codes](error-codes.md) for stable configuration and helper failure identities.
