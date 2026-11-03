/**
 * `ShellSourceCode` rule-author helpers (issue #90): `resolveWordText`,
 * `getCommandName`, `resolveInvokedCommand`, and the `dialect` /
 * `shellVersion` accessors. Every case runs through a real ESLint `Linter`
 * with an in-test rule that reads `context.sourceCode`, so the helpers are
 * exercised on the exact objects a custom rule receives.
 *
 * Expected values are derived by hand from the shell quoting rules below,
 * never captured from output:
 *
 * - Single quotes preserve every character literally; double quotes
 *   preserve every character except `$`, backquote, and `\`; adjacent
 *   quoted and unquoted parts concatenate into one word (Bash §3.1.2).
 * - A word containing parameter expansion or command substitution has a
 *   run-time value (Bash §3.5.3, §3.5.4).
 * - Tilde expansion applies to a word-initial `~`, and in assignment values
 *   also after an unquoted `:` (Bash §3.5.2).
 *
 * @see https://github.com/mike-north/eslint-sh/issues/90
 * @see design/PACKAGES.md — "`ShellSourceCode` public surface for rule authors"
 * @see design/RULES.md — `no-dynamic-invocation` edge-case fixtures
 * @see https://www.gnu.org/software/bash/manual/html_node/Quoting.html
 * @see https://www.gnu.org/software/bash/manual/html_node/Tilde-Expansion.html
 */
import { readFileSync } from 'node:fs';
import type { Rule } from 'eslint';
import { DEFAULT_TRANSPARENT_WRAPPERS, enumerateCommands, resolveArgv0 } from 'sh-ast/analyze';
import type { WrapperSpec } from 'sh-ast/analyze';
import { LangBash, parseSync } from 'sh-ast';
import { describe, expect, it } from 'vitest';
import type { ShellNode, ShellSourceCode } from '../src/index.js';
import { verifyShell } from './helpers.js';

/** Runs `observe` for every node of `nodeType` in `code`, in traversal order, through a real lint. */
function observe<T>(
  code: string,
  nodeType: string,
  read: (sourceCode: ShellSourceCode, node: ShellNode) => T,
  languageOptions?: Record<string, unknown>,
): T[] {
  const results: T[] = [];
  const probe: Rule.RuleModule = {
    meta: { type: 'problem', schema: [] },
    create(context) {
      const sourceCode = context.sourceCode as unknown as ShellSourceCode;
      return {
        [nodeType](node: Rule.Node) {
          results.push(read(sourceCode, node as unknown as ShellNode));
        },
      };
    },
  };
  const messages = verifyShell(code, {
    plugins: { probe: { rules: { probe } } },
    rules: { 'probe/probe': 'error' },
    ...(languageOptions ? { languageOptions } : {}),
  });
  expect(messages.filter((m) => m.fatal)).toEqual([]);
  return results;
}

/** The argv words of a lint `CallExpr` that has at least one word. */
function argsOf(callExpr: ShellNode): readonly [ShellNode, ...ShellNode[]] {
  return (callExpr as unknown as { args: readonly [ShellNode, ...ShellNode[]] }).args;
}

/**
 * `resolveWordText` applied to the command word of the outermost command in
 * `code`. The outer `CallExpr` is entered before any `CallExpr` nested in one
 * of its words (e.g. inside `$(…)`), so it is the first observation.
 */
function commandWordText(code: string): string | null | undefined {
  return observe(code, 'CallExpr', (sourceCode, call) => {
    const [argv0] = argsOf(call);
    return sourceCode.resolveWordText(argv0);
  })[0];
}

/** `getCommandName` for the outermost command in `code`. */
function commandName(code: string): string | null | undefined {
  return observe(code, 'CallExpr', (sourceCode, call) => sourceCode.getCommandName(call))[0];
}

/** `resolveInvokedCommand` for the outermost command in `code`. */
function invokedCommand(
  code: string,
  transparentWrappers?: readonly WrapperSpec[],
): string | null | undefined {
  return observe(code, 'CallExpr', (sourceCode, call) =>
    sourceCode.resolveInvokedCommand(
      call,
      transparentWrappers === undefined ? undefined : { transparentWrappers },
    ),
  )[0];
}

/** A lint-shaped node with no parsed syntax behind it. */
const fabricated: ShellNode = {
  type: 'CallExpr',
  range: [0, 0],
  loc: { start: { line: 1, column: 1 }, end: { line: 1, column: 1 } },
  args: [],
};

