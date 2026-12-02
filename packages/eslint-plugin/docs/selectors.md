# Selector cookbook

`@eslint-sh/eslint-plugin` registers `ShellLanguage.matchesSelectorClass`, which lets ESLint's
[esquery](https://github.com/estools/esquery)-based rule selectors use six shorthand **launch
classes** against shell ASTs, in addition to matching bare node type names
(`CallExpr`, `IfClause`, ...). Selector-first rule authoring — writing a rule as a selector string
rather than a `create()` full of manual type checks — is a headline feature of this plugin; this
page is a copy-paste cookbook of real selectors, each backed by a passing test in this package's
test suite so the examples can't silently rot as the plugin evolves.

Looking for a complete, runnable `create()` that uses one of these selectors — the full
`{ meta, create(context) }` rule module, `context.report`, and the `eslint.config.mjs`
`plugins`/`rules`/`language` wiring? See the [custom-rule tutorial](./custom-rule-tutorial.md).

For rules about which command a script invokes, start with
[Rules about commands](./rules-about-commands.md).

## The six launch classes

| Class          | Matches                                             |
| -------------- | ---------------------------------------------------- |
| `:command`     | `CallExpr` with a command word (nonempty `args`)     |
| `:loop`        | `ForClause`, `WhileClause`                          |
| `:conditional` | `IfClause`, `CaseClause`                            |
| `:expansion`   | `ParamExp`, `CmdSubst`, `ArithmExp`, `ProcSubst`     |
| `:quoted`      | `SglQuoted`, `DblQuoted`                            |
| `:function`    | `FuncDecl`                                          |

`:command` matches exactly the calls with an entry in `sourceCode.getCommandInventory().commands`.
An assignment-only statement such as `FOO=1` has no command site and does not match.
`FOO=1 jq .`, `true`, `:`, and dynamic invocations such as `"$tool" file` do match.
Select `CallExpr` directly when you want every call node, including assignment-only calls.

`:loop` deliberately does **not** include `CStyleLoop` — that node is `ForClause.loop`'s nested
C-style arithmetic header (`init`/`cond`/`post`), not a loop statement in its own right. A
`for ((i=0;i<3;i++))` loop's outer node is still `ForClause`, so `:loop` already reaches it.

## Node-type names vs. TypeScript interface names

Selectors and `node.type` use the **bare** node-type name shown in the table above and
throughout this cookbook (`CallExpr`, `IfClause`, `FuncDecl`, ...). The plugin's `ShellNode`
view preserves these discriminator values while supplying lowercase child fields, UTF-16
ranges, and locations. The underlying `sh-ast` syntax uses its own `Type` discriminator and
upstream field spellings; rule listeners receive the plugin view. Import view types from
`@eslint-sh/eslint-plugin` (or `eslint-sh`) when typing a custom rule.

## Recipes

### Match the first part of a command word (syntax only)

```
CallExpr[args.0.parts.0.value='jq']
```

`args.0` is the command word. This recipe tests the `value` field of its first syntax part, so
it matches bare `jq` and can also match a longer word such as `jq"$suffix"`. A double-quoted
word like `"jq"` has a different shape. For policies based on the resolved program name,
use the [wrapper-aware command inventory recipe](./rules-about-commands.md).

### Match every command nested inside a function

```
:function :command
```

A descendant combinator: any command site that has a `FuncDecl` ancestor. Useful for rules that only
apply to commands run from within a shell function (e.g. "functions must not shell out to `sudo`").

### Match every command nested inside a conditional

```
:conditional :command
```

Same shape as above, but for `IfClause`/`CaseClause` ancestors — matches commands in both the
condition and the branch bodies of an `if`/`case`.

### Match unquoted expansions

```
:expansion:not(DblQuoted :expansion)
```

A compound selector: match any of the four expansion node types, but reject the ones that also
have a `DblQuoted` ancestor. `echo $foo "$bar"` — this matches `$foo` (unquoted) but not the
`$bar` inside the double-quoted word, which is exactly the risky, word-splitting/glob-expanding
case most "quote your variables" lint rules care about.

### Match a function declaration by name

```
FuncDecl[name.value='deploy']
```

`FuncDecl.name` is the declared function's identifier (a `Lit` node); this pattern targets a rule
at one specific, by-convention-named function (e.g. a project's `deploy` entrypoint) rather than
every function.

### Match any of the six launch classes at once

```
:command, :loop, :conditional, :expansion, :quoted, :function
```

esquery's top-level comma is an OR across selectors — useful for a single rule that reports on
"anything selector-class-worthy" (for example, a rule collecting a script's shape/complexity
metrics across all six categories in one listener instead of six).
