/**
 * Criterion 1 of https://github.com/mike-north/eslint-sh/issues/20: a real
 * ESLint 10 flat-config `Linter.verify()` — not a hand-built approximation
 * of ESLint's traversal — lints a bash fixture through `language: "sh/sh"`,
 * and a rule listening on a node type nested several levels deep
 * (`Lit` inside `CallExpr`'s `args`) fires, proving `ShellSourceCode.traverse()`
 * actually reaches nested nodes rather than stopping at the root/`Stmt`
 * level.
 *
 * @see design/ARCHITECTURE.md — "SourceCode and Language objects"
 * @see design/PACKAGES.md — `@eslint-sh/eslint-plugin` plugin object shape
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ShellNode as ShNode } from '../src/index.js';
import { verifyShell } from './helpers.js';

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
const nestedCallFixture = readFileSync(join(fixturesDir, 'nested-call.sh'), 'utf8');

/**
 * A tiny probe rule (not part of the plugin's public surface — `rules: {}`
 * is empty at this milestone, see index.ts) used purely to observe which
 * node types `ShellSourceCode.traverse()` actually visits and in what
 * ancestor context. `create()` returns a `RuleVisitor` keyed by node type,
 * exactly the real rule-authoring contract (`Options["Visitor"]` in
 * `@eslint/core`'s `RuleDefinition`), reported through `context.report` —
 * ESLint's real reporting path, not a mocked one.
 */
const litProbeRule = {
  create(context: {
    report: (descriptor: { node: ShNode; message: string }) => void;
    sourceCode: unknown;
  }) {
    return {
      Lit(node: ShNode) {
        context.report({ node, message: `enter:Lit:${String(node.value)}` });
      },
      'Lit:exit': (node: ShNode) => {
        context.report({ node, message: `exit:Lit:${String(node.value)}` });
      },
      CallExpr(node: ShNode) {
        context.report({ node, message: 'enter:CallExpr' });
      },
    };
  },
};

describe('real ESLint 10 Linter.verify — nested traversal (criterion 1)', () => {
  it('lints a bash fixture and fires a rule on a Lit node nested inside a CallExpr', () => {
    const messages = verifyShell(nestedCallFixture, {
      plugins: { probe: { rules: { 'lit-probe': litProbeRule } } },
      rules: { 'probe/lit-probe': 'error' },
    });

    // No parse errors — this is a well-formed fixture.
    expect(messages.some((m) => m.fatal)).toBe(false);

    const litEnters = messages.filter((m) => m.message.startsWith('enter:Lit:'));
    const litExits = messages.filter((m) => m.message.startsWith('exit:Lit:'));
    const callExprEnters = messages.filter((m) => m.message === 'enter:CallExpr');

    // `echo hello` -> CallExpr.args = [Word("echo"), Word("hello")], each
    // Word.parts = [Lit] — two Lit nodes, both reachable only by descending
    // File -> Stmt -> CallExpr -> Word -> Lit, i.e. genuinely nested.
    expect(litEnters.map((m) => m.message)).toEqual(['enter:Lit:echo', 'enter:Lit:hello']);
    // Two-phase traversal: every enter has a matching exit (VisitNodeStep
    // phase 1 and phase 2 — see ShellSourceCode.traverse()).
    expect(litExits.map((m) => m.message)).toEqual(['exit:Lit:echo', 'exit:Lit:hello']);
    expect(callExprEnters).toHaveLength(1);
  });

  it('exposes the CallExpr ancestor via getAncestors/getParent for a nested Lit node', () => {
    let capturedAncestorTypes: string[] = [];
    const ancestryProbeRule = {
      create(context: { sourceCode: { getAncestors: (node: ShNode) => ShNode[] } }) {
        return {
          Lit(node: ShNode) {
            if (node.value === 'hello') {
              capturedAncestorTypes = context.sourceCode.getAncestors(node).map((n) => n.type);
            }
          },
        };
      },
    };

    verifyShell(nestedCallFixture, {
      plugins: { probe: { rules: { 'ancestry-probe': ancestryProbeRule } } },
      rules: { 'probe/ancestry-probe': 'error' },
    });

    // Ancestors, root-to-parent order: File, Stmt, CallExpr, Word — the
    // "hello" Lit is 4 levels deep, and CallExpr must appear among its
    // ancestors for this to be a meaningful "nested node" test.
    expect(capturedAncestorTypes).toContain('CallExpr');
    expect(capturedAncestorTypes[0]).toBe('File');
  });
});
