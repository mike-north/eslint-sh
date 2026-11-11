/** Candidate receipts prevent an installed registry copy or stale build from being counted as local acceptance. */
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  assertCandidatePackage,
  readCandidateReceipt,
  resolveCandidatePackage,
} from './candidate/receipt.js';

/** Isolated files provide independent expected bytes without using the production receipt reader. */
const temporaryRoots: string[] = [];

/** Hashing fixture bytes directly establishes the expected artifact independently of package resolution. */
function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** A minimal published candidate includes runtime, declarations, generated relationships, and both WASM assets. */
function fixture(owner: 'sh-ast' | 'sh-analysis' = 'sh-ast') {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'eslint-sh-receipt-')));
  temporaryRoots.push(root);
  const packageDir = join(root, 'candidate');
  const contents: Record<string, string> =
    owner === 'sh-analysis'
      ? {
          'package.json': JSON.stringify({
            name: owner,
            version: '0.1.0',
            main: './dist/index.js',
          }),
          'dist/index.js': 'export const analysis = true;',
          'dist/index.d.ts': 'export declare const analysis: true;',
        }
      : {
          'package.json': JSON.stringify({
            name: 'sh-ast',
            version: '0.3.1',
            main: './dist/index.js',
          }),
          'dist/index.js': 'export const candidate = true;',
          'dist/sh-ast.d.ts': 'export declare const candidate: true;',
          'generated/visitor-keys.js': 'export const visitorKeys = {};',
          'shim/sh-ast.wasm': 'independent wasm fixture',
          'shim/wasm_exec.js': 'independent runtime fixture',
        };
  for (const [name, value] of Object.entries(contents)) {
    const path = join(packageDir, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, value);
  }
  const tarballPath = join(root, 'candidate.tgz');
  writeFileSync(tarballPath, 'independent tarball fixture');
  const receipt = {
    schemaVersion: 1,
    packageDir,
    tarballPath,
    tarballSha256: digest('independent tarball fixture'),
    sourceCommit: '1'.repeat(40),
    sourcePatchSha256: digest(''),
    sourceUntrackedFiles: {},
    files: Object.fromEntries(
      Object.entries(contents).map(([name, value]) => [name, digest(value)]),
    ),
  };
  const receiptPath = join(root, 'receipt.json');
  writeFileSync(receiptPath, JSON.stringify(receipt));
  return { root, packageDir, receiptPath, receipt };
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe('candidate receipt boundary', () => {
  it('resolves the parser from the actual nested plugin importer', () => {
    const top = fixture();
    const nested = fixture();
    const project = join(top.root, 'project');
    const plugin = join(project, 'node_modules', 'plugin');
    mkdirSync(join(plugin, 'node_modules'), { recursive: true });
    symlinkSync(top.packageDir, join(project, 'node_modules', 'sh-ast'));
    symlinkSync(nested.packageDir, join(plugin, 'node_modules', 'sh-ast'));
    expect(resolveCandidatePackage(join(plugin, 'dist', 'index.js'))).toBe(nested.packageDir);
  });

  it('requires explicit receipt configuration instead of accepting registry fallback', () => {
    expect(() => readCandidateReceipt(undefined)).toThrow('SH_AST_CANDIDATE_RECEIPT');
  });

  it('accepts independently hashed exact candidate bytes', () => {
    const data = fixture();
    const receipt = readCandidateReceipt(data.receiptPath);
    expect(assertCandidatePackage(receipt, data.packageDir, true)).toBe(data.packageDir);
  });

  it('rejects a different linked location even if its bytes match', () => {
    const first = fixture();
    const second = fixture();
    expect(() =>
      assertCandidatePackage(readCandidateReceipt(first.receiptPath), second.packageDir, true),
    ).toThrow('linked candidate path');
  });

  it('allows an installed copy only when every expected build file matches', () => {
    const first = fixture();
    const installed = fixture();
    const receipt = readCandidateReceipt(first.receiptPath);
    expect(assertCandidatePackage(receipt, installed.packageDir, false)).toBe(installed.packageDir);
    writeFileSync(join(installed.packageDir, 'shim/sh-ast.wasm'), 'stale build');
    expect(() => assertCandidatePackage(receipt, installed.packageDir, false)).toThrow(
      'shim/sh-ast.wasm',
    );
  });

  it('rejects incomplete receipts, changed tarballs, and extra runtime files', () => {
    const data = fixture();
    const incomplete = {
      ...data.receipt,
      files: { 'package.json': data.receipt.files['package.json'] },
    };
    writeFileSync(data.receiptPath, JSON.stringify(incomplete));
    expect(() => readCandidateReceipt(data.receiptPath)).toThrow('dist/index.js');
    writeFileSync(data.receiptPath, JSON.stringify(data.receipt));
    writeFileSync(data.receipt.tarballPath, 'wrong tarball');
    expect(() => readCandidateReceipt(data.receiptPath)).toThrow('tarball');
    writeFileSync(data.receipt.tarballPath, 'independent tarball fixture');
    const receipt = readCandidateReceipt(data.receiptPath);
    writeFileSync(join(data.packageDir, 'dist/stale.js'), 'stale');
    expect(() => assertCandidatePackage(receipt, data.packageDir, true)).toThrow('inventory');
  });

  it.each(['../outside.js', '/absolute.js', 'dist/../../outside.js'])(
    'rejects unsafe receipt file path %s',
    (name) => {
      const data = fixture();
      writeFileSync(
        data.receiptPath,
        JSON.stringify({ ...data.receipt, files: { ...data.receipt.files, [name]: digest('x') } }),
      );
      expect(() => readCandidateReceipt(data.receiptPath)).toThrow('relative');
    },
  );

  it('rejects malformed source identity and digest formats', () => {
    const data = fixture();
    writeFileSync(data.receiptPath, JSON.stringify({ ...data.receipt, sourceCommit: 'unknown' }));
    expect(() => readCandidateReceipt(data.receiptPath)).toThrow('sourceCommit');
    writeFileSync(data.receiptPath, JSON.stringify({ ...data.receipt, tarballSha256: 'trust me' }));
    expect(() => readCandidateReceipt(data.receiptPath)).toThrow('tarballSha256');
  });

  it('does not infer a receipt from a package version', () => {
    const data = fixture();
    writeFileSync(data.receiptPath, readFileSync(join(data.packageDir, 'package.json')));
    expect(() => readCandidateReceipt(data.receiptPath)).toThrow('schemaVersion');
  });
});

