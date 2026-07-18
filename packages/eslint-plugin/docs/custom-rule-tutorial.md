# Custom-rule tutorial: from a cookbook selector to a firing rule

The [selector cookbook](./selectors.md) is a reference for selector strings; this page bridges
one of those selectors to a complete, runnable ESLint rule: a `{ meta, create(context) }` module,
a `context.report` call with a message and location, and the exact flat-config (`eslint.config.mjs`)
wiring — `plugins`, `rules`, `language` — needed to run it. Every code block on this page is
exercised verbatim in CI (`test/custom-rule-tutorial.test.ts`, backed by
`test/tutorial/no-rm-rf-rule.ts`): the rule fires on a fixture script and does not fire on a clean
one, so this tutorial cannot silently drift from working code.

## 1. Pick a selector from the cookbook

The cookbook's `:command` [launch class](./selectors.md#the-six-launch-classes) matches every
`CallExpr` node — every shell command invocation. That's the selector this tutorial's rule listens
on; `create()` then narrows further (is the command `rm`? does it pass a combined `-rf`/`-fr`
flag?) the same way a hand-written rule narrows any other selector-first ESLint rule.

## 2. Write the rule module

```ts
import type { ShNode } from 'sh-ast';

interface RuleContext {
  report(descriptor: { node: ShNode; loc?: ShNode['loc']; messageId: string }): void;
}

const noRmRf = {
  meta: {
    type: 'problem',
    docs: {
      description: 'disallow `rm -rf`/`rm -fr` invocations',
    },
    schema: [],
    messages: {
      rmRf: 'Avoid `rm -rf`; it silently deletes data with no confirmation. Prefer a scoped, reviewed removal.',
    },
  },
  create(context: RuleContext) {
    return {
      ':command'(node: ShNode) {
        const args = (node.args as ShNode[] | undefined) ?? [];
        const words = args.map((arg) => {
          const parts = (arg.parts as ShNode[] | undefined) ?? [];
          return parts.map((part) => (part.type === 'Lit' ? String(part.value) : '')).join('');
        });

        if (words[0] !== 'rm') {
          return;
        }

        const isRecursiveForce = words
          .slice(1)
          .some(
            (word) =>
              /^-[a-z]*r[a-z]*f[a-z]*$/i.test(word) || /^-[a-z]*f[a-z]*r[a-z]*$/i.test(word),
          );

        if (isRecursiveForce) {
          context.report({ node, loc: node.loc, messageId: 'rmRf' });
        }
      },
    };
  },
};

export default noRmRf;
```

A few things worth calling out:

- The listener key, `':command'`, is a selector string — one of the [six launch
  classes](./selectors.md#the-six-launch-classes) — not a bare node-type name. ESLint's
  `esquery`-based rule-listener matching (via `ShellLanguage.matchesSelectorClass`) treats it
  exactly like any other selector key such as `CallExpr` or `CallExpr[args.0.parts.0.value='jq']`.
- `node.args` / `arg.parts` / `part.value` walk the same `CallExpr` → `Word` → `Lit` shape the
  cookbook's ["Match a specific command by
  name"](./selectors.md#match-a-specific-command-by-name) recipe describes.
- `context.report({ node, loc: node.loc, messageId: 'rmRf' })` reports with both a message (via
  `meta.messages.rmRf`) and an explicit location (`node.loc`, `ShellSourceCode`'s
  `{ start: { line, column }, end: { line, column } }` shape) — the two pieces every ESLint lint
  message needs.

## 3. Wire it into a flat config

```js
// eslint.config.mjs
import sh from '@eslint-sh/eslint-plugin'; // or the umbrella: import sh from 'eslint-sh'
import noRmRf from './rules/no-rm-rf.js';

export default [
  {
    files: ['**/*.sh', '**/*.bash'],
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
`meta.messages.rmRf`. Given a clean script with no `rm -rf`/`rm -fr` invocation, the rule produces
no messages at all — both cases are asserted in `test/custom-rule-tutorial.test.ts` against a real
`eslint` `Linter.verify()` run (not a hand-built approximation of one), using the identical
`plugins`/`rules`/`language` shape shown in step 3.
