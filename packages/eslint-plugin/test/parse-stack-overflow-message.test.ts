/**
 * Criterion 2 of https://github.com/mike-north/eslint-sh/issues/220: if a stack
 * overflow still happens on input the guards did not predict, `ShellLanguage.parse`
 * reports a fatal message that names the cause instead of V8's bare text, and what
 * happens next depends on where it overflowed. In the JavaScript that reads the
 * parser's result, only that file is lost. Inside the WASM parser, the parser can
 * crash on later files, so none reaches it again.
 *
 * The parser is mocked to throw here, with a `stack` written to match each case.
 * Every test starts from fresh modules, because the language remembers a lost
 * parser for the life of the process. `parse-stack-overflow-real.test.ts` runs a
 * real overflow.
 *
 * @see ../src/language/shell-language.ts
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** What the stubbed bridge does on the next parse; `undefined` runs the real parser. */
const injected = vi.hoisted(() => ({
  failure: undefined as Error | undefined,
  calls: 0,
}));

vi.mock('sh-ast', async (importOriginal) => {
  const real = await importOriginal<typeof import('sh-ast')>();
  return {
    ...real,
    parseWithPositionsSync: ((...args: Parameters<typeof real.parseWithPositionsSync>) => {
      injected.calls++;
      const failure = injected.failure;
      injected.failure = undefined;
      if (failure !== undefined) throw failure;
      return real.parseWithPositionsSync(...args);
    }) as typeof real.parseWithPositionsSync,
  };
});

const INSIDE_PARSER_MESSAGE =
  'Parsing error: eslint-sh parser runtime failure (not a syntax error in this file): this file nests too deeply for the shell parser, which ran out of call stack (Maximum call stack size exceeded) and cannot be reused, so eslint-sh parses no more files in this process. Reduce the nesting, for example by moving inner parts into functions or variables.';

const AFTER_PARSER_MESSAGE =
  'Parsing error: eslint-sh parser runtime failure (not a syntax error in this file): this file nests too deeply for eslint-sh to read its parse: it ran out of call stack (Maximum call stack size exceeded). Reduce the nesting, for example by moving inner parts into functions or variables.';

const NEXT_FILE_MESSAGE =
  'Parsing error: eslint-sh parser runtime failure (not a syntax error in this file): this file was not parsed, because the shell parser ran out of call stack on deep.sh earlier in this process and cannot be reused. Reduce the nesting in that file or exclude it, then run eslint again.';

/** A `RangeError` as V8 reports a stack overflow, with `frames` as its trace. */
function overflow(frames: readonly string[]): RangeError {
  const error = new RangeError('Maximum call stack size exceeded');
  error.stack = [`RangeError: ${error.message}`, ...frames].join('\n');
  return error;
}

const WASM_FRAMES = [
  '    at wasm://wasm/0245e36a:wasm-function[2241]:0x1f3c4d',
  '    at wasm://wasm/0245e36a:wasm-function[2242]:0x1f4000',
];
// The bridge's own file is named `wasm-instance.js`: that alone is not the parser.
const JS_FRAMES = [
  '    at decodeNode (file:///x/node_modules/sh-ast/dist/wire.js:10:5)',
  '    at callSyntax (file:///x/node_modules/sh-ast/dist/wasm-instance.js:88:3)',
];

/** A rule set that always finds something in `eval x`, to show a file was really linted. */
const NO_EVAL = { 'sh/no-eval': 'error' };

/** Fresh language module state, and a linter over it. */
async function freshLinter() {
  vi.resetModules();
  const { verifyShell } = await import('./helpers.js');
  return (code: string, filename: string) =>
    verifyShell(code, { filename, rules: NO_EVAL }).map(
      ({ fatal, message, line, column, ruleId }) => ({ fatal, message, line, column, ruleId }),
    );
}

beforeEach(() => {
  injected.failure = undefined;
  injected.calls = 0;
});