/** Analysis has no Go/WASM assets, but its installed bytes are an equally explicit acceptance input. */
it('binds an analysis receipt to analysis assets and rejects a syntax package substituted for it', () => {
  const analysis = fixture('sh-analysis');
  const receipt = readCandidateReceipt(analysis.receiptPath, 'sh-analysis');
  expect(assertCandidatePackage(receipt, analysis.packageDir, false)).toBe(analysis.packageDir);
  const syntax = fixture();
  expect(() => assertCandidatePackage(receipt, syntax.packageDir, false)).toThrow();
  writeFileSync(join(analysis.packageDir, 'dist/index.js'), 'stale analysis');
  expect(() => assertCandidatePackage(receipt, analysis.packageDir, false)).toThrow(
    'dist/index.js',
  );
});

it('resolves import-only analysis from the real nested importer rather than the probe cwd', () => {
  const top = fixture('sh-analysis');
  const nested = fixture('sh-analysis');
  const project = join(top.root, 'project');
  const plugin = join(project, 'node_modules', 'plugin');
  mkdirSync(join(plugin, 'node_modules'), { recursive: true });
  symlinkSync(top.packageDir, join(project, 'node_modules', 'sh-analysis'));
  symlinkSync(nested.packageDir, join(plugin, 'node_modules', 'sh-analysis'));
  writeFileSync(
    join(nested.packageDir, 'package.json'),
    JSON.stringify({ name: 'sh-analysis', exports: { '.': { import: './dist/index.js' } } }),
  );
  expect(resolveCandidatePackage(join(plugin, 'dist', 'index.js'), 'sh-analysis')).toBe(
    nested.packageDir,
  );
});
