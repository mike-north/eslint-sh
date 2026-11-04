# Custom-rule tutorial: from a cookbook selector to a firing rule

The [selector cookbook](./selectors.md) is a reference for selector strings; this page bridges
one of those selectors to a complete, runnable ESLint rule: a `{ meta, create(context) }` module,
a `context.report` call with a message and location, and the exact flat-config (`eslint.config.mjs`)
wiring — `plugins`, `rules`, `language` — needed to run it.

Every code block on this page is the literal, shipped file it names — not a paraphrase — and both
files are executed verbatim in CI (`test/custom-rule-tutorial.test.ts` imports
[`examples/no-rm-rf-rule.mjs`](./examples/no-rm-rf-rule.mjs) and
[`examples/eslint.config.mjs`](./examples/eslint.config.mjs) directly and runs them through a real
`eslint` `Linter.verify()`): the rule fires on a fixture script and does not fire on a clean one,
so this tutorial cannot silently drift from working code. All example files ship with this
package (`docs/examples/`), so you can copy them into your own project as-is. All use the `.mjs`
extension deliberately: they are ES modules (`import`/`export`), and a default `npm init -y`
project is CommonJS, so a plain `.js` extension would make Node — and ESLint's own config
loader — try to parse them as CommonJS and fail with `SyntaxError: Cannot use import statement
outside a module`. `.mjs` marks each file as an ES module regardless of the surrounding project's
`"type"` field.

## 1. Pick a selector from the cookbook

The cookbook's `:command` [launch class](./selectors.md#the-six-launch-classes) matches every
`CallExpr` node — every shell command invocation. That's the selector this tutorial's rule listens
on; `create()` then narrows further (is the command `rm`? does it pass recursive and force short
flags, such as `-rf`, `-fr`, or `-r -f`?) the same way a hand-written rule narrows any other
selector-first ESLint rule.

## 2. Write the rule module

`docs/examples/no-rm-rf-rule.mjs`:

```mjs
/**
 * The complete "flag `rm -rf`" custom rule from the custom-rule tutorial
 * (`../custom-rule-tutorial.md`). Plain, directly-runnable JavaScript (no
 * compile step) — this file *is* the tutorial's rule-module code fence,
 * copy-paste-verbatim; `test/custom-rule-tutorial.test.ts` imports this
 * exact file (not a reconstruction) and asserts the markdown fence matches
 * it byte-for-byte, so the two can't silently drift.
 *
 * Built on the `:command` launch class from the selector cookbook
 * (`../selectors.md`) — `:command` matches every `CallExpr`, so `create()`
 * narrows further by inspecting the command word and its flag arguments,
 * exactly the pattern the cookbook's intro describes ("writing a rule as a
 * selector string rather than a `create()` full of manual type checks" —
 * here the selector does the node-type narrowing, `create()` only does the
 * domain-specific check).
 *
 * Flag words are resolved with `@eslint-sh/eslint-plugin`'s view-aware
 * `resolveWord` (backed by `sh-ast/analyze`) rather than a
 * hand-rolled scan: a word is only treated as a short-option cluster
 * when it is *statically* that string (bare or
 * quoted literal concatenations). Recursive (`r`/`R`) and force (`f`)
 * flags accumulate across words before `--`; uppercase `F` is not force.
 * Options are matched anywhere before `--`, GNU-style, even after operands.
 * This teaching example does not model long options or option precedence.
 * A word containing a `ParamExp`/`CmdSubst`/`ArithmExp`/
 * `ProcSubst` resolves to `{ static: false, reason }` (`'expansion'`,
 * `'tilde'`, `'glob'`, …) rather than being silently erased into a static
 * match — see `resolveWord`'s API docs. Importing
 * it from the plugin package (rather than `sh-ast/analyze` directly) means
 * a project that installs only `@eslint-sh/eslint-plugin` has everything
 * this rule needs, with no separate `sh-ast` install or npm-hoisting
 * reliance.
 *
 * @see ../custom-rule-tutorial.md — the tutorial this rule backs
 * @see ../selectors.md — the `:command` launch class
 */
import { resolveWord } from '@eslint-sh/eslint-plugin';

const noRmRf = {
  meta: {
    type: 'problem',
    docs: {
      description: 'disallow recursive-force `rm` invocations',
    },
    schema: [],
    messages: {
      rmRf: 'Avoid `rm -rf`; it silently deletes data with no confirmation. Prefer a scoped, reviewed removal.',
    },
  },
  create(context) {
    return {
      ':command'(node) {
        const args = node.args ?? [];
        const words = args.map((arg) => {
          const resolved = resolveWord(arg, { context: 'command-argument' });
          return resolved.static ? resolved.text : null;
        });

        if (words[0] !== 'rm') {
          return;
        }

        // `rm -- -rf` and `rm build -- -rf` are not `rm -rf` — everything
        // after a `--` end-of-options marker is an operand (a filename),
        // never a flag (POSIX Utility Syntax Guidelines, guideline 10).
        const endOfOptions = words.indexOf('--');
        const flagCandidates = words.slice(1, endOfOptions === -1 ? undefined : endOfOptions);

        // Only static short-option clusters contribute flags; operands,
        // long options, and unresolved words supply no evidence. Recursive
        // and force may occur in the same word or in separate words.
        const shortOptions = flagCandidates.filter(
          (word) => word !== null && /^-[a-zA-Z]+$/.test(word),
        );
        const hasRecursive = shortOptions.some((word) => /[rR]/.test(word));
        const hasForce = shortOptions.some((word) => word.includes('f'));
        const isRecursiveForce = hasRecursive && hasForce;

        if (isRecursiveForce) {
          context.report({ node, loc: node.loc, messageId: 'rmRf' });
        }
      },
    };
  },
};

export default noRmRf;
```

