# Declaration conventions

A script that calls `jq` and `curl` depends on both being installed. Many projects want each
script to _declare_ the external commands it uses, so that a reviewer, an installer, or a lint
rule can compare what a script says it needs with what it actually runs.

How a script declares its dependencies is a project decision: a header comment, a variable, a
sourced manifest. This plugin does not pick one for you. It defines an extension point, the
`DeclarationConvention` interface, and ships one reference implementation, `commentPragma`. Rules
that check declarations ask the bound convention which commands a script declares and, when they
offer an autofix, ask the same convention to edit the declaration, because only the convention
knows its own syntax.

**With no convention bound, rules that consume one report nothing.** Binding a convention is how
you opt in.

## The interface

```ts
import type { RuleTextEdit, RuleTextEditor } from '@eslint/core';
import type { ShellSourceCode } from '@eslint-sh/eslint-plugin';

/** The file being linted, as ESLint's rule context names it. */
interface LintedFile {
  readonly filename: string; // virtual for a processor's code block (README.md/0_0.sh)
  readonly physicalFilename: string; // the file on disk
  readonly cwd: string;
}

/** Written in the script. `kind` may be left out. */
interface ScriptDeclaredCommand {
  readonly kind?: 'script';
  readonly name: string;
  /** [start, end) offsets into sourceCode.text, covering just this declaration. */
  readonly range: readonly [number, number];
}

/** Written in another file, such as a sidecar next to the script. */
interface FileDeclaredCommand {
  readonly kind: 'file';
  readonly name: string;
  readonly path: string; // as the report should show it
  readonly line?: number; // 1-based, when known
}

/** Stated by configuration, such as a list in eslint.config.js. */
interface ConfigurationDeclaredCommand {
  readonly kind: 'configuration';
  readonly name: string;
  readonly description: string; // "the web image list in eslint.config.js"
}

type DeclaredCommand = ScriptDeclaredCommand | FileDeclaredCommand | ConfigurationDeclaredCommand;

interface DeclarationConvention {
  /** Every command the linted file declares, in source order. */
  declaredCommands(sourceCode: ShellSourceCode, file: LintedFile): DeclaredCommand[];
  /** Optional: the fix that deletes one stale in-script declaration, or null. */
  removeDeclaration?(
    sourceCode: ShellSourceCode,
    declared: ScriptDeclaredCommand,
    fixer: RuleTextEditor,
  ): RuleTextEdit | RuleTextEdit[] | null;
}
```

- `declaredCommands` is required. A name declared twice appears twice, each with its own source.
  Its second argument says which file is being linted; a convention that only reads the script's
  text can leave it out.
- **Where a declaration lives** is one of three kinds, told apart by `kind`:
  - **In the script** (`kind: 'script'`, or no `kind` at all): `range` uses the same coordinates
    as every node's `range`, UTF-16 offsets into `sourceCode.text`. A rule reports the
    declaration there, so cover exactly the text that declares this one name. Use
    `sourceCode.getLocFromIndex(offset)` to turn an offset into a line and column.
  - **In another file** (`kind: 'file'`): `path` is the file, written the way a reader should see
    it, usually relative to `file.cwd`. Add `line` when you know it. Rules show the path; they
    never read it.
  - **From configuration** (`kind: 'configuration'`): `description` names the configuration for a
    reader, such as `` the `web` image list in eslint.config.js ``.
- `removeDeclaration` is optional. It receives one in-script entry that `declaredCommands` returned
  for the same `sourceCode`, plus the rule's `fixer`, and returns the edit that deletes that
  declaration. Return `null` when it can't be removed safely. A convention without this hook still
  gets its stale declarations reported; the reports just carry no autofix. It is never called for
  a declaration in another file or in configuration: a fix can only edit the script being linted.
- A declaration that isn't one of these kinds, or lacks its kind's fields, stops linting with an
  error that starts `Invalid settings.sh.declarationConvention:` and shows the declaration.

These types and `LintedFile` are exported from `@eslint-sh/eslint-plugin`.

## The reference convention: `commentPragma`

`commentPragma` reads `# uses:` comments from a script's header:

