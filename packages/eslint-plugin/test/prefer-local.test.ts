/**
 * `sh/prefer-local` fixtures, grouped by the acceptance criterion of issue
 * #158 each one proves (the case `name` starts with `AC<n>`).
 *
 * Every expected value is written by hand from the rule's specification and
 * the fixture text: columns are 1-based UTF-16 columns of the reported node,
 * and `output` is the fixture with `local <name>` inserted as the first
 * statement of the function body (on its own line, indented like the
 * statement it precedes, or as `local <name>; ` when that statement shares a
 * line with the opening brace). A fixture with several unscoped names
 * reports each, but one pass applies only the first fix, because the fixes
 * share an insertion point (`--fix` converges over ESLint's repeated passes).
 *
 * @see design/RULES.md — Hygiene rules, `prefer-local`
 * @see https://www.gnu.org/software/bash/manual/html_node/Shell-Functions.html
 * @see https://www.shellcheck.net/wiki/SC2155
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import shPlugin from '../src/index.js';
import { preferLocal } from '../src/rules/prefer-local.js';
import { runShellRuleTests } from './rule-tester.js';

/** Twelve names, more than ESLint's 10 fix passes, for one function. */
const names12 = ['a', 'b', 'c', 'd', 'e', 'f1', 'g', 'h', 'i', 'j', 'k', 'l'];

/** One `preferLocal` report at `line`:`column`. */
function leak(name: string, fn: string, line: number, column: number) {
  return { messageId: 'preferLocal', data: { name, function: fn }, line, column };
}

