# `sh/require-network-wrapper`

Require network commands (`curl`, `wget`, `ssh`, `git fetch`, …) to be run through your project's
configured wrapper, such as a retry or audit helper.

| Configs | Fixable     | Languages |
| ------- | ----------- | --------- |
| `agent-authored` (inert until a wrapper is configured) | not fixable | `sh/sh` |

## Rule details

Network calls fail in ways local commands don't: timeouts, rate limits, flaky DNS. Many projects
route every network call through one wrapper that retries, logs, or proxies it. This rule checks
that every network command a script runs goes through that wrapper.

**The wrapper has no default.** Which wrapper your project uses is your policy, and a generic
linter must not invent it. With no wrapper configured, the rule is inert: it reports nothing.

The rule checks every command in the file: top level, in functions, in pipelines, in
conditionals, and inside command substitutions (`$(…)`). A network command is reported (message
`unwrappedCommand`, on the whole command) unless the configured wrapper runs it. It is wrapped
when the wrapper encloses it, directly (`retry curl x`) or through transparent wrappers such as
`sudo`, `env`, or `nohup` (`retry sudo curl x`, `sudo retry curl x`). `sudo curl x` is not
wrapped, and neither is the `curl` in `retry echo "$(curl x)"`: the command substitution is its
own command. See [Wrapper rules](../wrapper-rules.md) for the full matching rules.

A command run by path is matched by its known basename, including when the directory varies, so `/usr/bin/curl x` and `./bin/curl x` report
as `curl`. A wrapper run by path is the wrapper it names: `/usr/local/bin/retry curl x` is wrapped.

`git` counts only for its network subcommands, `fetch`, `clone`, `pull`, and `push`. git's global
options before the subcommand are skipped, so `git -C dir fetch` is reported as `git fetch`, and
`git status` is not reported.