```sh
#!/usr/bin/env bash
# Publishes the build manifest.
# uses: jq curl
# uses: git
set -euo pipefail
```

This script declares `jq`, `curl`, and `git`.

- **Header only.** The header is the run of blank and comment-only lines at the top of the file,
  shebang included. It ends at the first line with anything else on it. A `# uses:` comment after
  the first command, or inside a heredoc body, is not a declaration.
- **Pragma lines.** A header comment whose text starts with `uses:` (lowercase) is a pragma.
  Whitespace is allowed before the `#` and between `#` and `uses:`.
- **Names.** The rest of the line is a whitespace-separated list of names. Several pragma lines
  accumulate. Each declaration's `range` covers exactly that name.
- **Trailing remarks.** The list ends at the first word that starts with `#`. Everything from
  there to the end of the line is a remark, not a name: `# uses: jq curl # for the release API`
  declares only `jq` and `curl`. A `#` later in a word does not end the list (`c#sharp` is a
  name).
- **Edit hook.** `removeDeclaration` deletes one name and the whitespace that separated it:
  removing `curl` from `# uses: jq curl` leaves `# uses: jq`, and from
  `# uses: jq curl # for the release API` leaves `# uses: jq # for the release API`. When the name
  was the line's last, the whole line goes, remark included, with its `\n` or `\r\n` line
  ending.

Bind it in your flat config:

```js
import sh, { commentPragma } from '@eslint-sh/eslint-plugin';

export default [
  {
    files: ['**/*.sh', '**/*.bash'],
    plugins: { sh },
    language: 'sh/sh',
    settings: { sh: { declarationConvention: commentPragma } },
  },
];
```

## Binding a convention

Bind a convention with the shared setting `settings.sh.declarationConvention`. Every rule that
consumes a convention reads it from there.

- **Use `settings`, not a rule's options.** ESLint copies each rule's options with
  `structuredClone`, which can't copy functions, so ESLint rejects a convention passed as a rule
  option with a "could not be cloned" configuration error.
- **Define the convention as a plain object** whose methods are its own properties, as both
  `commentPragma` and the example below do.
- **Bind it in one config entry.** When two config entries that match the same file both set
  `settings.sh.declarationConvention`, ESLint merges the two objects property by property. That
  drops methods inherited from a class prototype and can mix methods from two different
  conventions.
- **A value that isn't a convention is a configuration error.** If the setting holds anything
  without a `declaredCommands` method, linting stops with an error that names the setting and
  says what it got instead, starting `Invalid settings.sh.declarationConvention: expected a
  declaration convention`. A `removeDeclaration` that is present but not a function is rejected
  the same way.

## Writing your own convention

Suppose your project declares each dependency on its own `# @dep <name>` line. This complete
convention reads those lines and can delete one. It is the shipped file
[`examples/dep-line-convention.mjs`](./examples/dep-line-convention.mjs), and
`test/declaration-conventions-doc.test.ts` runs it in CI through a real ESLint `Linter`, so this
page can't drift from working code.

```mjs
/**
 * A custom declaration convention: each dependency is declared on its own
 * `# @dep <name>` line. From `../declaration-conventions.md`, and run in CI.
 */
