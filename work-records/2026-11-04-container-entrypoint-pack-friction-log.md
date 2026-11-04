# Friction log: second external rule pack (container entrypoints)

Issue #200. The pack is `examples/container-entrypoint-pack`. It was written from
`packages/eslint-plugin/README.md`, `docs/declaration-conventions.md`, `docs/wrapper-rules.md` and
`docs/custom-rule-tutorial.md`, with the plugin's API report and `sh-ast`'s declarations as the
fallback when the docs were silent. The existing example pack was read for repository layout only.

Each entry says what was tried, what happened, and what would have been expected. Entries are
numbered in the order they were hit. The ranked list of core changes is at the end; none of them
is in this PR.

## 1. A sidecar declaration has nowhere to live in the convention contract

- **Tried.** A `DeclarationConvention` whose names come from `entrypoint.commands`, read at config
  time, bound through `settings.sh.declarationConvention` and consumed by
  `sh/no-undeclared-commands` and `sh/no-unused-declarations`.
- **Happened.** `declaredCommands` works as documented, and `no-undeclared-commands` needs nothing
  more. But the contract is shaped for declarations that are text inside the script:
  `DeclaredCommand.range` is "offsets into `sourceCode.text`", `no-unused-declarations` turns it
  into a location with `getLocFromIndex`, and `removeDeclaration` returns an edit of the script.
  A sidecar declaration has no such range. The pack anchors every declaration on the script's first
  line (`[0, firstLineEnd]`) and omits `removeDeclaration`. The result is correct but surprising:
  the report for an unused `git` appears on the `#!/bin/sh` line, and its message ends "Remove the
  declaration so the script's stated dependencies match what it runs", which names neither the
  sidecar nor the file to edit.
- **Expected.** The docs to say what a non-inline convention should return for `range`, and a way
  for a convention to say where a declaration lives (a label, or its own location) so the report can
  name it. The docs do say `removeDeclaration` is optional, which made the no-fix half easy.
- **Docs gap.** `declaration-conventions.md` presents "a sourced manifest" as a possible
  convention in its first paragraph, then defines an interface that cannot locate one.

## 2. The convention is not told which file it is reading

- **Tried.** One sidecar per script (`entrypoint.sh` next to `entrypoint.commands`), selected from
  `declaredCommands(sourceCode)`.
- **Happened.** `ShellSourceCode` exposes no file path or name (checked the API report; the rule
  `context` has `filename`, the convention does not receive it). A convention cannot choose a
  per-script file.
- **Workaround.** The sidecar applies to every script a config entry matches, and the pack's
  `entrypointConfig` builds one entry per image directory. This fits "read at config time", but it
  means a second script in the same entry is checked against the first image's list.
- **Expected.** Either the file path passed to the convention, or a sentence in the docs saying a
  convention is file-agnostic and should be bound per entry.

## 3. `createWrapperRule` does not fit "this command needs root"

- **Tried.** The issue suggests `createWrapperRule` for the root rule.
- **Happened.** The factory enforces the positive policy "X must run through wrapper Y". "Flag X
  because it needs root" has no wrapper, and "flag anything run through `sudo`" is the inverse of
  what the factory reports. It also takes no rule options, because the config is bound when the
  rule is made, so a project configuring the rule per config entry would have to create a rule per
  configuration.
- **Workaround.** `defineShellRule` with an options schema, `getCommandSites()` and
  `resolveInvokedCommand({ transparentWrappers })`. That worked well and took little code.
- **Expected.** A line in `wrapper-rules.md` on when not to use the factory. The subcommand and
  option-operand model (`argFlags`) is good; the pack reimplements a small version of it for
  `apt-get -o X install` because that logic is not exported.

## 4. The lint-view node shapes are undocumented

