# Plain `require('eslint-sh')`: blocked by API Extractor (issue #217)

Issue #217 asks for `const sh = require('eslint-sh')` to work in a CommonJS config without
`.default`. The runtime part works, but API Extractor cannot write the declaration rollup it
needs: the rollup it produces is not valid TypeScript. The issue says to stop rather than ship
types that don't match the runtime, so nothing in `packages/` has changed. This record holds the
evidence and the attempted change so the work can resume once a direction is chosen.

## The attempted change

The plugin root (`packages/eslint-plugin/src/index.ts`) adds a `"module.exports"` export, which
Node's `require()` of an ES module returns in place of the module namespace. The export is the
plugin object itself, with `default` and every named value export added as non-enumerable,
read-only properties so `require(...).default` and `require(...).commentPragma` keep working.
`eslint-sh` needs no change: its `export * from '@eslint-sh/eslint-plugin'` re-exports
`"module.exports"` too. The full diff is at the end of this record.

## Runtime: works on every Node version tried

Both packages were packed with `pnpm pack` and installed with npm into a project with no `type`
field. In each project, `eslint.config.js` and `eslint.config.cjs` used the plain form:
`const sh = require(pkg); const { commentPragma } = require(pkg);`, `extends:
[sh.configs.recommended]`, `settings.sh.declarationConvention: commentPragma`, and
`sh/no-undeclared-commands: 'error'`. ESLint 10 was run on two scripts.

| Node    | Why this version                 | `no-strict.sh`           | `undeclared.sh` (`# uses: jq`, runs `curl`) |
| ------- | -------------------------------- | ------------------------ | ------------------------------------------- |
| 22.13.0 | the `engines` floor and `.nvmrc` | `sh/require-strict-mode` | `sh/no-undeclared-commands`, naming `curl`  |
| 24.22.1 | the container's default Node 24  | same                     | same                                        |
| 26.13.0 | the newest release on nodejs.org | same                     | same                                        |

All 8 cases (2 packages × 2 config extensions × 2 scripts) gave exactly those rule ids on each
version. A probe gave the same results on all three versions:

- `Object.keys(require(pkg))` is `["meta","languages","rules","configs"]` for both packages,
  which matches `Object.keys` of the ESM default import. The enumerable shape is unchanged.
- `require(pkg).default === require(pkg)`, and `commentPragma` and `resolveWord` are present.
- `require('eslint-sh') === require('@eslint-sh/eslint-plugin')`.
- In ESM, `import sh, { commentPragma, resolveWord } from 'eslint-sh'` gives the same object
  as `require()`, and the named imports are identical to `require()`'s properties.
- `JSON.stringify(sh.meta)` is unchanged.

## TypeScript: works with tsc's own declarations

