/**
 * Compile-time contract checks: type-checks a `test/types/*.fixture.ts` file
 * with the TypeScript compiler, under this test project's own `tsconfig.json`
 * options, and returns its diagnostics. A contract test asserts the list is
 * empty.
 *
 * A fixture marks each line that MUST fail to compile with
 * `@ts-expect-error`; if a type change lets such a line compile, TypeScript
 * reports the directive as unused (TS2578). Every unmarked line MUST compile.
 *
 * @see https://www.typescriptlang.org/docs/handbook/release-notes/typescript-3-9.html#-ts-expect-error-comments
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const testDir = dirname(fileURLToPath(import.meta.url));

/** Compiler options from the test project's tsconfig, so a fixture is checked as tests are written. */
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

/**
 * The compiled program for the fixture `test/types/<fixtureName>`, under the
 * test project's compiler options. For a test that inspects types with the
 * checker rather than only asserting that the fixture compiles.
 *
 * @internal
 */
export function typeFixtureProgram(fixtureName: string): ts.Program {
  const fixturePath = join(testDir, 'types', fixtureName);
  // `rootDir` only constrains emitted output; this check never emits, and a
  // fixture necessarily imports from `src/`, outside the test project's root.
  return ts.createProgram([fixturePath], {
    ...readTestCompilerOptions(),
    noEmit: true,
    rootDir: undefined,
  });
}

/**
 * Diagnostics for the fixture `test/types/<fixtureName>`, rendered as
 * `file:line: TSxxxx message` for readable failures.
 *
 * @internal
 */
export function typeFixtureDiagnostics(fixtureName: string): string[] {
  const program = typeFixtureProgram(fixtureName);
  return ts.getPreEmitDiagnostics(program).map((diagnostic) => {
    const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');
    if (!diagnostic.file || diagnostic.start === undefined) {
      return `TS${String(diagnostic.code)} ${message}`;
    }
    const { line } = diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);
    return `${diagnostic.file.fileName}:${String(line + 1)}: TS${String(diagnostic.code)} ${message}`;
  });
}
