/**
 * Compile-time half of issue #89 criteria 1 and 2: type-checks
 * `./types/create-rule.fixture.ts` with the TypeScript compiler (using this
 * test project's own `tsconfig.json` options) and requires zero diagnostics.
 *
 * The fixture's `@ts-expect-error` lines assert that a definition supplying
 * its own `meta.languages` (or `meta.language`, or `meta.docs.url`) does not
 * compile; any such line that starts compiling surfaces here as TS2578
 * ("Unused '@ts-expect-error' directive"). Its unmarked lines assert that a
 * well-formed rule compiles, is assignable to `RuleDefinition`, and sees
 * `ShellSourceCode` / `ShellNode` without casts.
 *
 * @see https://www.typescriptlang.org/docs/handbook/release-notes/typescript-3-9.html#-ts-expect-error-comments
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const testDir = dirname(fileURLToPath(import.meta.url));
const fixturePath = join(testDir, 'types', 'create-rule.fixture.ts');

/** Compiler options from the test project's tsconfig, so the fixture is checked as tests are written. */
function readTestCompilerOptions(): ts.CompilerOptions {
  const configPath = join(testDir, 'tsconfig.json');
  const read = ts.readConfigFile(configPath, (path) => ts.sys.readFile(path));
  if (read.error) {
    throw new Error(ts.flattenDiagnosticMessageText(read.error.messageText, '\n'));
  }
  const config: unknown = read.config;
  const parsed = ts.parseJsonConfigFileContent(config, ts.sys, testDir);
  // An invalid tsconfig would otherwise silently fall back to default options
  // and check the fixture under the wrong compiler settings.
  if (parsed.errors.length > 0) {
    throw new Error(
      parsed.errors
        .map((error) => ts.flattenDiagnosticMessageText(error.messageText, '\n'))
        .join('\n'),
    );
  }
  return parsed.options;
}

/** Diagnostics for the fixture, rendered as `file:line: TSxxxx message` for readable failures. */
function fixtureDiagnostics(): string[] {
  // `rootDir` only constrains emitted output; this check never emits, and the
  // fixture necessarily imports from `src/`, outside the test project's root.
  const program = ts.createProgram([fixturePath], {
    ...readTestCompilerOptions(),
    noEmit: true,
    rootDir: undefined,
  });
  return ts.getPreEmitDiagnostics(program).map((diagnostic) => {
    const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');
    if (!diagnostic.file || diagnostic.start === undefined) {
      return `TS${String(diagnostic.code)} ${message}`;
    }
    const { line } = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
    return `${diagnostic.file.fileName}:${String(line + 1)}: TS${String(diagnostic.code)} ${message}`;
  });
}

describe('createRule types (criteria 1 and 2)', () => {
  // A full type-check of the fixture's import graph: well over vitest's 5s
  // default timeout on slow CI runners.
  it(
    'rejects author-supplied meta.languages / meta.docs.url and types context.sourceCode as ShellSourceCode',
    { timeout: 60_000 },
    () => {
      expect(fixtureDiagnostics()).toEqual([]);
    },
  );
});