describe('sh/prefer-local', () => {
  function fixLocal(source: string) {
    return new Linter().verifyAndFix(
      source,
      {
        files: ['**/*.sh'],
        plugins: { sh: shPlugin },
        language: 'sh/sh',
        rules: { 'sh/prefer-local': 'error' },
      },
      { filename: 'script.sh' },
    );
  }

  it('keeps the inherited variable when only a Bash coprocess assigns it', () => {
    const source = 'f() { coproc { a=after; }; wait; printf "🎉 <%s>\\n" "$a"; }\na=before; f\n';
    const result = fixLocal(source);
    expect(execFileSync('bash', ['-c', result.output], { encoding: 'utf8' })).toBe('🎉 <before>\n');
    expect(result.messages).toEqual([]);
    expect(result.output).toBe(source);
  });

  it('keeps CR out of the local identifier in an executable CRLF Bash body', () => {
    const source =
      '#!/bin/bash -e\ncoproc { a=child; } #\r\nf() { #\r\n  a=inside #\r\n  printf "🎉 %s\\n" "$a" #\r\n} #\r\nf #\r\n';
    const result = fixLocal(source);
    const dir = mkdtempSync(join(tmpdir(), 'local-crlf-'));
    const path = join(dir, 'script.sh');
    try {
      for (const script of [source, result.output]) {
        writeFileSync(path, script, { mode: 0o700 });
        const run = spawnSync(path, [], { encoding: 'utf8' });
        expect(run.status, run.stderr).toBe(0);
        expect(run.stdout).toBe('🎉 inside\n');
        expect(run.stderr).toBe('');
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    expect(result.output).toBe(source.replace('  a=inside', '  local a #\r\n  a=inside'));
    expect(result.messages).toEqual([]);
  });

  it.each([
    ['in an earlier command', 'printf "🎉 <%s>\\n" "$a"; a=changed;'],
    ['in the assignment itself', 'a="🎉 <$a>"; printf "%s\\n" "$a";'],
    ['in arithmetic', 'a=$((a + 1)); printf "🎉 <%s>\\n" "$a";'],
    ['in an append assignment', 'a+=" suffix"; printf "🎉 <%s>\\n" "$a";'],
    ['after a conditional assignment', 'if false; then a=changed; fi; printf "🎉 <%s>\\n" "$a";'],
    ['in a called nested function', 'g() { printf "🎉 <%s>\\n" "$a"; }; g; a=changed;'],
  ])('withholds the local fix when it would hide an inherited read %s', (location, commands) => {
    const initial = location === 'in arithmetic' ? '40' : 'before';
    const expected =
      location === 'in arithmetic'
        ? '41'
        : location === 'in an append assignment'
          ? 'before suffix'
          : 'before';
    const source = `coproc { a=child; }\nf() { ${commands} }\na=${initial}; f\n`;
    expect(execFileSync('bash', ['-c', source], { encoding: 'utf8' })).toBe(`🎉 <${expected}>\n`);
    const result = fixLocal(source);
    expect(execFileSync('bash', ['-c', result.output], { encoding: 'utf8' })).toBe(
      `🎉 <${expected}>\n`,
    );
    expect(result.output).toBe(source);
    expect(result.messages).toMatchObject([{ messageId: 'preferLocal' }]);
  });

  it('fixes an independent name while preserving a name read before its assignment', () => {
    const source =
      'f() { printf "🎉 <%s>\\n" "$a"; a=changed; b=first; printf "%s\\n" "$b"; }\na=before; f\n';
    const result = fixLocal(source);
    expect(execFileSync('bash', ['-c', result.output], { encoding: 'utf8' })).toBe(
      '🎉 <before>\nfirst\n',
    );
    expect(result.output).toBe(source.replace('f() { ', 'f() { local b; '));
    expect(result.messages).toMatchObject([{ messageId: 'preferLocal' }]);
  });

  runShellRuleTests('prefer-local', preferLocal, {
    valid: [
      // AC1: declared local/declare/typeset earlier in the function.
      { name: 'AC1: local declared before the assignment', code: 'f() {\n  local x\n  x=1\n}\n' },
      { name: 'AC1: local with a value, then reassigned', code: 'f() {\n  local x=1\n  x=2\n}\n' },
      { name: 'AC1: declare counts', code: 'f() {\n  declare x\n  x=1\n}\n' },
      { name: 'AC1: typeset counts', code: 'f() {\n  typeset x\n  x=1\n}\n' },
      { name: 'AC1: read target already local', code: 'f() {\n  local line\n  read line\n}\n' },
      {
        name: 'AC1: loop variable already local',
        code: 'f() {\n  local i\n  for i in 1 2; do :; done\n}\n',
      },
      { name: 'AC1: a prefix assignment only reaches the command', code: 'f() {\n  x=1 env\n}\n' },
      {
        name: 'AC1: read with only an option argument assigns REPLY',
        code: 'f() {\n  read -p prompt\n}\n',
      },
      {
        name: 'AC1: a non-static read target is not guessed at',
        code: 'f() {\n  read "$name"\n}\n',
      },
      { name: 'AC1: assignment outside any function', code: 'x=1\n' },
      {
        name: 'AC1: assignments in a subshell cannot leak',
        code: 'f() {\n  (x=1)\n  echo $(y=2)\n}\n',
      },
      { name: 'AC1: a subshell-bodied function cannot leak', code: 'f() ( x=1 )\n' },
      {
        name: 'a background assignment does not shadow an inherited variable',
        code: 'f() { a=after & wait; printf "<%s>\\n" "$a"; }\na=before; f\n',
      },
      {
        name: 'a background group assignment does not shadow an inherited variable',
        code: 'f() { { a=after; } & wait; printf "🎉 日本語 e\u0301 <%s>\\n" "$a"; }\na=before; f\n',
      },
      {
        name: 'a disowned Zsh group does not shadow an inherited variable',
        code: 'f() { { a=after; } &! wait; printf "<%s>\\n" "$a"; }\na=before; f\n',
        languageOptions: { dialect: 'zsh' },
      },

      // AC1: pipeline elements run in subshells and cannot leak.
      { name: 'AC1: read as the last pipeline element', code: 'f() {\n  echo hi | read x\n}\n' },
      {
        name: 'AC1: while-read loop fed by a pipeline',
        code: 'f() {\n  ls | while read -r line; do :; done\n}\n',
      },
      { name: 'AC1: read as the first pipeline element', code: 'f() {\n  read x | cat\n}\n' },
      {
        name: 'AC1: lastpipe does not make a non-last element leak',
        code: 'shopt -s lastpipe\nf() {\n  read x | cat\n}\n',
      },

      // AC2: exemptions.
      { name: 'AC2: assigned at top level before the function', code: 'x=0\nf() {\n  x=1\n}\n' },
      { name: 'AC2: read at top level before the function', code: 'read x\nf() {\n  x=1\n}\n' },
      {
        name: 'AC2: top-level global before a nested function',
        code: 'x=0\nf() {\n  g() {\n    x=1\n  }\n}\n',
      },
      {
        name: 'AC2: readonly exempts later assignments',
        code: 'f() {\n  readonly x=1\n  x=2\n}\n',
      },
      {
        name: 'AC2: readonly at top level before the function',
        code: 'readonly x=1\nf() {\n  x=2\n}\n',
      },
      { name: 'AC2: export', code: 'f() {\n  export x=1\n  x=2\n}\n' },
      { name: 'AC2: declare -g', code: 'f() {\n  declare -g x=1\n  x=2\n}\n' },
      { name: 'AC2: typeset -g in a cluster', code: 'f() {\n  typeset -gx x=1\n}\n' },
      { name: 'AC2: UPPER_CASE by default', code: 'f() {\n  COUNT=1\n  MY_VAR2=2\n}\n' },
      {
        name: 'AC2: allow option',
        code: 'f() {\n  result=1\n}\n',
        options: [{ allow: ['result'] }],
      },
      {
        name: 'AC2: allowPattern option',
        code: 'f() {\n  g_total=1\n}\n',
        options: [{ allowPattern: '^g_' }],
      },

      // AC4: inert under posix.
      {
        name: 'AC4: posix dialect reports nothing',
        code: 'f() {\n  x=1\n  read y\n  for i in 1; do :; done\n}\n',
        languageOptions: { dialect: 'posix' },
      },
    ],
    invalid: [
      {
        name: 'a top-level coprocess assignment does not exempt a foreground function assignment',
        code: 'coproc { a=before; }\nf() { a=middle; }\nf\n',
        output: 'coproc { a=before; }\nf() { local a; a=middle; }\nf\n',
        errors: [leak('a', 'f', 2, 7)],
      },
      {
        name: 'a top-level background assignment does not exempt a foreground function assignment',
        code: 'a=before &\nf() { a=middle; }\nf\n',
        output: 'a=before &\nf() { local a; a=middle; }\nf\n',
        errors: [leak('a', 'f', 2, 7)],
      },
      // AC1: plain assignment, read, for.
      {
        name: 'AC1: plain assignment',
        code: 'f() {\n  x=1\n}\n',
        errors: [leak('x', 'f', 2, 3)],
        output: 'f() {\n  local x\n  x=1\n}\n',
      },
      {
        name: 'AC1: append assignment is reported without a fix because it reads the inherited value',
        code: 'f() {\n  x+=1\n}\n',
        errors: [leak('x', 'f', 2, 3)],
        output: null,
      },
      {
        name: 'AC1: read target',
        code: 'f() {\n  read x\n}\n',
        errors: [leak('x', 'f', 2, 8)],
        output: 'f() {\n  local x\n  read x\n}\n',
      },
      {
        name: 'AC1: read skips options and their arguments',
        code: 'f() {\n  read -r -p "name: " first last\n}\n',
        errors: [leak('first', 'f', 2, 23), leak('last', 'f', 2, 29)],
        output: 'f() {\n  local first last\n  read -r -p "name: " first last\n}\n',
      },
      {
        name: 'AC1: read with a clustered option that takes the next word',
        code: 'f() {\n  read -rd "" buf\n}\n',
        errors: [leak('buf', 'f', 2, 15)],
        output: 'f() {\n  local buf\n  read -rd "" buf\n}\n',
      },
      {
        name: 'AC1: read -a names an array',
        code: 'f() {\n  read -ra parts\n}\n',
        errors: [leak('parts', 'f', 2, 12)],
        output: 'f() {\n  local parts\n  read -ra parts\n}\n',
      },
      {
        name: 'AC1: for loop variable',
        code: 'f() {\n  for i in 1 2; do :; done\n}\n',
        errors: [leak('i', 'f', 2, 7)],
        output: 'f() {\n  local i\n  for i in 1 2; do :; done\n}\n',
      },
      {
        name: 'AC1: assignment inside nested control flow',
        code: 'f() {\n  if true; then\n    x=1\n  fi\n}\n',
        errors: [leak('x', 'f', 3, 5)],
        output: 'f() {\n  local x\n  if true; then\n    x=1\n  fi\n}\n',
      },
      {
        name: 'AC1: only the first assignment to a name is reported',
        code: 'f() {\n  x=1\n  x=2\n}\n',
        errors: [leak('x', 'f', 2, 3)],
        output: 'f() {\n  local x\n  x=1\n  x=2\n}\n',
      },
      {
        name: 'AC1: a local declared after the assignment does not cover it',
        code: 'f() {\n  x=1\n  local x\n}\n',
        errors: [leak('x', 'f', 2, 3)],
        output: 'f() {\n  local x\n  x=1\n  local x\n}\n',
      },
      {
        name: 'AC1: declare without -g stays function-scoped and does not exempt a later name',
        code: 'f() {\n  declare x\n  y=1\n}\n',
        errors: [leak('y', 'f', 3, 3)],
        output: 'f() {\n  local y\n  declare x\n  y=1\n}\n',
      },
      {
        name: 'one declaration covers two names, each still reported',
        code: 'f() {\n  a=1\n  b=2\n}\n',
        errors: [leak('a', 'f', 2, 3), leak('b', 'f', 3, 3)],
        output: 'f() {\n  local a b\n  a=1\n  b=2\n}\n',
      },
      {
        name: 'one declaration covers twelve names, in source order, in a single pass',
        code: `f() {\n${names12.map((n) => `  ${n}=1\n`).join('')}}\n`,
        errors: names12.map((n, i) => leak(n, 'f', i + 2, 3)),
        output: `f() {\n  local ${names12.join(' ')}\n${names12.map((n) => `  ${n}=1\n`).join('')}}\n`,
      },
      {
        name: 'multibyte text before the site and between the names',
        code: '# 🎉\nf() {\n  echo "你好"\n  a=é\n  echo "名前 🎉"\n  b=1\n}\n',
        errors: [leak('a', 'f', 4, 3), leak('b', 'f', 6, 3)],
        output: '# 🎉\nf() {\n  local a b\n  echo "你好"\n  a=é\n  echo "名前 🎉"\n  b=1\n}\n',
      },
      {
        name: 'CRLF: the one declaration keeps CRLF',
        code: 'f() {\r\n  a=1\r\n  b=2\r\n}\r\n',
        errors: [leak('a', 'f', 2, 3), leak('b', 'f', 3, 3)],
        output: 'f() {\r\n  local a b #\r\n  a=1\r\n  b=2\r\n}\r\n',
      },
      {
        name: 'nested functions each get their own one declaration',
        code: 'outer() {\n  a=1\n  inner() {\n    x=1\n    y=2\n  }\n  b=2\n}\n',
        errors: [
          leak('a', 'outer', 2, 3),
          leak('x', 'inner', 4, 5),
          leak('y', 'inner', 5, 5),
          leak('b', 'outer', 7, 3),
        ],
        output:
          'outer() {\n  local a b\n  a=1\n  inner() {\n    local x y\n    x=1\n    y=2\n  }\n  b=2\n}\n',
      },
      {
        name: 'on one line the declaration is a statement ahead of the body, still one',
        code: 'f() { a=1; b=2; }\n',
        errors: [leak('a', 'f', 1, 7), leak('b', 'f', 1, 12)],
        output: 'f() { local a b; a=1; b=2; }\n',
      },
      {
        name: 'AC1: nested functions are separate scopes',
        code: 'outer() {\n  inner() {\n    y=1\n  }\n  inner\n}\n',
        errors: [leak('y', 'inner', 3, 5)],
        output: 'outer() {\n  inner() {\n    local y\n    y=1\n  }\n  inner\n}\n',
      },
      {
        name: 'AC1: the assignment is not rewritten, so a command substitution keeps its exit status',
        code: 'f() {\n  out=$(false)\n}\n',
        errors: [leak('out', 'f', 2, 3)],
        output: 'f() {\n  local out\n  out=$(false)\n}\n',
      },

      {
        name: 'AC1: shopt -s lastpipe makes the last pipeline element leak',
        code: 'shopt -s lastpipe\nf() {\n  echo hi | read x\n}\n',
        errors: [leak('x', 'f', 3, 18)],
        output: 'shopt -s lastpipe\nf() {\n  local x\n  echo hi | read x\n}\n',
      },
      {
        name: 'AC1: shopt -s lastpipe makes a while-read loop at the end of a pipeline leak',
        code: 'shopt -s lastpipe\nf() {\n  ls | while read -r line; do :; done\n}\n',
        errors: [leak('line', 'f', 3, 22)],
        output:
          'shopt -s lastpipe\nf() {\n  local line\n  ls | while read -r line; do :; done\n}\n',
      },

      // AC2: exemptions are narrow.
      {
        name: 'AC2: a top-level assignment after the function does not exempt',
        code: 'f() {\n  x=1\n}\nx=0\n',
        errors: [leak('x', 'f', 2, 3)],
        output: 'f() {\n  local x\n  x=1\n}\nx=0\n',
      },
      {
        name: 'AC2: lower_case is reported by the default pattern',
        code: 'f() {\n  Mixed=1\n}\n',
        errors: [leak('Mixed', 'f', 2, 3)],
        output: 'f() {\n  local Mixed\n  Mixed=1\n}\n',
      },
      {
        name: 'AC2: allow does not exempt other names',
        code: 'f() {\n  other=1\n}\n',
        options: [{ allow: ['result'] }],
        errors: [leak('other', 'f', 2, 3)],
        output: 'f() {\n  local other\n  other=1\n}\n',
      },
      {
        name: 'AC2: allowPattern replaces the UPPER_CASE default',
        code: 'f() {\n  COUNT=1\n}\n',
        options: [{ allowPattern: '^g_' }],
        errors: [leak('COUNT', 'f', 2, 3)],
        output: 'f() {\n  local COUNT\n  COUNT=1\n}\n',
      },

      // AC3: fix placement and multibyte text.
      {
        name: 'AC3: the declaration goes on the opening line when the body is one line',
        code: 'f() { x=$(cmd); }\n',
        errors: [leak('x', 'f', 1, 7)],
        output: 'f() { local x; x=$(cmd); }\n',
      },
      {
        name: 'AC3: the declaration goes below leading comments, indented like the statement',
        code: 'f() {\n\t# set up\n\tx=1\n}\n',
        errors: [leak('x', 'f', 3, 2)],
        output: 'f() {\n\t# set up\n\tlocal x\n\tx=1\n}\n',
      },
      {
        name: 'AC3: CRLF files keep CRLF',
        code: 'f() {\r\n  x=1\r\n}\r\n',
        errors: [leak('x', 'f', 2, 3)],
        output: 'f() {\r\n  local x #\r\n  x=1\r\n}\r\n',
      },
      {
        name: 'AC3: emoji before the report, on the same line (surrogate pair)',
        code: 'f() { echo "🎉"; tmp=1; }\n',
        errors: [leak('tmp', 'f', 1, 18)],
        output: 'f() { local tmp; echo "🎉"; tmp=1; }\n',
      },
      {
        name: 'AC3: CJK before the function shifts the byte offsets, not the fix position',
        code: 'echo 你好 🎉\nf() { x=1; }\n',
        errors: [leak('x', 'f', 2, 7)],
        output: 'echo 你好 🎉\nf() { local x; x=1; }\n',
      },
      {
        name: 'AC3: a comment with emoji and CJK above the first statement',
        code: 'f() {\n  # 🎉 你好\n  x=1\n}\n',
        errors: [leak('x', 'f', 3, 3)],
        output: 'f() {\n  # 🎉 你好\n  local x\n  x=1\n}\n',
      },
      {
        name: 'AC3: combining mark in an earlier word on the line',
        code: 'f() { echo "é"; tmp=1; }\n',
        errors: [leak('tmp', 'f', 1, 18)],
        output: 'f() { local tmp; echo "é"; tmp=1; }\n',
      },
      {
        name: 'AC3: a function whose body is not a block is reported without a fix',
        code: 'f() if true; then x=1; fi\n',
        errors: [leak('x', 'f', 1, 19)],
        output: null,
      },
    ],
  });
});