TypeScript 6.0.3 (the workspace's pinned compiler) understands the `"module.exports"` export.
With the installed plugin's `types` pointed at tsc's own `dist/index.d.ts` instead of the
rollup, this `.cts` consumer passed `tsc --noEmit --strict` with `skipLibCheck: false`:

```ts
import sh = require('eslint-sh');
import plugin = require('@eslint-sh/eslint-plugin');
export const recommended: object = sh.configs.recommended;
export const viaDefault: object = sh.default.configs.recommended;
export const pragma = plugin.commentPragma;
export const resolve: typeof plugin.resolveWord = sh.resolveWord;
```

| `module`   | `moduleResolution` | Result                                              |
| ---------- | ------------------ | --------------------------------------------------- |
| `nodenext` | `nodenext`         | passes                                              |
| `node20`   | `node16`           | passes                                              |
| `node16`   | `node16`           | TS1471 on both `require`s, then TS2339 on `configs` |

`module: node16` (and `node18`) models a Node version with no `require()` of ES modules, so
TypeScript refuses to `require` any ESM-only package in that mode. That is true on `main` today
as well, and no declaration inside an ESM-only package changes it. Covering that mode would take
a `require`-conditioned `types` entry in the exports map that points at a `.d.cts` file. Issue
#217 lists changes to the exports map as a non-goal unless there is no other way.

## The blocker: API Extractor's rollup

`pnpm --filter @eslint-sh/eslint-plugin run fix:api-report` with `@microsoft/api-extractor`
7.60.1 (the latest on npm as of 2026-11-04) completes, but it writes the export name unquoted,
both in `dist/eslint-plugin.d.ts` (the published `types` target) and in
`api-report/eslint-plugin.api.md`:

```ts
declare const module_2: { /* the plugin type */ } & Readonly<{ /* default + named exports */ }>;
export { module_2 as module.exports }
```

`module.exports` is not a valid name there; it has to be the string literal `'module.exports'`.
With that rollup installed, every TypeScript consumer fails, including a plain ESM consumer
(`import sh, { commentPragma } from 'eslint-sh'`), even with `skipLibCheck` on, because a
syntax error in a declaration file is reported anyway:

```
node_modules/@eslint-sh/eslint-plugin/dist/eslint-plugin.d.ts(358,28): error TS1005: ',' expected.
```

It also reports `ae-missing-release-tag` for the export. A `@public` tag would fix that, but not
the rollup.

## Ways forward (a decision for the maintainer)

1. **Wait for API Extractor.** Report upstream that the rollup and report generators need to
   quote export names that aren't identifiers, and land #217 once a fixed release is out.
   The attempted change below then ships unaltered, plus a `@public` tag.
2. **Publish a small hand-written `types` entry.** API Extractor would keep rolling up and
   reporting everything except `"module.exports"`, and the published file would re-export the
   rollup and add that one export. The exports map's paths could stay the same if the rollup is
   renamed. The cost is that the API report no longer records the whole public surface, so a
   test has to cover the gap.
3. **Rewrite the rollup after API Extractor runs**, quoting the name. Rejected here: it patches
   generated output by string replacement, and the committed API report would still be invalid.

Whichever is chosen, `module: node16` stays out of reach without an exports-map change (see
above).

## Attempted diff

Applied to `packages/eslint-plugin/src/index.ts` at `8a44e0c`. Only the runtime was proven:
`pnpm build` passes and the runtime evidence above comes from this diff, but the rollup it
produces is invalid.

```diff
diff --git a/packages/eslint-plugin/src/index.ts b/packages/eslint-plugin/src/index.ts
index 98e37ff..572db13 100644
--- a/packages/eslint-plugin/src/index.ts
+++ b/packages/eslint-plugin/src/index.ts
@@ -8,15 +8,14 @@ import { ShellLanguage } from './language/shell-language.js';
 import { rules } from './rules/index.js';
 import { readPackageVersion } from './version.js';

-export { ShellLanguage } from './language/shell-language.js';
-export { ShellSourceCode } from './language/shell-source-code.js';
+import { ShellSourceCode } from './language/shell-source-code.js';
 export type {
   NormalizedShellLanguageOptions,
   ShellLanguageOptions,
   ShellLanguageOptionsJSON,
 } from './language/shell-language-options.js';

-export { resolveWord } from './language/word-resolution.js';
+import { resolveWord } from './language/word-resolution.js';
 export type { Argv0Resolution } from 'sh-ast/analyze';
 export type { CommandContext, ResolveArgv0Options, WordResolution } from 'sh-ast/analyze';
 export type { ShellCommandSite } from './language/command-resolution.js';
@@ -38,12 +37,12 @@ export type {
   DescribedDeclaredCommand,
   ScriptDeclaredCommand,
 } from './declaration-conventions/declaration-convention.js';
-export { readDeclaredCommands } from './declaration-conventions/read-declared-commands.js';
+import { readDeclaredCommands } from './declaration-conventions/read-declared-commands.js';
 export type { DeclarationReadContext } from './declaration-conventions/read-declared-commands.js';
-export { commentPragma } from './declaration-conventions/comment-pragma.js';
-export { resolveDeclarationConvention } from './rules/resolve-declaration-convention.js';
+import { commentPragma } from './declaration-conventions/comment-pragma.js';
+import { resolveDeclarationConvention } from './rules/resolve-declaration-convention.js';
 export type { DeclarationConventionBindingContext } from './rules/resolve-declaration-convention.js';
-export { defineShellRule } from './rules/define-shell-rule.js';
+import { defineShellRule } from './rules/define-shell-rule.js';
 export type {
   ShellRule,
   ShellRuleContext,
@@ -51,7 +50,7 @@ export type {
   ShellRuleSpec,
   ShellRuleVisitor,
 } from './rules/define-shell-rule.js';
-export { createWrapperRule } from './rules/create-wrapper-rule.js';
+import { createWrapperRule } from './rules/create-wrapper-rule.js';
 export type { WrapperRuleConfig, WrapperRuleSubcommands } from './rules/create-wrapper-rule.js';
 export type { WrapperSpec } from 'sh-ast/analyze';

@@ -122,3 +121,60 @@ plugin.configs['bash-3.2'] = createBash32Config(plugin);
 plugin.configs['posix-portable'] = createPosixPortableConfig(plugin);

 export default plugin;
+
+/**
+ * The root's named value exports. They are listed once here so that the ESM named exports and
+ * the properties `require()` exposes (see `commonJsModule`) cannot disagree.
+ */
+const namedValueExports = {
+  ShellLanguage,
+  ShellSourceCode,
+  resolveWord,
+  readDeclaredCommands,
+  commentPragma,
+  resolveDeclarationConvention,
+  defineShellRule,
+  createWrapperRule,
+};
+
+export {
+  ShellLanguage,
+  ShellSourceCode,
+  resolveWord,
+  readDeclaredCommands,
+  commentPragma,
+  resolveDeclarationConvention,
+  defineShellRule,
+  createWrapperRule,
+};
+
+/**
+ * Adds `properties` to `target` as non-enumerable, read-only properties and returns `target`
+ * typed with them. Non-enumerable keeps the object's own enumerable keys, and so how ESLint
+ * reads, merges and serializes the plugin, exactly what they were without these properties.
+ */
+function withHiddenProperties<Target extends object, Properties extends object>(
+  target: Target,
+  properties: Properties,
+): Target & Readonly<Properties> {
+  for (const [key, value] of Object.entries(properties)) {
+    Object.defineProperty(target, key, { value, enumerable: false, writable: false });
+  }
+  return target as Target & Readonly<Properties>;
+}
+
+/**
+ * What `require('@eslint-sh/eslint-plugin')` returns in a CommonJS file: the plugin object
+ * itself, so `require(...).configs.recommended` works. Node's `require()` of an ES module returns
+ * the module's `"module.exports"` export when it has one, instead of the module namespace.
+ *
+ * Because `require()` then no longer returns the namespace, the namespace's other members are
+ * added to the plugin as non-enumerable properties: `.default` (the plugin itself, the form
+ * documented before this export existed) and every named value export, each the same value the
+ * ESM import yields. `import plugin from '@eslint-sh/eslint-plugin'` is this same object.
+ *
+ * @see https://nodejs.org/api/modules.html#loading-ecmascript-modules-using-require
+ */
+const commonJsModule = withHiddenProperties(plugin, { default: plugin, ...namedValueExports });
+
+export { commonJsModule as 'module.exports' };
```
