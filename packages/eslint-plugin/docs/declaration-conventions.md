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

interface DeclaredCommand {
  /** The declared command name, exactly as it would be invoked. */
  readonly name: string;
  /** [start, end) offsets into sourceCode.text, covering just this declaration. */
  readonly range: readonly [number, number];
}

interface DeclarationConvention {
  /** Every command the script declares, in source order. */
  declaredCommands(sourceCode: ShellSourceCode): DeclaredCommand[];
  /** Optional: the fix that deletes one stale declaration, or null. */
  removeDeclaration?(
    sourceCode: ShellSourceCode,
    declared: DeclaredCommand,
    fixer: RuleTextEditor,
  ): RuleTextEdit | RuleTextEdit[] | null;
}
```

- `declaredCommands` is required. A name declared twice appears twice, each with its own range.
- `range` uses the same coordinates as every node's `range`: UTF-16 offsets into
  `sourceCode.text`. A rule reports the declaration there, so cover exactly the text that declares
  this one name. Use `sourceCode.getLocFromIndex(offset)` to turn an offset into a line and column.
- `removeDeclaration` is optional. It receives one entry that `declaredCommands` returned for the
  same `sourceCode`, plus the rule's `fixer`, and returns the edit that deletes that declaration.
  Return `null` when it can't be removed safely. A convention without this hook still gets its
  stale declarations reported; the reports just carry no autofix.

Both types are exported from `@eslint-sh/eslint-plugin`.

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

## Reading the convention in your own rule

`sh/no-undeclared-commands` and `sh/no-unused-declarations` are the built-in rules that read the
bound convention. A rule of your own can read it too, with `resolveDeclarationConvention(context)`
from `@eslint-sh/eslint-plugin`. It is the function the built-in rules use, so your rule gets the
same behavior without re-implementing it:

- It returns the convention from the rule's own `declarationConvention` option, else from
  `settings.sh.declarationConvention`, else `null`. With `null`, return no listeners: there is
  nothing to check.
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
        const declared = convention.declaredCommands(sourceCode);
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
