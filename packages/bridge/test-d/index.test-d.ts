/**
 * Type-level coverage for the public API surface in design/PACKAGES.md
 * §`@eslint-sh/bridge`.
 */
import { expectAssignable, expectError, expectNotAssignable, expectType } from 'tsd';
import {
  parseSync,
  ShParseError,
  visitorKeys,
  walk,
  type ParseOptions,
  type ShellDialect,
  type ShFile,
  type ShNode,
} from '../src/index.js';

expectType<ShFile>(parseSync('echo hi'));
expectType<ShFile>(parseSync('echo hi', {}));
expectType<ShFile>(parseSync('echo hi', { dialect: 'bash' }));
expectType<ShFile>(parseSync('echo hi', { filename: 'a.sh' }));

expectAssignable<ShellDialect>('bash');
expectAssignable<ShellDialect>('posix');
expectAssignable<ShellDialect>('mksh');
expectAssignable<ShellDialect>('bats');
expectAssignable<ShellDialect>('zsh');
// Not a recognized ShellDialect at the type level, even though the runtime
// also rejects it at the value level (criterion 5's "unknown dialect throws").
expectNotAssignable<ShellDialect>('fish');

expectAssignable<ParseOptions>({});
expectAssignable<ParseOptions>({ dialect: 'posix', filename: 'x.sh' });

const err = new ShParseError('bad', { line: 1, column: 1, filename: 'a.sh' });
expectType<string>(err.message);
expectType<number>(err.line);
expectType<number>(err.column);
expectType<string>(err.filename);
expectAssignable<Error>(err);

expectType<Readonly<Record<string, readonly string[]>>>(visitorKeys);

expectType<(node: ShNode, visit: (node: ShNode, parent: ShNode | null) => void) => void>(walk);

// The public node/position shape is readonly by contract, not convention.
const file = parseSync('echo hi');
expectError((file.stmts = []));
expectError((file.stmts[0] = file));
expectError((file.range[0] = 0));
expectError((file.loc.start.line = 2));
expectError((file.type = 'File'));
