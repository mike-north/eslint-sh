/**
 * Differential tests for the iterative tree traversals and syntax copy. They keep
 * the old recursive traversals as test-only copies and compare full enter/exit
 * event sequences, node identities, parents and clone results with the iterative
 * implementations over a corpus of real parses.
 *
 * @see https://eslint.org/docs/latest/extend/languages
 * @see https://developer.mozilla.org/en-US/docs/Web/API/Window/structuredClone
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseWithPositionsSync } from 'sh-ast';
import type { Node as SyntaxNode } from 'sh-ast';
import { describe, expect, it } from 'vitest';
import { cloneSyntax } from '../src/language/syntax-clone.js';
import { ShellSourceCode } from '../src/language/shell-source-code.js';
import {
  adaptSyntaxFile,
  childNodes,
  someShellNode,
  walkShell,
} from '../src/language/syntax-view.js';
import type { ShellFile, ShellNode } from '../src/language/syntax-view.js';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = join(testDirectory, '..', '..', '..');

/** The old recursive traversals, kept test-only as the differential oracle. */
function recursiveSteps(root: ShellNode): string[] {
  const events: string[] = [];
  const visit = (node: ShellNode, parent: ShellNode | undefined): void => {
    events.push(`enter ${node.type} ${String(parent?.type)}`);
    for (const child of childNodes(node)) visit(child, node);
    events.push(`exit ${node.type} ${String(parent?.type)}`);
  };
  visit(root, undefined);
  return events;
}

function recursiveWalk(root: ShellNode, visit: (node: ShellNode) => void): void {
  visit(root);
  for (const child of childNodes(root)) recursiveWalk(child, visit);
}

/** Sources covering every grammar area, plus CRLF and multibyte text. */
const inlineCorpus: readonly string[] = [
  'echo hi\n',
  'a && b || c | d |& e &\n',
  'if a; then b; elif c; then d; else e; fi\n',
  'for i in 1 2 3; do echo "$i"; done\nwhile true; do break; done\nuntil false; do :; done\n',
  'for ((i=0; i<3; i++)); do echo $((i * 2 + 1)); done\n',
  'case $x in a|b) echo ab ;; c) echo c ;;& *) echo other ;; esac\n',
  'f() { local v=$(echo "${x:-d}" | tr a b); echo "$v"; }\nfunction g { f; }\n',
  'arr=(a b [3]=c); declare -A m=([k]=v); echo "${arr[@]}" "${#arr[@]}" "${m[k]}"\n',
  'cat <<EOF\nhello $USER\nEOF\ncat <<-"EOF"\n\ttab\nEOF\ncat <<< "here string"\n',
  'diff <(sort a) <(sort b) > out 2>&1\n',
  '[[ -f a && ( -n $b || $c == d* ) ]] && [ -z "$e" ]\n',
  'coproc cat\n(( x = y ? 1 : 2 )); let "z = x ** 2"\n',
  'echo ${x#pre} ${x%%suf} ${x/a/b} ${x:1:2} ${!x} ${x@Q} {1..3} {a,b}\n',
  '# comment one\necho a # trailing\n#!/bin/bash\n',
  'echo "日本語 😀 é" # ünïcode\nX=1 Y=2 cmd\n',
  'echo one\r\necho two # c\r\nif a; then\r\n  b\r\nfi\r\n',
  'time -p a; ! b; { c; d; }; ( e; f )\n',
  'echo $(echo $(echo deep)) `echo old` $((1+(2*3)))\n',
  '',
];

/** Shell files in the repository (compatibility probes and fixtures) used as a real-world corpus. */
function repositoryShellFiles(): string[] {
  const found: string[] = [];
  const visit = (directory: string): void => {
    for (const name of readdirSync(directory)) {
      if (name === 'node_modules' || name === 'dist' || name === '.git') continue;
      const path = join(directory, name);
      if (statSync(path).isDirectory()) visit(path);
      else if (/\.(sh|bash|bats)$/u.test(name)) found.push(path);
    }
  };
  for (const root of ['scripts', 'packages/eslint-plugin/test', 'packages/eslint-plugin/docs']) {
    visit(join(repositoryRoot, root));
  }
  return found;
}