- **Tried.** "The last top-level command": find the last statement and its command word.
- **Happened.** No page documents the fields of `Stmt`, `CallExpr`, `FuncDecl` in the lint view.
  I found `stmt.cmd`, `call.args`, `stmt.background`, `stmt.negated` and `funcDecl.name.value` by
  dumping a parsed file to JSON. `File(node)` receives a `ShellNode`, whose other fields are all
  `unknown`; `ShellFile` (with `stmts`) is only reachable through `sourceCode.ast`. Every read of
  `stmt.cmd` or `call.args` needs a guard, so the pack has a `lint-view.ts` of two type guards.
- **Expected.** A table of the lint view's node types and fields in the docs, or per-type node
  interfaces (`ShellCallExpr`, `ShellStmt`) exported next to `ShellFile`.

## 5. `ShellNode.range` cannot be passed to a fixer

- **Tried.** `fixer.insertTextBeforeRange(commandWord.range, 'exec ')`.
- **Happened.** TS2345: `readonly [number, number]` is not assignable to `SourceRange`. The same
  happens for any fixer method that takes a range.
- **Workaround.** `[word.range[0], word.range[1]]`.
- **Expected.** `ShellNode.range` and the fixer's range parameter to agree. The tutorial's examples
  avoid this by using `getIndexFromSyntaxPos`, so the docs never show the mismatch.

## 6. `WordResolution` is exported but undocumented

- **Tried.** A test in the pack that every name imported from the plugin appears in the plugin's
  packed README or `docs/*.md`, to check "documented public exports" literally.
- **Happened.** `WordResolution` (re-exported from the root) is in the API report but nowhere in
  the shipped documentation. The test failed on it. `ShellCommandSite`, `WrapperSpec`,
  `DEFAULT_TRANSPARENT_WRAPPERS`, `DeclarationConvention` and the rest passed.
- **Workaround.** `ShellCommandSite['argv'][number]`.
- **Expected.** Either document it (it is the element type of `argv`) or not re-export it.

## 7. Declarations match the script's spelling, including paths