describe('criterion 1: resolveWordText returns literal text only for static words', () => {
  it.each([
    ['jq', 'bare literal'],
    ["'jq'", 'single-quoted'],
    ['"jq"', 'double-quoted with no expansion'],
    ["j'q'", 'unquoted and single-quoted parts concatenated'],
  ])('resolves %s (%s) to "jq"', (word) => {
    expect(commandWordText(`${word} .\n`)).toBe('jq');
  });

  it.each([
    ['"$x"', 'parameter expansion inside double quotes'],
    ['$(echo jq)', 'command substitution'],
    ['j$x', 'literal concatenated with a parameter expansion'],
  ])('returns null for %s (%s)', (word) => {
    expect(commandWordText(`${word} .\n`)).toBeNull();
  });

  it('resolves argument words, not only the command word', () => {
    const texts = observe('echo \'a b\' "$x" c"d"\n', 'CallExpr', (sourceCode, call) =>
      argsOf(call).map((word) => sourceCode.resolveWordText(word)),
    );
    expect(texts).toEqual([['echo', 'a b', null, 'cd']]);
  });

  it('treats a `~` after `:` as literal in a command argument but as an expansion in an assignment value', () => {
    // Bash §3.5.2: only assignment values tilde-expand after an unquoted `:`.
    expect(commandWordText('a:~b\n')).toBe('a:~b');
    const values = observe('X=a:~b\n', 'Assign', (sourceCode, assign) =>
      sourceCode.resolveWordText((assign as unknown as { value: ShellNode }).value),
    );
    expect(values).toEqual([null]);
  });

  it('throws on a node that is not a parsed Word', () => {
    expect(() =>
      observe('jq\n', 'File', (sourceCode) => sourceCode.resolveWordText(fabricated)),
    ).toThrow(TypeError);
  });
});

describe('criterion 2: getCommandName returns argv0 without following wrappers', () => {
  it('returns the static command word', () => {
    expect(commandName('jq .\n')).toBe('jq');
  });

  it('does not follow a transparent wrapper', () => {
    expect(commandName('sudo rm x\n')).toBe('sudo');
    expect(commandName('time ls\n')).toBe('ls');
  });

  it('returns null when the command word is dynamic', () => {
    expect(commandName('"$cmd" x\n')).toBeNull();
    expect(commandName('${tool} x\n')).toBeNull();
    expect(commandName('$(pick-tool) x\n')).toBeNull();
    expect(commandName('"${cmd[@]}"\n')).toBeNull();
  });

  it('skips leading assignments, which are not part of argv', () => {
    expect(commandName('FOO=1 jq .\n')).toBe('jq');
  });

  it('returns null for an assignment-only statement, which runs no command', () => {
    expect(commandName('FOO=1\n')).toBeNull();
  });

  it('agrees with resolveWordText on the same command word', () => {
    const pairs = observe('j\'q\' . ; a:~b ; "$x"\n', 'CallExpr', (sourceCode, call) => [
      sourceCode.getCommandName(call),
      sourceCode.resolveWordText(argsOf(call)[0]),
    ]);
    expect(pairs).toEqual([
      ['jq', 'jq'],
      ['a:~b', 'a:~b'],
      [null, null],
    ]);
  });

  it('throws on a node that is not a parsed CallExpr', () => {
    expect(() =>
      observe('jq\n', 'File', (sourceCode) => sourceCode.getCommandName(fabricated)),
    ).toThrow(TypeError);
  });
});

describe('criterion 3: resolveInvokedCommand follows transparent wrappers via resolveArgv0', () => {
  it('`time ls` resolves to "ls"', () => {
    expect(invokedCommand('time ls\n')).toBe('ls');
  });

  it('`sudo -u x "$prog"` resolves to null (a dynamic target is never guessed through)', () => {
    expect(invokedCommand('sudo -u x "$prog"\n')).toBeNull();
  });

  it('`exec "$@"` resolves to null', () => {
    expect(invokedCommand('exec "$@"\n')).toBeNull();
  });

  it('follows the default wrappers to a static command', () => {
    expect(invokedCommand('nohup env A=1 command rm x\n')).toBe('rm');
    expect(invokedCommand('jq .\n')).toBe('jq');
  });

  it('returns null for an unrecognized wrapper flag', () => {
    // `-D` is not a flag the default `sudo` entry models.
    expect(invokedCommand('sudo -D /tmp rm x\n')).toBeNull();
  });

  it('returns null for an assignment-only statement', () => {
    expect(invokedCommand('FOO=1\n')).toBeNull();
  });

  describe('a caller-supplied wrapper list is honored', () => {
    // `with-retry <attempts> <command…>`: one positional operand precedes the command.
    const withRetry: WrapperSpec = { names: ['with-retry'], positionalOperandsBeforeCommand: 1 };

    it('treats `with-retry` as an ordinary command under the defaults', () => {
      expect(invokedCommand('with-retry 3 curl x\n')).toBe('with-retry');
    });

    it('follows `with-retry` once it is added to the defaults', () => {
      expect(
        invokedCommand('with-retry 3 curl x\n', [...DEFAULT_TRANSPARENT_WRAPPERS, withRetry]),
      ).toBe('curl');
      expect(
        invokedCommand('with-retry 3 "$tool" x\n', [...DEFAULT_TRANSPARENT_WRAPPERS, withRetry]),
      ).toBeNull();
    });

    it('replaces the defaults rather than merging with them', () => {
      expect(invokedCommand('sudo rm x\n', [withRetry])).toBe('sudo');
    });
  });

  it('throws on a node that is not a parsed CallExpr', () => {
    expect(() =>
      observe('jq\n', 'File', (sourceCode) => sourceCode.resolveInvokedCommand(fabricated)),
    ).toThrow(TypeError);
  });
});