A rule enabled on a file of another language runs without error and simply never matches, so
nothing tells you it was misconfigured. To have ESLint refuse that configuration, add
`languages: ['sh/sh']` to the rule's `meta`, as the rules in this plugin do. The examples on this
page leave it out to stay short; a rule you publish in a pack should set it.

A few things worth calling out:

- The listener key, `':command'`, is a selector string — one of the [six launch
  classes](./selectors.md#the-six-launch-classes) — not a bare node-type name. ESLint's
  `esquery`-based rule-listener matching (via `ShellLanguage.matchesSelectorClass`) treats it
  exactly like any other selector key such as `CallExpr` or `CallExpr[args.0.parts.0.value='jq']`.
- `resolveWord(arg, { context: 'command-argument' })` — exported from `@eslint-sh/eslint-plugin`
  (using the raw Word associated with the lint view) — is the correct way to ask "is this word statically the string X":
  it returns `{ static: true, text }` for a bare or
  quoted literal (`rm`, `'r'm`, `"-rf"` all resolve), and `{ static: false, reason }` the moment any
  part of the word depends on a `ParamExp`/`CmdSubst`/`ArithmExp`/`ProcSubst` — never inventing a
  value for a dynamic word.
- Short flags accumulate across static words before the first `--`: `rm -rf build`,
  `rm -r -f build`, and `rm -R -f build` all report, while `rm -r build`, `rm -f build`,
  and `rm -r -- -f` do not. Recursive accepts `r` or `R`; force is lowercase `f`, so `-rF`
  does not supply both flags. Options are matched anywhere before `--`, GNU-style, even after
  operands (for example, `rm build -rf` reports). This example focuses on short options; it does not
  model long options or option precedence (such as a later `-i` overriding `-f`).
- `context.report({ node, loc: node.loc, messageId: 'rmRf' })` reports with both a message (via
  `meta.messages.rmRf`) and an explicit location (`node.loc`, `ShellSourceCode`'s
  `{ start: { line, column }, end: { line, column } }` shape) — the two pieces every ESLint lint
  message needs.

## 3. Wire it into a flat config

`docs/examples/eslint.config.mjs`:

```mjs
// eslint.config.mjs
//
// The custom-rule tutorial's exact flat-config wiring
// (`../custom-rule-tutorial.md`, step 3). `test/custom-rule-tutorial.test.ts`
// imports this file's default export directly and runs it through a real
// `eslint` `Linter.verify()` — not a reconstruction of this shape — so the
// documented wiring is genuinely tested.
import sh from '@eslint-sh/eslint-plugin'; // or the umbrella: import sh from 'eslint-sh'
import noRmRf from './no-rm-rf-rule.mjs';

export default [
  {
    // Extensionless scripts need `bin/?*`: ESLint never lints a file matched only by `bin/*` or `bin/**`.
    files: ['**/*.sh', '**/*.bash', 'bin/?*'],
    plugins: {
      sh,
      'my-rules': { rules: { 'no-rm-rf': noRmRf } },
    },
    language: 'sh/sh',
    rules: {
      'my-rules/no-rm-rf': 'error',
    },
  },
];
```

- `files` covers `.sh`/`.bash` files and the extensionless scripts directly in `bin/`. Use
  `bin/?*`, not `bin/*` or `bin/**`: ESLint skips a file that only a pattern ending in `*` or
  `/**` matches. The `eslint-sh` README's Troubleshooting section lists other patterns that work.
- `plugins.sh` supplies `languages.sh` (the `ShellLanguage`/`ShellSourceCode` core) — required for
  `language: 'sh/sh'` to resolve.
- `plugins['my-rules']` is a second, minimal plugin object whose only job is to register the rule
  module from step 2 under a name (`no-rm-rf`); any plugin key works, `'my-rules'` is just a
  placeholder for your own project's or plugin's namespace.
- `rules['my-rules/no-rm-rf']` turns the rule on, the same as any other ESLint rule entry.

## 4. What "firing" looks like

Given

```sh
rm -rf "$BUILD_DIR"
```

the rule reports once, at the `CallExpr`'s location, with the message text from
`meta.messages.rmRf`. Given a clean script with no `rm` invocation combining recursive and force
short flags, the rule produces no messages at all — both cases are asserted in
`test/custom-rule-tutorial.test.ts` against a real `eslint` `Linter.verify()` run (not a hand-built approximation of one), using the real
`docs/examples/eslint.config.mjs` shown in step 3.

## 5. Every command in the file

The `:command` listener above sees one `CallExpr` at a time. Some rules need every command in the
file together with how each one is reached: inside which function, inside `$(…)`, in which
pipeline stage. `context.sourceCode.getCommandSites()` returns that list, one entry per command in
source order, from `enumerateCommands` (in `@eslint-sh/eslint-plugin/syntax/analyze`). Each
entry has:

- `node`: the `CallExpr` node, the same object a `CallExpr` listener receives, so you can report
  on it.
- `context`: the frames that lead to the command, outermost first. `date` in
  `f() { echo "$(date)"; }` has `[{ kind: 'function', name: 'f' }, { kind: 'cmdSubst' }]`.
- `argv0` and `argv`: the command's words, resolved like `resolveWord` resolves them.
- `resolveInvokedCommand()`: the command that actually runs after transparent wrappers such as
  `sudo` or `env`. Its `chainIndices` say where each word of that chain sits in the site's `argv`,
  so the command's own arguments are `site.argv.slice(chainIndices.at(-1) + 1)`. `site.argv` is
  the whole command line, wrappers included, so slicing from `0` or `1` would hand you
  `sudo`'s arguments for `sudo chmod 777 x`.

An assignment-only statement such as `FOO=1` runs no command and has no entry.

`docs/examples/no-curl-in-functions-rule.mjs` reports `curl` anywhere inside a shell function:

```mjs
/**
 * The "every command in the file" custom rule from the custom-rule tutorial
 * (`../custom-rule-tutorial.md`, step 5). Plain, directly-runnable
 * JavaScript; `test/custom-rule-tutorial.test.ts` imports this exact file and
 * asserts the tutorial's code fence matches it byte-for-byte.
 *
 * It reports `curl` run anywhere inside a shell function, including through a
 * wrapper (`sudo curl …`) or inside a command substitution in that function.
 * Instead of tracking "am I inside a function?" while visiting nodes, it reads
 * every command once from `context.sourceCode.getCommandSites()`, whose
 * `context` frames (outermost first) already say how each command is reached.
 *
 * @see ../custom-rule-tutorial.md — the tutorial this rule backs
 */
const noCurlInFunctions = {
  meta: {
    type: 'suggestion',
    docs: {
      description: 'disallow `curl` inside shell functions',
    },
    schema: [],
    messages: {
      curlInFunction: 'Function `{{name}}` runs `curl`; fetch data before calling it.',
    },
  },
  create(context) {
    return {
      File() {
        for (const site of context.sourceCode.getCommandSites()) {
          const { effective } = site.resolveInvokedCommand();
          if (!effective.static || effective.text !== 'curl') {
            continue;
          }

          // Frames run outermost first, so the last `function` frame is the
          // function that directly contains this command.
          const fn = site.context.findLast((frame) => frame.kind === 'function');
          if (fn) {
            context.report({
              node: site.node,
              messageId: 'curlInFunction',
              data: { name: fn.name },
            });
          }
        }
      },
    };
  },
};

export default noCurlInFunctions;
```

Register it the same way as the rule in step 3. For

```sh
fetch() {
  sudo curl -fsSL "$1"
}
curl -fsSL https://example.com
```

it reports once, on line 2: the `curl` in `fetch` runs through `sudo`, and the top-level `curl` is
outside any function. `test/custom-rule-tutorial.test.ts` runs this case through a real `eslint`
`Linter`.

## 6. Report on an operator

Lint view nodes carry a `range` and `loc` for the whole node, but not the positions of the tokens
inside it, such as the `&&` of a `BinaryCmd`. Those live on the original sh-ast record:

- `context.sourceCode.getSyntax(node)` returns the sh-ast record a view node was parsed from, with
  upstream field names (`X`, `Y`, `OpPos`, …). Treat it as read-only: every rule and helper linting
  the file shares it.
- `context.sourceCode.getIndexFromSyntaxPos(pos)` and `getLocFromSyntaxPos(pos)` convert one of that
  record's positions into the UTF-16 index and one-based location ESLint uses. sh-ast positions count
  UTF-8 bytes, so use these instead of the raw `Offset` or `Col` whenever text before the position
  might not be ASCII.
- `context.sourceCode.getViewNode(record)` goes the other way, from a record back to the view node
  you can pass to `context.report({ node })`.

`docs/examples/no-and-or-as-if-rule.mjs` reports `A && B || C`, which reads like if-then-else but
also runs `C` when `B` fails, and puts the report on the `&&`:

```mjs
/**
 * The "report on an operator" custom rule from the custom-rule tutorial
 * (`../custom-rule-tutorial.md`, step 6). Plain, directly-runnable
 * JavaScript; `test/custom-rule-tutorial.test.ts` imports this exact file and
 * asserts the tutorial's code fence matches it byte-for-byte.
 *
 * It reports `A && B || C`, which reads like if-then-else but is not: `C`
 * also runs when `A` succeeds and `B` fails. The report sits on the `&&`
 * itself. The lint view has no operator positions, so the rule reads the
 * original sh-ast record with `getSyntax` and converts its byte position
 * `OpPos` to ESLint coordinates with `getIndexFromSyntaxPos` and
 * `getLocFromSyntaxPos`.
 *
 * @see ../custom-rule-tutorial.md — the tutorial this rule backs
 */
const noAndOrAsIf = {
  meta: {
    type: 'problem',
    docs: {
      description: 'disallow `A && B || C` used as if-then-else',
    },
    schema: [],
    messages: {
      andOr: '`A && B || C` is not if-then-else: C also runs when B fails. Use `if A; then B; else C; fi`.',
    },
  },
  create(context) {
    const { sourceCode } = context;

    /** The two-character operator a `BinaryCmd` record's `OpPos` points at. */
    const operatorOf = (binaryCmd) => {
      const start = sourceCode.getIndexFromSyntaxPos(binaryCmd.OpPos);
      return sourceCode.text.slice(start, start + 2);
    };

    return {
      BinaryCmd(node) {
        // `a && b || c` parses as `(a && b) || c`: the `||` command's left
        // statement holds the `&&` command.
        const or = sourceCode.getSyntax(node);
        const and = or.X?.Cmd;
        if (operatorOf(or) !== '||' || and?.Type !== 'BinaryCmd' || operatorOf(and) !== '&&') {
          return;
        }

        const start = sourceCode.getIndexFromSyntaxPos(and.OpPos);
        context.report({
          loc: {
            start: sourceCode.getLocFromSyntaxPos(and.OpPos),
            end: sourceCode.getLocFromIndex(start + 2),
          },
          messageId: 'andOr',
        });
      },
    };
  },
};

export default noAndOrAsIf;
```

Register it the same way as the rule in step 3. For

```sh
[ -f "$f" ] && rm "$f" || echo missing
```

it reports once, on line 1 from column 13 to column 15: exactly the `&&`. A plain `A && B` or
`A || B` is not reported. `test/custom-rule-tutorial.test.ts` runs this case through a real
`eslint` `Linter`.

## 7. Using sh-ast's own operations and types

The records `getSyntax` returns are sh-ast records. A rule that needs sh-ast's own operations or
types for them (to `walk` a record, print an edited copy with `printSync`, run `enumerateCommands`
over a tree, or name a record type such as `BinaryCmd`) imports them from the plugin's subpaths,
never from `sh-ast` directly:

- `@eslint-sh/eslint-plugin/syntax` (or `eslint-sh/syntax`) has the complete public surface of
  `sh-ast`: `parseSync`, `walk`, `printSync`, `PrintOptions`, and the record types such as `Node`,
  `Word`, `CallExpr`, `SyntaxPos` and `GoString`.
- `@eslint-sh/eslint-plugin/syntax/analyze` (or `eslint-sh/syntax/analyze`) has the complete
  public surface of `sh-ast/analyze`: `enumerateCommands`, `resolveArgv0` (its `chainIndices`
  locate a resolved command's arguments in the site's `argv`), `DEFAULT_TRANSPARENT_WRAPPERS`,
  `WrapperSpec`, the named operator constants with `rawOperator`, and a raw `resolveWord` that
  takes a sh-ast `Node` rather than a lint-view `ShellNode`.

Both come from the plugin's own `sh-ast` dependency, the same module instance the language parses
with, so you don't install `sh-ast` and its version always matches the records `getSyntax` returns.
They track the plugin's pinned `sh-ast` minor: an `sh-ast` 0.x minor bump is a minor release of the
plugin.

## 8. Printed fixes

Some fixes are easier to describe as an edit to the syntax than as new text. Turning
`` `date` `` into `$(date)` by hand means re-escaping any nested backticks and backslashes; on the
syntax it is one field, `CmdSubst.Backquotes`. Two `context.sourceCode` methods turn such an edit
into an ESLint fix:

- `getEditableSyntax(node)` returns an independent copy of the sh-ast record `node` was parsed
  from. It is an ordinary `structuredClone` of that record, which sh-ast documents as the supported
  way to get an editable copy. Edit the copy freely: the original record that `getSyntax` returns,
  the lint view, and helpers such as `resolveWord` keep seeing the original source. It throws a
  `TypeError` for a node that has no record of its own, such as one you built yourself.
- `getPrintedReplacement(node, edited, options)` prints `edited` with sh-ast's `printSync` and
  returns `{ range, text }`, ready for `fixer.replaceTextRange(range, text)`. The range is
  `node.range`, or the whole file when `edited` is a `File`. `edited` must be a root `printSync`
  accepts (`File`, `Stmt`, `Word`, `Assign`, a `Command` or a `WordPart`), and output that is not
  valid UTF-8 throws a `TypeError` instead of becoming a fix.

`docs/examples/no-backticks-rule.mjs` reports backtick command substitution and fixes it to `$(…)`:

```mjs
/**
 * The "printed fix" custom rule from the custom-rule tutorial
 * (`../custom-rule-tutorial.md`, step 8). Plain, directly-runnable
 * JavaScript; `test/custom-rule-tutorial.test.ts` imports this exact file and
 * asserts the tutorial's code fence matches it byte-for-byte.
 *
 * It reports backtick command substitution (`` `date` ``) and fixes it to
 * `$(date)`. Instead of rewriting text by hand, which would have to re-escape
 * nested backticks and backslashes, the fix edits a copy of the substitution's
 * sh-ast record from `getEditableSyntax` and lets sh-ast's printer write the
 * new text with `getPrintedReplacement`. The original syntax every other rule
 * reads stays unchanged.
 *
 * @import { PrintOptions } from '@eslint-sh/eslint-plugin/syntax'
 * @see ../custom-rule-tutorial.md — the tutorial this rule backs
 */

/**
 * Prints nested lines with two spaces per level instead of the printer's
 * default tabs.
 * @type {PrintOptions}
 */
const printOptions = { Indent: 2 };

const noBackticks = {
  meta: {
    type: 'suggestion',
    fixable: 'code',
    docs: {
      description: 'prefer `$(…)` over backtick command substitution',
    },
    schema: [],
    messages: {
      backticks: 'Use `$(…)` instead of backticks for command substitution.',
    },
  },
  create(context) {
    const { sourceCode } = context;
    return {
      CmdSubst(node) {
        if (!node.backquotes) {
          return;
        }
        // An independent copy: editing it changes neither the lint view nor
        // the syntax other rules read.
        const copy = sourceCode.getEditableSyntax(node);
        copy.Backquotes = false;
        const { range, text } = sourceCode.getPrintedReplacement(node, copy, printOptions);
        context.report({
          node,
          messageId: 'backticks',
          fix: (fixer) => fixer.replaceTextRange(range, text),
        });
      },
    };
  },
};

export default noBackticks;
```

Register it the same way as the rule in step 3. For

```sh
now=`date +%s`
echo "uid: `id -u` 🎉"
```

it reports both substitutions, and `eslint --fix` rewrites the file to

```sh
now=$(date +%s)
echo "uid: $(id -u) 🎉"
```

leaving every other character of the file as it was. `test/custom-rule-tutorial.test.ts` runs this
case through a real `eslint` `Linter`.

The printer formats the node it prints; it does not copy the original text. Its output starts at
column 0, and nested lines are indented with tabs, or with `Indent` spaces when `options.Indent` is
set, as the example does. A `Word` or `WordPart` root, like the `CmdSubst` above, is usually a
single line, so the fix changes only that node. Replacing a multi-line root nested inside other
code, such as an `if` statement in a function body, keeps the shell meaning but may change the
formatting of its lines:

```sh
f() {
  if true; then
	echo new
fi
}
```

Prefer `Word` and `WordPart` roots for surgical fixes. For a `Stmt` root, the printed text leaves
out the statement's own leading and trailing comments, which lie outside its range, and keeps its
`;` terminator, so `a; b` never becomes `a b`.

`PrintOptions`, `Node` and the record types (`CmdSubst`, `Word`, …) are the types of
`@eslint-sh/eslint-plugin/syntax` (step 7), and so is `printSync`, if you want to print a record
yourself, for example to compare it with the source before reporting:

```ts
import { printSync } from '@eslint-sh/eslint-plugin/syntax';
import type { Node, PrintOptions } from '@eslint-sh/eslint-plugin/syntax';
```