describe('a stack overflow inside the parser costs the process its parser', () => {
  it('reports the cause at 1:1, and later files never reach the parser', async () => {
    const lint = await freshLinter();
    injected.failure = overflow(WASM_FRAMES);
    expect(lint('echo ok\n', 'deep.sh')).toEqual([
      { fatal: true, message: INSIDE_PARSER_MESSAGE, line: 1, column: 1, ruleId: null },
    ]);
    expect(injected.calls).toBe(1);

    expect(lint('eval x\n', 'next.sh')).toEqual([
      { fatal: true, message: NEXT_FILE_MESSAGE, line: 1, column: 1, ruleId: null },
    ]);
    expect(injected.calls).toBe(1);
  });

  it('fails closed when the trace says nothing, as with `Error.stackTraceLimit = 0`', async () => {
    const lint = await freshLinter();
    injected.failure = overflow([]);
    expect(lint('echo ok\n', 'deep.sh').map(({ message }) => message)).toEqual([
      INSIDE_PARSER_MESSAGE,
    ]);
    expect(lint('eval x\n', 'next.sh').map(({ message }) => message)).toEqual([NEXT_FILE_MESSAGE]);
  });

  it('a file the guard refuses still gets its own message afterwards', async () => {
    const lint = await freshLinter();
    injected.failure = overflow(WASM_FRAMES);
    lint('echo ok\n', 'deep.sh');
    const [message] = lint(`${'time '.repeat(600)}a\n`, 'chain.sh');
    expect(message.message).toContain('one chain passes 500 links');
  });
});

describe('a stack overflow after the parser returned costs only that file', () => {
  it('reports the cause at 1:1, and the next file is parsed and linted', async () => {
    const lint = await freshLinter();
    injected.failure = overflow(JS_FRAMES);
    expect(lint('echo ok\n', 'deep.sh')).toEqual([
      { fatal: true, message: AFTER_PARSER_MESSAGE, line: 1, column: 1, ruleId: null },
    ]);
    expect(lint('eval x\n', 'next.sh').map(({ ruleId, fatal }) => ({ ruleId, fatal }))).toEqual([
      { ruleId: 'sh/no-eval', fatal: undefined },
    ]);
    expect(injected.calls).toBe(2);
  });
});

describe('what is not a stack overflow', () => {
  it('negative: another RangeError keeps its own message and retires nothing', async () => {
    const lint = await freshLinter();
    injected.failure = new RangeError('Invalid array length');
    expect(lint('echo ok\n', 'a.sh').map(({ message }) => message)).toEqual([
      'Parsing error: eslint-sh parser runtime failure (not a syntax error in this file): Invalid array length',
    ]);
    expect(lint('eval x\n', 'b.sh').map(({ ruleId }) => ruleId)).toEqual(['sh/no-eval']);
  });

  it('negative: an ordinary file reaches the real parser and lints without a fatal message', async () => {
    const lint = await freshLinter();
    expect(lint('echo ok\n', 'x.sh')).toEqual([]);
    expect(injected.calls).toBe(1);
  });

  it("sh-ast's own depth guard gets the nesting message at 1:1, with no runtime-failure marker", async () => {
    const lint = await freshLinter();
    const { ShParseMaxDepthError } = await import('sh-ast');
    injected.failure = new ShParseMaxDepthError(150, 151);
    expect(lint('echo ok\n', 'a.sh')).toEqual([
      {
        fatal: true,
        message:
          "Parsing error: This file nests too deeply for the shell parser: its estimated nesting depth passes 150 here. eslint-sh refuses to parse it rather than risk exhausting the parser's call stack. Reduce the nesting, for example by moving inner parts into functions or variables.",
        line: 1,
        column: 1,
        ruleId: null,
      },
    ]);
    expect(lint('eval x\n', 'b.sh').map(({ ruleId }) => ruleId)).toEqual(['sh/no-eval']);
  });

  it('input the guard refuses never reaches the parser', async () => {
    const lint = await freshLinter();
    const deep = `echo \${#x}${'$('.repeat(400)}x${')'.repeat(400)}\n`;
    const messages = lint(deep, 'x.sh');
    expect(messages).toHaveLength(1);
    expect(messages[0]?.message).toContain('nests too deeply for the shell parser');
    expect(injected.calls).toBe(0);
  });
});