const corpus: readonly (readonly [string, string])[] = [
  ...inlineCorpus.map((source, index): [string, string] => [`inline #${String(index)}`, source]),
  ...repositoryShellFiles().map((path): [string, string] => [
    path.slice(repositoryRoot.length + 1),
    readFileSync(path, 'utf8'),
  ]),
];

/** Parses `source` the way the language does, returning the view and its source code. */
function project(source: string): { ast: ShellFile; sourceCode: ShellSourceCode } {
  const parsed = parseWithPositionsSync(source, { KeepComments: true });
  const ast = adaptSyntaxFile(parsed.File, source, parsed.Positions);
  return { ast, sourceCode: new ShellSourceCode({ text: source, ast }) };
}

describe('differential: iterative implementations against the old recursive ones', () => {
  it('has a corpus of real parses', () => {
    expect(corpus.length).toBeGreaterThan(30);
  });

  it.each(corpus)('%s: traverse() steps match the recursive enter/exit events', (_name, source) => {
    const { ast, sourceCode } = project(source);
    const actual = [...sourceCode.traverse()].map((step) => {
      const [node, parent] = step.args as [ShellNode, ShellNode | undefined];
      return `${step.phase === 1 ? 'enter' : 'exit'} ${node.type} ${String(parent?.type)}`;
    });
    expect(actual).toEqual(recursiveSteps(ast));
  });

  it.each(corpus)(
    '%s: traverse() visits the same node objects with the same parents',
    (_name, source) => {
      const { ast, sourceCode } = project(source);
      const expected: [ShellNode, ShellNode | undefined, number][] = [];
      const record = (node: ShellNode, parent: ShellNode | undefined, phase: number): void => {
        expected.push([node, parent, phase]);
      };
      const visit = (node: ShellNode, parent: ShellNode | undefined): void => {
        record(node, parent, 1);
        for (const child of childNodes(node)) visit(child, node);
        record(node, parent, 2);
      };
      visit(ast, undefined);
      const actual = [...sourceCode.traverse()].map((step): [unknown, unknown, number] => [
        step.args[0],
        step.args[1],
        step.phase,
      ]);
      expect(actual).toHaveLength(expected.length);
      actual.forEach(([node, parent, phase], index) => {
        expect(node).toBe(expected[index][0]);
        expect(parent).toBe(expected[index][1]);
        expect(phase).toBe(expected[index][2]);
      });
      for (const [node, parent] of expected) {
        expect(sourceCode.getParent(node)).toBe(parent);
      }
    },
  );

  it.each(corpus)('%s: walkShell visits nodes in the recursive pre-order', (_name, source) => {
    const { ast } = project(source);
    const expected: ShellNode[] = [];
    recursiveWalk(ast, (node) => expected.push(node));
    const actual: ShellNode[] = [];
    walkShell(ast, (node) => actual.push(node));
    expect(actual).toHaveLength(expected.length);
    actual.forEach((node, index) => {
      expect(node).toBe(expected[index]);
    });
  });

  it.each(corpus)('%s: getEditableSyntax equals structuredClone of the record', (_name, source) => {
    const { ast, sourceCode } = project(source);
    walkShell(ast, (node) => {
      const record = sourceCode.getSyntax(node);
      if (record === undefined) return;
      const copy = sourceCode.getEditableSyntax(node);
      expect(copy).toEqual(structuredClone(record));
      expect(copy).not.toBe(record);
    });
  });

  it('someShellNode finds the same answers as a recursive search and honours skip', () => {
    const { ast } = project('echo $(a) <(b)\nx=<(c)\n');
    const recursiveHasCmdSubst = (node: ShellNode): boolean =>
      node.type === 'CmdSubst' || childNodes(node).some(recursiveHasCmdSubst);
    expect(someShellNode(ast, (node) => node.type === 'CmdSubst')).toBe(recursiveHasCmdSubst(ast));
    // Both process substitutions are skipped; the one command substitution outside them is found.
    expect(
      someShellNode(ast, (n) => (n.type === 'ProcSubst' ? 'skip' : n.type === 'CmdSubst')),
    ).toBe(true);
    const only = project('x=<(echo $(a))\n').ast;
    expect(
      someShellNode(only, (n) => (n.type === 'ProcSubst' ? 'skip' : n.type === 'CmdSubst')),
    ).toBe(false);
  });
});