const depLines = {
  declaredCommands(sourceCode) {
    const declared = [];
    for (const match of sourceCode.text.matchAll(/^# @dep (\S+)[ \t]*$/gmu)) {
      const start = match.index + '# @dep '.length;
      declared.push({ name: match[1], range: [start, start + match[1].length] });
    }
    return declared;
  },
  removeDeclaration(sourceCode, declared, fixer) {
    const { text } = sourceCode;
    const lineStart = text.lastIndexOf('\n', declared.range[0]) + 1;
    const newline = text.indexOf('\n', declared.range[1]);
    return fixer.removeRange([lineStart, newline === -1 ? text.length : newline + 1]);
  },
};

export default depLines;
```

- `declaredCommands` computes each range from the match's offset into `sourceCode.text`, so the
  range covers only the name, not the `# @dep ` prefix.
- `removeDeclaration` deletes the declaration's whole line, including its line ending. The
  declaration's own `range` tells it which line.
- This example scans the whole file, so a `# @dep` line inside a heredoc body would count too.
  `commentPragma` avoids that by reading only the header. Scope your own convention the same way
  if your scripts carry such text.

Bind it like any other convention:

```js
import sh from '@eslint-sh/eslint-plugin';
import depLines from './dep-line-convention.mjs';

export default [
  {
    files: ['**/*.sh', '**/*.bash'],
    plugins: { sh },
    language: 'sh/sh',
    settings: { sh: { declarationConvention: depLines } },
  },
];
```

## Declarations outside the script

Some projects keep a script's dependencies next to it rather than in it: `deploy.sh` beside a
`deploy.commands` file, one name per line. A convention can say so. It uses the `file` argument
to find the sidecar of the script being linted, and returns `kind: 'file'` declarations that name
the sidecar and the line. This is the shipped file
[`examples/sidecar-convention.mjs`](./examples/sidecar-convention.mjs), and
`test/sidecar-conventions.test.ts` runs it in CI on real files.

```mjs
/**
 * A declaration convention whose declarations live beside each script:
 * `deploy.sh` declares its commands in `deploy.commands`, one name per line.
 * It reads the sidecar while linting. From `../declaration-conventions.md`,
 * and run in CI.
 */
import { readFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative } from 'node:path';

/** `deploy.sh` → `deploy.commands`, next to the script on disk. */
export function sidecarPathFor(script) {
  return join(dirname(script), `${basename(script, extname(script))}.commands`);
}

/** One file declaration per non-blank, non-`#` line of `text`. */
export function parseSidecar(text, shownPath) {
  return text.split(/\r?\n/u).flatMap((line, index) => {
    const name = line.trim();
    if (name === '' || name.startsWith('#')) return [];
    return [{ kind: 'file', name, path: shownPath, line: index + 1 }];
  });
}

/** Reads the linted script's own sidecar each time it is asked. */
const sidecarCommands = {
  declaredCommands(sourceCode, file) {
    const path = sidecarPathFor(file.physicalFilename);
    let text;
    try {
      text = readFileSync(path, 'utf8');
    } catch {
      return []; // No sidecar: the script declares nothing.
    }
    return parseSidecar(text, relative(file.cwd, path));
  },
};

export default sidecarCommands;
```

- It resolves the sidecar from `file.physicalFilename`, the file on disk. For a shell block that a
  processor extracts from Markdown, `file.filename` is a virtual name like `README.md/0_0.sh`.
- With `git` on line 3 of `scripts/deploy.commands` and never run, `sh/no-unused-declarations`
  reports: `'git' is declared in scripts/deploy.commands:3 but this script never uses it. Remove
  the declaration from scripts/deploy.commands:3 so the script's stated dependencies match what it
  runs.` ESLint can only report inside the file it lints, so the report sits at line 1, column 1,
  with no end, and has no fix. The message says where to look.
- `sh/no-undeclared-commands` counts every kind of declaration the same way. A script with no
  sidecar declares nothing, so each command it runs is reported as undeclared.

### Sidecars and `eslint --cache`

One convention object serves every file its config entry matches. Keep its answer a function of
`sourceCode`, `file` and the data it holds, never of which file it saw before, and two files will
never see each other's declarations.

**ESLint's cache does not know your convention reads files.** `eslint --cache` reuses a file's
last result while the file and the hash of its config are unchanged. The convention above reads
the sidecar while linting, so after you edit only a sidecar, `eslint --cache` reports the old
result. Run without `--cache`, or delete the cache file (`.eslintcache` by default), after editing
a sidecar.

To make sidecar edits invalidate the cache, read the sidecars when the config loads and keep their
text as plain data on the convention. ESLint's cache hashes the config, `settings` included, as
JSON: a convention's own data properties are part of that hash, and its functions and closures are
not. Editing any sidecar then re-lints every file in that config entry. This is the shipped file
[`examples/sidecar-snapshot-convention.mjs`](./examples/sidecar-snapshot-convention.mjs):

```mjs
/**
 * The sidecar convention, reading every sidecar under `root` once, when the
 * ESLint config loads, and keeping their text as plain data, which ESLint's
 * `--cache` sees. From `../declaration-conventions.md`, and run in CI.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseSidecar, sidecarPathFor } from './sidecar-convention.mjs';

/** A convention over the `*.commands` files under `root`, as they are now. */
export function sidecarSnapshot(root) {
  const sidecars = {};
  for (const entry of readdirSync(root, { recursive: true })) {
    if (entry.endsWith('.commands')) {
      sidecars[entry] = readFileSync(join(root, entry), 'utf8');
    }
  }
  return {
    sidecars, // data, not a closure: part of the config ESLint's cache hashes
    declaredCommands(sourceCode, file) {
      const path = sidecarPathFor(file.physicalFilename);
      const text = sidecars[relative(root, path)];
      return text === undefined ? [] : parseSidecar(text, relative(file.cwd, path));
    },
  };
}
```

Bind it with `declarationConvention: sidecarSnapshot(import.meta.dirname)` in `eslint.config.js`.
The trade-off: the snapshot is taken when the config loads, so a long-running integration, such as
an editor's ESLint server, keeps using it until it reloads the config. Both behaviors, the stale
cache and the snapshot that invalidates it, are tested in `test/sidecar-conventions.test.ts`.

## Reading the convention in your own rule

`sh/no-undeclared-commands` and `sh/no-unused-declarations` are the built-in rules that read the
bound convention. A rule of your own can read it too, with `resolveDeclarationConvention(context)`
from `@eslint-sh/eslint-plugin`. It is the function the built-in rules use, so your rule gets the
same behavior without re-implementing it:

- It returns the convention from the rule's own `declarationConvention` option, else from
  `settings.sh.declarationConvention`, else `null`. With `null`, return no listeners: there is
  nothing to check.
- Call `convention.declaredCommands(sourceCode, context)`. The rule's `context` is the
  `LintedFile` the convention needs, so a sidecar convention works in your rule too.
- Only in-script declarations have a `range`. Check `kind` before reading it: a declaration with
  `kind` `'file'` or `'configuration'` lives somewhere your rule can't point at.
- A bound value that isn't a convention throws the same configuration error the built-in rules
  throw, naming the setting: `Invalid settings.sh.declarationConvention: expected a declaration
  convention`, and so on. Call it from `create()`, so the error surfaces when ESLint lints a file.

This rule reports a declaration that is out of alphabetical order, under whichever convention the
project binds. It is the shipped file
[`examples/sorted-declarations-rule.mjs`](./examples/sorted-declarations-rule.mjs), and
`test/declaration-conventions-doc.test.ts` runs it in CI with both `commentPragma` and the
`# @dep` convention above.

```mjs
/**
 * A rule of your own that reads the bound declaration convention: it reports
 * a declaration that is out of alphabetical order. From
 * `../declaration-conventions.md`, and run in CI.
 */
import { defineShellRule, resolveDeclarationConvention } from '@eslint-sh/eslint-plugin';

const sortedDeclarations = defineShellRule({
  meta: {
    type: 'suggestion',
    schema: [],
    messages: { unsorted: 'Declare `{{name}}` before `{{previous}}`.' },
  },
  create(context) {
    // The bound convention, checked exactly as the built-in rules check it;
    // `null` when none is bound, and then the rule has nothing to check.
    const convention = resolveDeclarationConvention(context);
    if (convention === null) {
      return {};
    }
    return {
      File() {
        const { sourceCode } = context;
        // `context` tells the convention which file it is reading. Only
        // declarations written in the script have a range to report at.
        const declared = convention
          .declaredCommands(sourceCode, context)
          .filter((each) => each.kind === undefined || each.kind === 'script');
        for (let i = 1; i < declared.length; i++) {
          const previous = declared[i - 1].name;
          const { name, range } = declared[i];
          if (name < previous) {
            context.report({
              loc: {
                start: sourceCode.getLocFromIndex(range[0]),
                end: sourceCode.getLocFromIndex(range[1]),
              },
              messageId: 'unsorted',
              data: { name, previous },
            });
          }
        }
      },
    };
  },
});

export default sortedDeclarations;
```

With `commentPragma` bound, `# uses: jq curl` reports `curl`: `` Declare `curl` before `jq`. ``
`defineShellRule` and writing rules in general are covered in the [custom-rule
tutorial](./custom-rule-tutorial.md).