- **Tried.** `exec /usr/local/bin/app` with `app` in the sidecar.
- **Happened.** `sh/no-undeclared-commands` reports `/usr/local/bin/app`, as its docs say ("reported
  by that path"), while `sh/no-unused-declarations` counts a path as a use of its basename, and
  `createWrapperRule` matches by basename. So the sidecar must spell the path, and then the unused
  rule is consistent. Nothing is wrong, but three rules use two matching policies and only the
  rule pages say which.
- **Expected.** A note in `declaration-conventions.md` on how a declared name is compared.

## 8. Relative sidecar paths depend on the working directory

- **Tried.** `entrypointConfig({ commandsFile: 'docker/web/entrypoint.commands' })`, then
  `eslint entrypoint.sh` run from `docker/web/`.
- **Happened.** The factory has no way to learn where the config file lives, so a relative path
  resolves against the process working directory and the config crashes with an unreadable-file
  error. The crash is correct but, in its first form, named only the path as written.
- **Resolution in the pack.** The working-directory behaviour is kept (it is how ESLint itself
  resolves relative patterns for `--config`), the error now shows the path as given, the absolute
  path tried and the working directory, and the README shows a path built from `import.meta.url`.
  Both behaviours are tested from a subdirectory.
- **Expected.** Nothing from core: a config-relative base is the config's business. It is listed
  because every convention that reads a file at config time has this trap, and the convention docs
  do not mention it.

## 9. Wrappers run by path are not transparent, and `builtin` is not a default wrapper

- **Tried.** `no-root-commands` on `/usr/bin/env /usr/sbin/useradd bob`, then `builtin exec app`
  in `require-exec-handoff`.
- **Happened.** `env useradd bob` resolves through `env` to `useradd` and is reported, but
  `/usr/bin/env /usr/sbin/useradd bob` is not: `resolveInvokedCommand` matches wrapper names
  exactly, so `env` run by path is the effective command and the command behind it is never seen.
  The `WrapperSpec` docs state this on purpose. The pack handles a path-run privilege wrapper
  (`/usr/bin/sudo`) by checking the effective command's basename, which covers `sudo` because the
  wrapper itself is the finding, but it cannot do the same for `env`, whose finding is the command
  behind it. That case stays a known false negative. Separately, `builtin` is not in
  `DEFAULT_TRANSPARENT_WRAPPERS` while `command` is, so `builtin exec app` was reported until the
  pack added `{ names: ['builtin'] }` to its own table.
- **Expected.** The built-in `no-unused-declarations` follows path forms of shells and `env` for
  its completeness check; a documented helper for "follow these wrappers by basename" would let a
  pack do the same instead of listing path spellings.

## 10. `case` fall-through arms are treated conservatively

`case` arms ending in `;&` or `;;&` continue into the next arm's commands. `require-exec-handoff`
does not model that: it requires every arm to end in a hand-off on its own, so an arm that relies
on falling through into a later `exec` arm is reported. This errs toward a report, which a
project can fix by repeating the `exec`, and fall-through arms are rare in entrypoints.

## 11. What worked without friction

- `defineShellRule` with options and message ids: typed `context.options` and `context.report`
  needed no extra imports (tutorial step 10 was enough).
- Suggestions (`hasSuggestions`, `suggest`) work through `defineShellRule` and appear in ESLint's
  JSON output.
- `resolveInvokedCommand({ transparentWrappers })` with an added wrapper (`doas`) and the
  `chainIndices` slice for a command's operands.
- A convention that reads a file at construction: the failure for a missing file surfaces as an
  ordinary ESLint config error with the pack's own message.
- Multibyte: suggestion offsets and report columns from `ShellNode.range` and `loc` are UTF-16 and
  agree with ESLint's fixer, with no conversion in the pack.
- Packing the plugin (`npm pack`) and installing it with `eslint` worked from a clean temp project.
  The tarball ships `README.md` and `docs/`, which is what made the documented-names check possible.

## Review fixes after the first version

These were bugs in the pack, not gaps in the plugin, and are listed so the log stays honest about
what the pack got wrong before review: `require-exec-handoff` rejected `case`/`if` dispatch and a
function wrapper (now accepted when every path hands off); `no-root-commands` took the operand of
`apt-get -t stable` as the subcommand (the defaults now declare `argFlags`), matched commands by
exact text instead of basename like `createWrapperRule`, and reported `command exec nginx`.

## Core changes this pack seems to need, ranked

No required rule was blocked: all three rules and the convention are built and tested. The items
below are changes to eslint-sh that would remove a workaround. None is made in this PR.

1. **Medium.** Document the lint view's node types and fields, or export per-type interfaces
   (entry 4). Every custom rule reads `cmd`, `args`, `stmts`, `then`, `else`, `items` or `body`
   through `unknown`-typed fields and guesses their shapes from a JSON dump; this pack needed a
   helper module of guards and still has to spell field names from memory. The cost falls on every
   rule author, not on one extension point.
2. **Medium.** Let a convention describe where a declaration lives when it is not in the script
   (entry 1): a location label on `DeclaredCommand` that the two built-in rules put in their
   messages, or a documented rule for what `range` means for an external source. Without it, every
   non-comment convention (a manifest, a sidecar, a Dockerfile `RUN` list) reports on line 1 and
   tells the reader to "remove the declaration" with nowhere to look.
3. **Medium.** Pass the linted file's path to `declaredCommands`, or state in the docs that
   conventions are bound per config entry (entry 2).
4. **Low.** Make `ShellNode.range` assignable to the fixer's range type (entry 5).
5. **Low.** Document or stop re-exporting `WordResolution` (entry 6).
6. **Low, docs only.** Say when `createWrapperRule` does not fit, how declared names are compared,
   and that a convention reading a file at config time resolves relative paths against the working
   directory (entries 3, 7 and 8), and that wrappers run by path are not followed (entry 9).