Invocations that only act locally are not reported: `curl --version`, `curl --help`,
`curl --help all`, `wget --version` and `wget --help`, and their short forms `-V` and `-h`
(`curl -h all`). The argument list must be exactly that, so `curl --version https://example.com`
still reports. `git clone` is not reported when its source is a literal local path (`./x`, `../x`,
`/x`) or a `file://` URL, after any of git clone's own options (`git clone --depth 1 ./x`). Only
the source decides: a dynamic destination (`git clone ./x "$dest"`) does not matter, but a dynamic
source (`git clone "$src"`), a remote URL, and a clone option the rule does not know leave the
clone reported. So do `--recurse-submodules`, `--recursive` and `--remote-submodules` (a local
repository's `.gitmodules` can point at a remote URL, which those options fetch) and
`--bundle-uri` (it fetches from its URL, `--bundle-uri=URL` or `--bundle-uri URL`, whatever the
source is). `--no-recurse-submodules` and an attached or separate option value such as `-j4` or
`-j 4` do not change that the source is local. Options are read wherever they appear before a literal `--`, so
`git clone ./x --recurse-submodules` and `git clone ./x d --bundle-uri URL` report too, while
`git clone ./x -- --recurse-submodules` (everything after `--` is an operand) does not. A rule pack binds
the same kind of exemptions in [`createWrapperRule`](../wrapper-rules.md) with
`localInvocations`; the factory itself names no command.

A call to a function the file defines is not reported, even when the function is defined after the
call, because it runs the function and not the network client. A real invocation inside the
function (`command curl x`) is reported.

The rule never guesses. A dynamic command word (`"$client" x`), an option your wrapper does not
declare (`retry -n 3 curl x` when `retry` is configured as a plain name), and a dynamic git
subcommand (`git "$op"`) leave the command unknown, and nothing is reported. Command strings run
by another shell (`bash -c 'curl x'`) are not checked.

It does not depend on `languageOptions`.

## Options

- `wrapper` (`string` or `WrapperSpec` object, no default): the wrapper network commands must be
  run through. When it is unset, the rule uses `settings: { sh: { networkWrapper: 'with-retry' } }` (below); with
  neither, the rule reports nothing. A string names a wrapper that takes no options
  (or one of the default transparent wrappers, such as `timeout`, whose options are known). An
  object declares the wrapper's options so the command after them is found:
  `{ names: ['retry'], argFlags: ['-n'] }` makes `retry -n 3 curl x` wrapped. Its fields are
  `names` (required; any of them counts as the wrapper), `noArgFlags`, `argFlags`,
  `stopsChainFlags`, `unresolvableFlags`, `positionalOperandsBeforeCommand`, and
  `assignmentOperands`, as in `sh-analysis`'s `WrapperSpec`.
- `commands` (`string[]`, default `["curl", "wget", "nc", "ssh", "scp", "rsync", "git"]`): the
  network commands. Setting it replaces the default list. `git` keeps its subcommand restriction
  wherever it is listed. An empty list removes all built-in commands.
- `additionalCommands` (`string[]`, default `[]`): more commands to check, added to `commands` (or
  to its default). An empty addition changes nothing; overlapping names report only once.

```js
// eslint.config.js
{
  rules: {
    'sh/require-network-wrapper': ['error', { wrapper: 'retry', additionalCommands: ['aws'] }],
  },
}
```

### Declaring the wrapper once

Set the network policy in shared settings so every wrapper-following rule sees the
same command chain, including the declaration rules, `sh/no-eval`, and
`sh/no-dynamic-invocation`:

```js
// eslint.config.js
{
  settings: { sh: { declarationConvention: commentPragma, networkWrapper: 'with-retry' } },
  rules: { 'sh/require-network-wrapper': 'error' },
}
```

`networkWrapper` accepts a name or a JSON-expressible `WrapperSpec` object, like the
`wrapper` rule option. A custom spec for a default wrapper name takes effect in every
consumer. Absolute and relative utility wrapper paths match by basename:
`/opt/bin/with-retry curl x` and `./bin/with-retry curl x` both run `curl` through
`with-retry`, and an undeclared `curl` is reported by the declaration rule.

A `wrapper` option that disagrees with the shared network policy now throws a clear
configuration error. Equivalent values are accepted; there is no silent override.
A wrapper set only as a rule option remains local to this network policy because other
rules cannot read its options. Prefer the shared setting. Malformed settings also stop linting.

Other project wrappers belong in
`settings: { sh: { transparentWrappers: ['with-lock'] } }`. This factory-based rule
reads those facts too, so `with-lock curl x` cannot hide an unwrapped network call.
[Shared transparent wrappers](../transparent-wrappers.md) documents the common resolver,
conflicting specs, path matching, and migration from the removed per-rule options.

## Examples

### Incorrect

With `{ wrapper: 'retry' }`:

<!-- example: {"options": {"wrapper": "retry"}, "findings": 6} -->

```sh
curl -fsSL https://example.com/install.sh   # curl is not wrapped
retry echo start; curl x                    # retry wraps echo, not curl
sudo curl x                                 # sudo is not the configured wrapper
git -C repo fetch                           # reported as `git fetch`
/usr/bin/curl x                             # a path to curl is still curl
body="$(wget -qO- https://example.com)"     # commands inside $(…) are checked
```

An in-file function does not hide the real call inside it:

<!-- example: {"options": {"wrapper": "retry"}, "findings": 1} -->

```sh
curl() { command curl "$@"; }               # `command curl` runs the external curl
```

### Correct

With `{ wrapper: 'retry' }`:

<!-- example: {"options": {"wrapper": "retry"}} -->

```sh
retry curl -fsSL https://example.com/install.sh
retry sudo rsync -a src/ host:dst/   # retry encloses sudo, which runs rsync
/usr/local/bin/retry curl x          # a path to the wrapper is the wrapper
git status                           # not a network subcommand
body="$(retry wget -qO- https://example.com)"
echo curl                            # an argument, not a command
curl --version                       # prints a version, touches no network
git clone ./vendor/lib copy          # a local source
wget() { :; }; wget x                # a function the file defines, not the client
```

## When not to use it

Leave the rule off if your project has no single wrapper for network calls, or if network
resilience is handled outside your scripts (for example by a proxy or by the CI runner). For a
policy about commands other than network clients, define your own rule with
[`createWrapperRule`](../wrapper-rules.md) rather than overloading `additionalCommands`.

## Relationship to shellcheck

eslint-sh is a convention and contract linter: a policy layer, where shellcheck is the gotcha
layer. Run shellcheck beside it.

shellcheck has no equivalent. It checks how commands are written, not which wrapper a project
requires around them, and has no way to configure a project-specific wrapper. This rule exists
because that requirement is a project contract, not a shell gotcha.
