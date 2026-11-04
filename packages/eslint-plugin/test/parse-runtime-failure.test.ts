/**
 * A parser runtime or bridge failure is not a syntax error (issue #195): its
 * message says so and carries no source position, while a real syntax error
 * keeps its message and location. The failure is injected by replacing the
 * bridge's parse entry point, because a real abort cannot be provoked on demand.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyShell } from './helpers.js';

/** What the stubbed bridge does on the next parse; `undefined` runs the real parser. */
const injected = vi.hoisted(() => ({ failure: undefined as Error | undefined }));

vi.mock('sh-ast', async (importOriginal) => {
  const real = await importOriginal<typeof import('sh-ast')>();
  return {
    ...real,
    parseWithPositionsSync: ((...args: Parameters<typeof real.parseWithPositionsSync>) => {
      if (injected.failure !== undefined) throw injected.failure;
      return real.parseWithPositionsSync(...args);
    }) as typeof real.parseWithPositionsSync,
  };
});

describe('parser runtime failures are not reported as syntax errors (issue #195)', () => {
  beforeEach(() => {
    injected.failure = undefined;
  });

  it('names an injected bridge failure as a runtime failure, at line 1 column 1', () => {
    injected.failure = new RangeError('memory access out of bounds');
    const [message, ...rest] = verifyShell('echo ok\n', { filename: 'a.sh' });

    expect(rest).toEqual([]);
    expect(message.fatal).toBe(true);
    expect(message.line).toBe(1);
    expect(message.column).toBe(1);
    // ESLint adds its own "Parsing error: " in front of the language's text.
    expect(message.message).toBe(
      'Parsing error: eslint-sh parser runtime failure (not a syntax error in this file): memory access out of bounds',
    );
  });

  it('keeps the syntax-error message and position for a real syntax error', () => {
    const [message] = verifyShell('if true; then\n', { filename: 'b.sh' });

    expect(message.fatal).toBe(true);
    expect(message.line).toBe(1);
    expect(message.column).toBe(10);
    expect(message.message).not.toContain('runtime failure');
    expect(message.message).toContain('must be followed by a statement list');
  });
});