describe('criterion 4: dialect and shellVersion mirror the normalized language options', () => {
  const readOptions = (sourceCode: ShellSourceCode): [string, string | undefined] => [
    sourceCode.dialect,
    sourceCode.shellVersion,
  ];

  it('reports a bash file and its configured shellVersion', () => {
    expect(
      observe('echo hi\n', 'File', readOptions, { dialect: 'bash', shellVersion: '3.2' }),
    ).toEqual([['bash', '3.2']]);
  });

  it('reports a posix file with no shellVersion configured', () => {
    expect(observe('echo hi\n', 'File', readOptions, { dialect: 'posix' })).toEqual([
      ['posix', undefined],
    ]);
  });

  it('reports the default dialect when the config does not set one', () => {
    expect(observe('echo hi\n', 'File', readOptions)).toEqual([['bash', undefined]]);
  });
});

describe('criterion 5: every helper delegates to sh-ast/analyze', () => {
  const source = readFileSync(
    new URL('../src/language/shell-source-code.ts', import.meta.url),
    'utf8',
  );

  it.each(['resolveWordText', 'getCommandName', 'resolveInvokedCommand'])(
    '%s documents its sh-ast/analyze delegation',
    (member) => {
      const doc = new RegExp(String.raw`/\*\*((?:(?!\*/)[\s\S])*)\*/\s*${member}\(`, 'u').exec(
        source,
      );
      expect(doc?.[1]).toContain('sh-ast/analyze');
    },
  );

  it('answers exactly as sh-ast/analyze does for the same syntax', () => {
    const code =
      'jq . ; sudo -u x "$p" ; nohup rm x ; "$c" ; exec "$@" ; time ls ; env -S \'rm -rf /\'\n';
    const viaHelpers = observe(code, 'CallExpr', (sourceCode, call) => [
      sourceCode.getCommandName(call),
      sourceCode.resolveInvokedCommand(call),
    ]);
    const viaAnalysis = enumerateCommands(parseSync(code, { Variant: LangBash })).map((site) => {
      const { effective } = resolveArgv0(site);
      return [site.argv0.static ? site.argv0.text : null, effective.static ? effective.text : null];
    });
    expect(viaHelpers).toEqual(viaAnalysis);
    // Spot-check the shared answers so a regression in both cannot pass silently.
    expect(viaHelpers).toEqual([
      ['jq', 'jq'],
      ['sudo', null],
      ['nohup', 'rm'],
      [null, null],
      ['exec', null],
      ['ls', 'ls'],
      ['env', null],
    ]);
  });
});

describe('criterion 6: resolveWordText round-trips multibyte text', () => {
  it.each([
    ["'🎉'", '🎉', 'emoji (a UTF-16 surrogate pair) in single quotes'],
    ['"日本語"', '日本語', 'CJK in double quotes'],
    ['café', 'café', 'a combining acute accent (e + U+0301), unquoted'],
    ['j\'🎉\'"語"q', 'j🎉語q', 'emoji and CJK parts concatenated'],
    ["'👩‍👩‍👧'", '👩‍👩‍👧', 'a ZWJ emoji sequence'],
  ])('resolves %s to its literal text (%s)', (word, expected) => {
    expect(commandWordText(`${word} x\n`)).toBe(expected);
  });

  it('returns null for multibyte text joined with an expansion', () => {
    expect(commandWordText('"🎉$x" y\n')).toBeNull();
  });

  it('resolves a word that follows multibyte content on the same line', () => {
    const texts = observe('echo "你好 🎉" && jq .\n', 'CallExpr', (sourceCode, call) =>
      sourceCode.resolveWordText(argsOf(call)[0]),
    );
    expect(texts).toEqual(['echo', 'jq']);
  });
});