describe('cloneSyntax', () => {
  it('copies nested records and arrays into independent objects', () => {
    const source = { Type: 'Word', Parts: [{ Type: 'Lit', Value: 'a' }], Nothing: null, N: 3 };
    const copy = cloneSyntax(source);
    expect(copy).toEqual(source);
    expect(copy).not.toBe(source);
    expect(copy.Parts).not.toBe(source.Parts);
    expect(copy.Parts[0]).not.toBe(source.Parts[0]);
  });

  it('copies byte buffers so editing the copy leaves the original bytes unchanged', () => {
    const source = { Bytes: new Uint8Array([1, 2, 3]) };
    const copy = cloneSyntax(source);
    copy.Bytes[0] = 9;
    expect(Array.from(source.Bytes)).toEqual([1, 2, 3]);
    expect(copy.Bytes).toBeInstanceOf(Uint8Array);
  });

  it('keeps a record reachable twice as one shared copy and keeps cycles', () => {
    const shared = { Value: 'x' };
    const source: Record<string, unknown> = { A: shared, B: shared };
    source.Self = source;
    const copy = cloneSyntax(source) as typeof source & { A: object; B: object };
    expect(copy.A).toBe(copy.B);
    expect(copy.A).not.toBe(shared);
    expect(copy.Self).toBe(copy);
  });

  it('keeps array holes and length, and a key named __proto__ as an own property', () => {
    const sparse = [1, , 3];
    const copy = cloneSyntax(sparse);
    expect(copy).toHaveLength(3);
    expect(1 in copy).toBe(false);
    const hostile = JSON.parse('{"__proto__": {"polluted": true}}') as object;
    const hostileCopy = cloneSyntax(hostile);
    expect(Object.keys(hostileCopy)).toEqual(['__proto__']);
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
    expect(Object.getPrototypeOf(hostileCopy)).toBe(Object.prototype);
  });

  it('refuses a function the way structuredClone does', () => {
    expect(() => cloneSyntax({ f: () => 1 })).toThrow(/could not be cloned/u);
    expect(() => structuredClone({ f: () => 1 })).toThrow(/could not be cloned/u);
  });

  it('refuses a symbol value the way structuredClone does (symbol-valued record field)', () => {
    expect(() => cloneSyntax({ s: Symbol('x') })).toThrow(/could not be cloned/u);
    expect(() => structuredClone({ s: Symbol('x') })).toThrow(/could not be cloned/u);
    expect(() => cloneSyntax(Symbol('x'))).toThrow(/could not be cloned/u);
  });

  it('copies a Buffer into fresh memory instead of sharing the original (Buffer aliasing)', () => {
    const buffer = Buffer.from([1, 2, 3]);
    const copy = cloneSyntax({ Bytes: buffer }).Bytes;
    copy[0] = 9;
    expect(Array.from(buffer)).toEqual([1, 2, 3]);
    expect(Array.from(copy)).toEqual([9, 2, 3]);
    expect(copy.buffer).not.toBe(buffer.buffer);
  });

  it('copies an offset Uint8Array view as its own bytes without touching the original', () => {
    const backing = new Uint8Array([0, 1, 2, 3, 4, 5]);
    const view = backing.subarray(2, 5);
    const copy = cloneSyntax({ Bytes: view }).Bytes;
    expect(Array.from(copy)).toEqual([2, 3, 4]);
    copy[0] = 99;
    expect(Array.from(backing)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(copy.buffer).not.toBe(backing.buffer);
  });

  it('copies a 200,000-level chain without overflowing the stack', () => {
    let chain: { Type: string; X?: unknown } = { Type: 'Leaf' };
    for (let level = 0; level < 200_000; level++) chain = { Type: 'BinaryCmd', X: chain };
    const copy = cloneSyntax(chain);
    let depth = 0;
    let node: { X?: unknown } = copy;
    while (node.X !== undefined) {
      depth++;
      node = node.X as { X?: unknown };
    }
    expect(depth).toBe(200_000);
  });

  it('copies a real syntax record exactly as structuredClone does', () => {
    const record: SyntaxNode = parseWithPositionsSync('a && b | c; echo "$x"\n').File;
    expect(cloneSyntax(record)).toEqual(structuredClone(record));
  });
});
