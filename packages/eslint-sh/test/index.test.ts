/**
 * Criterion 6 of https://github.com/mike-north/eslint-sh/issues/20: the
 * `eslint-sh` umbrella's default export must be usable identically to
 * `@eslint-sh/eslint-plugin`'s — this is the *same* integration scenario
 * (real ESLint 10 `Linter.verify`, a rule that fires on a nested node) run
 * twice, once through each import, with the two message arrays compared for
 * equality.
 *
 * @see design/PACKAGES.md — "the already-reserved unscoped `eslint-sh`
 *   ships as a thin umbrella that re-exports the plugin (`import sh from
 *   "eslint-sh"` and `import sh from "@eslint-sh/eslint-plugin"` are
 *   equivalent)"
 */
import { Linter } from 'eslint';
import { defineConfig } from 'eslint/config';
import { describe, expect, it } from 'vitest';
import shFromUmbrella from '../src/index.js';
import * as umbrellaRoot from '../src/index.js';
import * as umbrellaSyntaxAnalyze from '../src/syntax/analyze.js';
import * as umbrellaSyntax from '../src/syntax/index.js';
import shFromPlugin from '@eslint-sh/eslint-plugin';
import * as pluginRoot from '@eslint-sh/eslint-plugin';
import * as pluginSyntax from '@eslint-sh/eslint-plugin/syntax';
import * as pluginSyntaxAnalyze from '@eslint-sh/eslint-plugin/syntax/analyze';

const fixture = 'echo hello\n';

const litProbeRule = {
  create(context: { report: (descriptor: { node: unknown; message: string }) => void }) {
    return {
      Lit(node: unknown) {
        context.report({ node, message: `lit:${String((node as { value: unknown }).value)}` });
      },
    };
  },
};

function lintWith(sh: typeof shFromPlugin) {
  const linter = new Linter();
  return linter.verify(
    fixture,
    {
      files: ['**/*.sh'],
      plugins: { sh, probe: { rules: { 'lit-probe': litProbeRule } } },
      language: 'sh/sh',
      rules: { 'probe/lit-probe': 'error' },
    },
    { filename: 'test.sh' },
  );
}

describe('eslint-sh umbrella default export (criterion 6)', () => {
  it("is the same plugin object as @eslint-sh/eslint-plugin's default export", () => {
    expect(shFromUmbrella).toBe(shFromPlugin);
  });

  it('lints identically through both imports (same messages, same positions)', () => {
    const messagesViaUmbrella = lintWith(shFromUmbrella);
    const messagesViaPlugin = lintWith(shFromPlugin);

    expect(messagesViaUmbrella.length).toBeGreaterThan(0);
    expect(messagesViaUmbrella).toEqual(messagesViaPlugin);

    // Concretely: the nested Lit inside `echo hello`'s CallExpr fires
    // through both imports, at the same position.
    const echoMessage = messagesViaUmbrella.find((m) => m.message === 'lit:echo');
    expect(echoMessage).toBeDefined();
    expect(echoMessage?.line).toBe(1);
    expect(echoMessage?.column).toBe(1);
  });

  it('exposes plugin.meta identically (name, namespace, version) through both imports', () => {
    expect(shFromUmbrella.meta).toEqual(shFromPlugin.meta);
  });
});

describe('eslint-sh umbrella configs (https://github.com/mike-north/eslint-sh/issues/78, criterion 7)', () => {
  it("exposes configs.recommended by reference equality with the plugin's", () => {
    expect(shFromUmbrella.configs.recommended).toBe(shFromPlugin.configs.recommended);
  });

  it.each(['bash-3.2', 'posix-portable'] as const)(
    "exposes configs['%s'] by reference equality with the plugin's (issue #154)",
    (name) => {
      expect(shFromUmbrella.configs[name]).toBe(shFromPlugin.configs[name]);
    },
  );

  it("exposes configs['agent-authored'] by reference equality with the plugin's (https://github.com/mike-north/eslint-sh/issues/101, criterion 6)", () => {
    expect(shFromUmbrella.configs['agent-authored']).toBe(shFromPlugin.configs['agent-authored']);
  });

  it('lints a .sh fixture through the umbrella preset with no language key', () => {
    const messages = new Linter().verify(
      '#!/usr/bin/env bash\nset -euo pipefail\nif [[ "$1" == "foo" ]]; then echo matched; fi\n',
      defineConfig({ files: ['**/*.sh'], extends: [shFromUmbrella.configs.recommended] }),
      { filename: 'test.sh' },
    );

    expect(messages).toEqual([]);
  });
});

/** Names `upstream` exports at runtime that `mirror` does not export as the very same value. */
function missingOrDifferent(upstream: object, mirror: object): string[] {
  const mirrorRecord = mirror as Record<string, unknown>;
  return Object.entries(upstream)
    .filter(([name, value]) => !(name in mirrorRecord) || mirrorRecord[name] !== value)
    .map(([name]) => name)
    .sort();
}

describe('eslint-sh umbrella parity (https://github.com/mike-north/eslint-sh/issues/111, criterion 5)', () => {
  it('re-exports every named export of the plugin root, as the identical value', () => {
    expect(missingOrDifferent(pluginRoot, umbrellaRoot)).toEqual([]);
    expect(umbrellaRoot.getDeclaredCommands).toBe(pluginRoot.getDeclaredCommands);
  });

  it('adds no named exports of its own to the root', () => {
    expect(Object.keys(umbrellaRoot).sort()).toEqual(Object.keys(pluginRoot).sort());
  });

  it('provides eslint-sh/syntax as exactly @eslint-sh/eslint-plugin/syntax', () => {
    expect(missingOrDifferent(pluginSyntax, umbrellaSyntax)).toEqual([]);
    expect(Object.keys(umbrellaSyntax).sort()).toEqual(Object.keys(pluginSyntax).sort());
    expect(umbrellaSyntax.printSync).toBe(pluginSyntax.printSync);
  });

  it('provides eslint-sh/syntax/analyze as exactly @eslint-sh/eslint-plugin/syntax/analyze', () => {
    expect(missingOrDifferent(pluginSyntaxAnalyze, umbrellaSyntaxAnalyze)).toEqual([]);
    expect(Object.keys(umbrellaSyntaxAnalyze).sort()).toEqual(
      Object.keys(pluginSyntaxAnalyze).sort(),
    );
    expect(umbrellaSyntaxAnalyze.DEFAULT_TRANSPARENT_WRAPPERS).toBe(
      pluginSyntaxAnalyze.DEFAULT_TRANSPARENT_WRAPPERS,
    );
  });

  it('keeps raw resolveWord on syntax/analyze and constructors out of the public roots', () => {
    for (const surface of [pluginRoot, umbrellaRoot]) {
      for (const name of ['resolveWord', 'ShellLanguage', 'ShellSourceCode']) {
        expect(surface).not.toHaveProperty(name);
      }
    }
    expect(umbrellaSyntaxAnalyze.resolveWord).toBe(pluginSyntaxAnalyze.resolveWord);
  });
});
