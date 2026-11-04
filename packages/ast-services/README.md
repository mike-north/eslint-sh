# @eslint-sh/ast-services

Non-lint services over the [`sh-ast`](https://github.com/mike-north/sh-ast) shell parser:

- [`format`](#formattext-options) rewrites a whole shell script into the canonical text of
  mvdan/sh's printer (the `shfmt` style). Whole-file reformatting does not fit ESLint's text-range
  fix model, so it lives here instead of in `@eslint-sh/eslint-plugin`.
- [`harvestCommands`](#harvestcommandstext-options) lists the commands a script runs, for CI
  systems that want the inventory itself rather than lint findings about it. It is the same
  harvest `sh/no-undeclared-commands` and `sh/no-unused-declarations` use.

Neither needs ESLint: the only runtime dependency is `sh-ast`.

> **Not on npm yet.** This package is marked `private` until its first publish is set up, so
> `npm install @eslint-sh/ast-services` does not work today. It is versioned with the other
> packages and can be packed from this repository.

The package is on the 0.x line: its surface may change between minor releases, except where a
section below calls a shape stable.

## Installation

```sh
npm install @eslint-sh/ast-services
```

Requires Node 22.12 or later. It ships ESM and CommonJS builds; the CommonJS build loads the
ESM-only `sh-ast` with `require`, which Node supports from 22.12.

```js
import { format, harvestCommands } from '@eslint-sh/ast-services';
// or: const { format, harvestCommands } = require('@eslint-sh/ast-services');
```

## `format(text, options?)`

```js
import { format } from '@eslint-sh/ast-services';

format('if true;then\n    echo   hi # greet\nfi');
// 'if true; then\n\techo hi # greet\nfi\n'
```

`format` parses `text` and prints the syntax tree, so the result depends only on the tree:

- Indentation, spacing and runs of blank lines are normalized (a single blank line is kept).
- Comments and here-document bodies are kept verbatim; `\r\n` line endings come out as `\n`.
- The result ends in a newline. An empty input formats to `"\n"`.
- Formatting is idempotent, `format(format(x)) === format(x)`, for every option except the two listed under [Known exceptions](#known-exceptions).

### Options

`FormatOptions` is `sh-ast`'s `PrintOptions` plus two of its `ParseOptions`, so the option names
and meanings are those of the pinned mvdan/sh and do not drift from it.

| Option             | Type               | Default    | Effect                                                                                                                              |
| ------------------ | ------------------ | ---------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `Indent`           | `number \| bigint` | `0` (tabs) | Spaces per indentation level; `0` indents with tabs.                                                                                |
| `BinaryNextLine`   | `boolean`          | `false`    | Put a multiline binary operator such as `\|` on the next line, after a `\`.                                                         |
| `SwitchCaseIndent` | `boolean`          | `false`    | Indent `case` alternatives; their bodies go two levels below the `case`.                                                            |
| `SpaceRedirects`   | `boolean`          | `false`    | Space after redirection operators (`> out`), except `>&`, `<&`, `>(` and `<(`.                                                      |
| `FunctionNextLine` | `boolean`          | `false`    | Put a function's opening brace on the next line.                                                                                    |
| `Minify`           | `boolean`          | `false`    | Drop comments, indentation and optional whitespace. Not allowed with `SingleLine`.                                                  |
| `SingleLine`       | `boolean`          | `false`    | Print on one line where possible (newlines after comments and around here-documents remain).                                        |
| `KeepPadding`      | `boolean`          | `false`    | Best-effort column preservation. Deprecated upstream, which plans to remove it.                                                     |
| `Variant`          | `number \| bigint` | Bash       | Dialect to parse: `LangBash`, `LangPOSIX`, `LangMirBSDKorn`, `LangBats` or `LangZsh`, exported by `sh-ast`. `LangAuto` is rejected. |
| `Filename`         | `string`           | none       | Name used in syntax-error messages and on `FormatSyntaxError.filename`.                                                             |

```js
import { LangPOSIX } from 'sh-ast';
import { format } from '@eslint-sh/ast-services';

format(script, { Indent: 2, SwitchCaseIndent: true, Variant: LangPOSIX, Filename: 'deploy.sh' });
```

Not exposed, on purpose: `RecoverErrors` would let malformed input through as a repaired tree,
and `StopAt` would silently drop the rest of the file. Both would break the rule that `format`
never loses or invents code. `KeepComments` is always on (a `Minify` print omits comments by
definition).

### Known exceptions

Both come from the upstream printer. `format` reports its output as is and does not work around them.

- **`KeepPadding: true` is not idempotent.** The printer keeps padding "best-effort", so a second pass can change spacing the first kept. For example `echo x   # d` inside a function body prints as `echo x  # d`, and formatting that prints `echo x # d`; `echo  b` in a `case` body shrinks the same way. Upstream deprecates the option and plans to remove it.
- **`SingleLine: true` can print invalid shell.** A statement after a `case` is joined without a `;`, so `case $x in a) :;; esac` followed by `if a; then b; fi` prints `case $x in a) : ;; esac if a; then b; fi`, which does not parse. `format` does not re-parse its output, so it returns that text. Check `SingleLine` output on your scripts before relying on it.

Idempotence was checked for every other printer option alone and in combinations (`Indent` 2, 4 and 8, `BinaryNextLine`, `SwitchCaseIndent`, `SpaceRedirects`, `FunctionNextLine`, `Minify`) on sources with here-documents, comments, multibyte text and CRLF.

### Errors

A syntax error, including a construct the selected `Variant` does not allow, throws
`FormatSyntaxError`. `format` never returns partial output.

```js
import { format, FormatSyntaxError } from '@eslint-sh/ast-services';

try {
  format('echo ok\necho "never closed\n', { Filename: 'a.sh' });
} catch (error) {
  if (error instanceof FormatSyntaxError) {
    error.message; // 'a.sh:2:6: reached EOF without closing quote `"`'
    error.line; // 2
    error.column; // 6
    error.offset; // 13
  }
}
```

| Property     | Meaning                                                                              |
| ------------ | ------------------------------------------------------------------------------------ |
| `code`       | `'ESLINT_SH_FORMAT_SYNTAX'`, stable across releases.                                 |
| `offset`     | Zero-based UTF-16 index into the string you passed (`text[offset]` is the position). |
| `line`       | One-based line; a `\r\n` pair is one line break.                                     |
| `column`     | One-based UTF-16 column, as ESLint reports it.                                       |
| `byteOffset` | The parser's zero-based UTF-8 offset, for tools that address bytes.                  |
| `filename`   | The `Filename` option, if given.                                                     |
| `cause`      | The underlying `sh-ast` `ParseError` or `LangError`.                                 |

Other `sh-ast` failures are thrown as they are: `PrintError` for incompatible printer options
(`Minify` together with `SingleLine`), and `InputError` for text that is not well-formed Unicode
or an unsupported `Variant`.

## `harvestCommands(text, options?)`

```js
import { harvestCommands } from '@eslint-sh/ast-services';

harvestCommands('sudo -u deploy curl -s "$url" | jq .\n"$tool" x\n');
// [
//   { dynamic: false, name: 'sudo', argv0Chain: ['sudo'], node, site },
//   { dynamic: false, name: 'curl', viaWrapper: 'sudo', argv0Chain: ['sudo', 'curl'], node, site },
//   { dynamic: false, name: 'jq', argv0Chain: ['jq'], node, site },
//   { dynamic: true, name: null, reason: 'expansion', argv0Chain: [], node, site },
// ]
```

`harvestCommands` parses `text` and returns one `CommandUsage` for every use of a command, in
tree order. That is source order, except that an invocation comes before the commands nested in
its own words (`$(pick) x` gives the outer word, then `pick`). A command used three times appears
three times; for a set of names, use `new Set(usages.filter((u) => !u.dynamic).map((u) => u.name))`.

What counts as a usage:

- **Every word of an invocation's wrapper chain.** `sudo -u x env A=1 curl a` uses `sudo`, `env`
  and `curl`. Wrapper operands (`-u x`, `A=1`) are never commands. Wrappers come from
  `sh-ast/analyze`'s `DEFAULT_TRANSPARENT_WRAPPERS`, plus bats' `run` under `LangBats`.
- **Commands anywhere in the syntax**: function bodies, `$(…)` and backquotes in arguments,
  assignment values, redirect targets, loop lists, case subjects and test operands.
- **Not builtins of the dialect.** `cd`, `echo`, `printf` and `local` are not usages in a bash
  file. In a `LangPOSIX` file, bash-only builtins such as `mapfile` and `local` are usages, and so
  is `time`, which bash parses as a keyword. Under `LangBats`, bats-core's helpers (`run`, `load`,
  `skip`, …) are builtins too. mksh and zsh use the POSIX list for now, so their own builtins
  (`print`, `whence`, `setopt`) are reported as usages. A builtin that wraps a command (`command`,
  `exec`) is not a usage itself, but what it runs is.
- **Not functions the file defines**, anywhere in the file and regardless of where the call is.
  zsh's `function a b { … }` defines both names.
- **Dynamic words are nameless usages.** A command word that cannot be known before run time
  (`"$cmd" x`, `${tool} x`, `./*.sh`, `$(pick) x`) is a usage with `dynamic: true` and
  `name: null`; it never yields a name. A static wrapper in front of one is still a static usage:
  `sudo "$prog"` gives `sudo`, then a dynamic usage. A wrapper flag that resolution does not know
  (`sudo -D /tmp rm x`) or that embeds a command (`env -S 'rm x'`) is also dynamic, and the words
  after it are not guessed at.
- **Not commands inside strings that another program runs.** `bash -c 'curl x'` uses `bash` only.

### Output schema

The fields below are stable: a release that removes or changes the meaning of one is a major
release. New fields and new `reason` values may be added in a minor release, so a `switch` over
`reason` needs a `default` case.

| Field        | Type                           | Meaning                                                                                                                                                                                                                                                                |
| ------------ | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dynamic`    | `boolean`                      | `false` when the command's name is known statically, `true` when it cannot be known before run time. It discriminates the two shapes, `StaticCommandUsage` and `DynamicCommandUsage`.                                                                                  |
| `name`       | `string \| null`               | The command name exactly as the shell would look it up (`jq`, `./build.sh`, `/usr/bin/env`). Always `null` when `dynamic` is `true`.                                                                                                                                   |
| `reason`     | `string` (dynamic only)        | Why the command is unknowable, as `sh-ast/analyze` reports it: `expansion`, `tilde`, `glob`, `brace`, `locale` or `unsupported` for the word itself; `unknown-flag`, `embedded-command` or `ambiguous-assignment` for a wrapper flag or operand resolution stopped at. |
| `viaWrapper` | `string`, optional             | The wrapper word directly in front of this usage: `sudo` for `curl` in `sudo curl x`, `command` in `command jq .`. The key is absent when the usage is its invocation's first word.                                                                                    |
| `argv0Chain` | `string[]`                     | The static words of the invocation's wrapper chain, outermost first, up to and including this usage (`['sudo', 'env', 'curl']`). A dynamic usage has no name, so its chain ends with the wrapper in front of it, or is empty. Builtin wrappers are included.           |
| `node`       | `sh-ast` `Word`                | The parser's record for the word at this usage: the command word, the wrapped word, or the flag that stopped resolution (the invocation's `CallExpr` if that word cannot be located). Use `sh-ast`'s `nodePos` / `nodeEnd` for its UTF-8 byte position.                |
| `site`       | `sh-ast/analyze` `CommandSite` | The invocation this usage belongs to: its `CallExpr`, its resolved `argv`, and the `context` path that reaches it (`[{ kind: 'function', name: 'f' }, { kind: 'cmdSubst' }]`).                                                                                         |

`node` and `site` are `sh-ast`'s own objects, so their shapes follow the `sh-ast` version this
package depends on rather than this package's schema.

### Options

| Option                | Type               | Default                           | Effect                                                                                                                                    |
| --------------------- | ------------------ | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `Variant`             | `number \| bigint` | `LangBash`                        | Dialect to parse with, and whose builtins and default wrappers apply: `LangBash`, `LangPOSIX`, `LangMirBSDKorn`, `LangBats` or `LangZsh`. |
| `transparentWrappers` | `WrapperSpec[]`    | `defaultHarvestWrappers(Variant)` | The wrapper table, in `sh-ast/analyze`'s `WrapperSpec` shape. It **replaces** the default.                                                |
| `Filename`            | `string`           | none                              | Name used in syntax-error messages.                                                                                                       |

To extend the default wrapper table rather than replace it, spread `defaultHarvestWrappers`:

```js
import { LangBats } from 'sh-ast';
import { defaultHarvestWrappers, harvestCommands } from '@eslint-sh/ast-services';

harvestCommands(script, {
  Variant: LangBats,
  transparentWrappers: [...defaultHarvestWrappers(LangBats), { names: ['with-retry'] }],
});
```

A name-only entry such as `{ names: ['with-retry'] }` recognizes no flags, so
`with-retry -n 3 curl` stops at `-n` (a dynamic `unknown-flag` usage) rather than guessing past it.

### Already-parsed files

`harvestFileCommands(file, options?)` harvests a `File` you already have from `sh-ast`'s
`parseSync`, with the same results and the same `Variant` and `transparentWrappers` options, and
returns the parser's own `Word` records from that tree.

### Errors

Text that does not parse in the selected `Variant` throws `sh-ast`'s `ParseError` or `LangError`
as it is; the harvest never runs on a partial or repaired file. `sh-ast` throws `InputError` for an
unsupported `Variant` such as `LangAuto` (`harvestFileCommands` throws `RangeError`),
`ShAnalyzeMaxDepthError` for nesting deeper than analysis supports, and
`ShAnalyzeInvalidWrapperSpecError` for a malformed `transparentWrappers` entry.

## Differences from prettier-plugin-sh

[`prettier-plugin-sh`](https://github.com/un-ts/prettier) formats shell through the same
mvdan/sh printer, behind Prettier. This package calls the printer directly, so there is no
Prettier dependency and the printer options version-lock to the `sh-ast` this package pins.
Compared with its [documented options](https://www.npmjs.com/package/prettier-plugin-sh) (v0.20):

| prettier-plugin-sh                                                                                                                                                  | `@eslint-sh/ast-services`                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runs inside Prettier; formats by file type                                                                                                                          | A function on strings: `format(text, options)`. No file discovery, no config files, no CLI.                                                                          |
| Also formats Dockerfile, `.properties`, `.gitignore`, dotenv, hosts, jvmoptions                                                                                     | Shell only.                                                                                                                                                          |
| Option names are camelCase (`indent`, `binaryNextLine`, `switchCaseIndent`, `spaceRedirects`, `keepPadding`, `minify`, `singleLine`, `functionNextLine`, `variant`) | The printer's own spellings: `Indent`, `BinaryNextLine`, `SwitchCaseIndent`, `SpaceRedirects`, `KeepPadding`, `Minify`, `SingleLine`, `FunctionNextLine`, `Variant`. |
| `binaryNextLine` documented as default `true`                                                                                                                       | `BinaryNextLine` defaults to `false`: every printer option is off unless you set it.                                                                                 |
| `keepComments` documented as default `true`                                                                                                                         | Comments are always kept (except under `Minify`); there is no option.                                                                                                |
| `simplify` option (removes redundant syntax)                                                                                                                        | Not available: `sh-ast` exposes the printer, not mvdan/sh's `Simplify`.                                                                                              |
| `stopAt` and `recoverErrors` parser options                                                                                                                         | Not exposed, because they can drop or repair code. See above.                                                                                                        |
| Indentation also follows Prettier's `useTabs` / `tabWidth`                                                                                                          | Only `Indent`.                                                                                                                                                       |
| Syntax errors surface as Prettier errors                                                                                                                            | `FormatSyntaxError` with UTF-16 `offset`, `line` and `column`.                                                                                                       |

The defaults above come from the plugin's published README; if you migrate, set the options
explicitly (for example `BinaryNextLine: true`) to get the output you had before.
