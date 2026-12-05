# Reading nodes

A rule's listeners receive **lint-view nodes**: the plugin's own projection of the parsed script,
typed so you can read a node's fields without a cast or a hand-written guard. This page is the
field reference and one worked rule.

## The shape of a node

Every node has:

- `type` — the syntax kind (`'Stmt'`, `'CallExpr'`, `'Word'`, `'Lit'`, …). It is the discriminator.
- `range` — a half-open `[start, end]` span of UTF-16 offsets into the source text.
- `loc` — the same span as ESLint `{ start: { line, column }, end: { line, column } }`, both
  one-based.

A listener keyed by a node type, with or without `:exit`, receives exactly that node type, so its
fields are typed with nothing to check first:

```ts
CallExpr(node) {
  node.args; // readonly Word nodes
  node.assigns; // readonly Assign nodes
}
```

Any other selector (`*`, `CallExpr[args.0.parts.0.value='jq']`, `:command`, `Stmt > CallExpr`)
can match nodes of more than one type, so its listener receives `ShellNode`, the union of every
node type. **Narrow it on `type`** and the node's own fields appear, typed:

```ts
':command'(node) {
  if (node.type !== 'CallExpr') return;
  node.args;
}
```

`ShellNodeOf<'Stmt'>` names one node type (for a helper's parameter), and `ShellNodeType` is the
union of every `type` value. Field access that does not exist is a compile error, so a typo or a
field from another node type is caught by the compiler.

## Walking to a parent

Inside a listener, `context.sourceCode.getParent(node)` returns the immediate lint-view parent,
or `undefined` for the root `File`. For example, the parent of a command argument `Word` is
its `CallExpr`. Narrow the parent on `type` before accessing fields specific to that node kind.
Call `getParent` again to walk outward one level at a time.

## Where the fields come from

The nodes mirror [mvdan/sh](https://github.com/mvdan/sh)'s syntax tree, as `sh-ast` exposes it.
An upstream field `Cmd` on `Stmt` is `stmt.cmd` on the node: **the same name, lowercased**. The
rules that turn an upstream record into a lint-view node are fixed:

| Upstream field                | On the node                                                      |
| ----------------------------- | ---------------------------------------------------------------- |
| `Type`                        | `type`, the discriminator                                        |
| a child (`Stmt.Cmd`)          | the child node, or **absent** (`undefined`) when there is none   |
| a slice (`CallExpr.Args`)     | a read-only array of nodes; **always present**, empty when none  |
| a string (`Lit.Value`)        | a JavaScript `string` (decoded from Go bytes)                    |
| a boolean (`Stmt.Background`) | a `boolean`                                                      |
| an operator (`BinaryCmd.Op`)  | a number with [named constants](#operator-constants) |
| a position (`Stmt.Semicolon`) | none: use `range` and `loc`                                      |

A child that may be absent is an **optional** property, so the compiler makes you check it before
use (`stmt.cmd?.type`). A slice is never absent and never holds a missing entry, so
`call.args.length` and `for (const word of call.args)` need no check.

To find a field, hover the narrowed node in your editor, or read the `sh-ast` record of the same
name: its field list is the node's field list, minus positions, lowercased.

## Operator constants

Import named constants from `sh-ast`. The lint view preserves their numeric values in
`BinaryCmd.op` (`BinCmdOperator`) and `Redirect.op` (`RedirOperator`). To locate an
operator in the source, see the [tutorial's operator rule](./custom-rule-tutorial.md#6-report-on-an-operator).
It reads the operator text at `OpPos` and reports on the `&&` token.

| Node | Shell tokens | Constants from `sh-ast` (in token order) |
| --- | --- | --- |
| `BinaryCmd` | `&&`, `\|\|`, `\|`, `\|&` | `AndStmt`, `OrStmt`, `Pipe`, `PipeAll` |
| `Redirect` | `>`, `>>`, `<`, `<>` | `RdrOut`, `AppOut`, `RdrIn`, `RdrInOut` |
| `Redirect` | `<&`, `>&` | `DplIn`, `DplOut` |
| `Redirect` | `>\|`, `>>\|` | `RdrClob`, `AppClob` |
| `Redirect` | `<<`, `<<-`, `<<<` | `Hdoc`, `DashHdoc`, `WordHdoc` |
| `Redirect` | `&>`, `&>\|`, `&>>`, `&>>\|` | `RdrAll`, `RdrAllClob`, `AppAll`, `AppAllClob` |

The available tokens depend on the shell dialect. For example, `>>|` is a Zsh redirect.

## What the view adapts

The types describe the view as it is, not the raw parse:

- `range` and `loc` are in UTF-16 units of the file's text, not the parser's byte offsets.
- A CRLF file reads like its LF twin. The parser treats only `\n` as a line break, so it keeps the
  `\r` before it as part of whatever ends the line. The view ends such a node **before** the `\r`,
  and a text field of that node (`Lit.value`) loses that one trailing `\r`. A quoted string or
  here-document that continues past the line break is left alone.
- Some nodes have no source extent of their own (`Expansion`, `Replace`, `Slice` are parts of a
  parameter expansion). Their range covers their children.

For anything the view leaves out (token positions, the exact bytes of a non-UTF-8 string), reach
the parser's own record with `context.sourceCode.getSyntax(node)`; see the [custom-rule
tutorial](./custom-rule-tutorial.md).

## `range` goes straight into `fixer`

`range` has the type ESLint's fixer methods take, so `node.range` is accepted by
`insertTextBeforeRange`, `insertTextAfterRange`, `removeRange` and `replaceTextRange` as is.
Treat it as read-only.

## Example: quote the variables `rm` receives

`docs/examples/no-unquoted-rm-variable-rule.ts`:

```ts
/**
 * The TypeScript example rule from "Reading nodes" (`../reading-nodes.md`).
 * This package's test suite asserts the page's code fence matches this
 * file byte-for-byte, type-checks it against the package's published
 * declarations, and runs it, with its fix, through a real `eslint` `Linter`.
 *
 * It reports an `rm` argument that is a lone, unquoted variable (`rm -rf $dir`)
 * and quotes it. Every field it reads is typed by `ShellNode`: narrowing on
 * `type` is the only thing between a listener's node and its fields.
 *
 * @see ../reading-nodes.md — the page this rule backs
 */
import { defineShellRule } from '@eslint-sh/eslint-plugin';

const noUnquotedRmVariable = defineShellRule({
  meta: {
    type: 'problem',
    fixable: 'code',
    docs: { description: 'require the variable operands of `rm` to be quoted' },
    schema: [],
    messages: {
      unquoted: 'Quote `${{name}}`: unquoted, it is split and globbed before `rm` runs.',
    },
  },
  create(context) {
    return {
      CallExpr(node) {
        // A listener keyed by a node type receives that node type: `args`, `assigns`, … are typed.
        if (context.sourceCode.getCommandName(node) !== 'rm') return;

        // `args` is always an array of `Word`s (the command word first), never null.
        for (const word of node.args.slice(1)) {
          // A `Word` is a list of parts; a lone `$name` is a single `ParamExp` part.
          const [part] = word.parts;
          if (word.parts.length !== 1 || part.type !== 'ParamExp') continue;

          context.report({
            node: word,
            messageId: 'unquoted',
            // `param` is optional: a `ParamExp` with no name (rare) has no `param` child.
            data: { name: part.param?.value ?? '' },
            // `word.range` is the tuple ESLint's fixer methods take, so it needs no cast.
            fix: (fixer) => [
              fixer.insertTextBeforeRange(word.range, '"'),
              fixer.insertTextAfterRange(word.range, '"'),
            ],
          });
        }
      },
    };
  },
});

export default noUnquotedRmVariable;
```

Enable it like any rule in step 3 of the [tutorial](./custom-rule-tutorial.md#3-wire-it-into-a-flat-config).
For `rm -rf $dir "$kept" ${base}/x` it reports only `$dir`: `"$kept"` is a `DblQuoted` part, and
`${base}/x` has two parts. Its fix produces `rm -rf "$dir" "$kept" ${base}/x`.

What the rule reads, in order: the `CallExpr` key gives the listener a `CallExpr` node, so
`node.args` is its `Word`s; `word.parts` is a `Word`'s pieces, which `part.type` narrows again
(`'ParamExp'`); `part.param` is optional, so it is read with `?.`.

## Staying current with mvdan/sh

The node types are computed from `sh-ast`'s generated typings; nothing in this package restates a
field list. When the pinned `sh-ast` moves to a new mvdan/sh, the types follow it, and a rule that
reads a field the new version removed stops compiling instead of reading `undefined` at run time.
