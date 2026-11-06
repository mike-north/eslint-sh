/**
 * Candidate receipts bind consumer evidence to built bytes rather than a package version.
 * This test-only boundary validates provenance labels, transport, and every shipped code asset;
 * it does not claim that a source commit reproduces those bytes or authorize publication.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, join, posix } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Explicit build identity supplied by the producer before either consumer installation path runs. @internal */
export interface ICandidateReceipt {
  readonly schemaVersion: 1;
  /** Owner determines required assets and prevents a package identity substitution. */
  readonly packageName: 'sh-ast' | 'sh-analysis';
  readonly packageDir: string;
  readonly tarballPath: string;
  readonly tarballSha256: string;
  /** Git revision is provenance, while file hashes identify the actual possibly dirty build. */
  readonly sourceCommit: string;
  readonly sourcePatchSha256: string;
  readonly sourceUntrackedFiles: Readonly<Record<string, string>>;
  readonly files: Readonly<Record<string, string>>;
}

/** Assets without which a successful receipt would not establish a usable current sh-ast package. */
const REQUIRED_ASSETS = {
  'sh-ast': [
    'package.json',
    'dist/index.js',
    'dist/sh-ast.d.ts',
    'shim/sh-ast.wasm',
    'shim/wasm_exec.js',
  ],
  'sh-analysis': ['package.json', 'dist/index.js', 'dist/index.d.ts'],
};
/** SHA-256 is encoded uniformly so receipts compare digests without normalizing arbitrary input. */
const SHA256 = /^[a-f0-9]{64}$/;

/** Narrows untrusted JSON objects before fields are interpreted as receipt data. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Ensures artifact names cannot address anything outside the declared package or source tree. */
function relativeName(name: string): void {
  if (
    name.length === 0 ||
    name.includes('\\') ||
    isAbsolute(name) ||
    posix.normalize(name) !== name ||
    name.split('/').includes('..')
  ) {
    throw new Error(`candidate receipt requires a normalized relative file path: ${name}`);
  }
}

/** Reads one digest inventory without trusting a JSON cast to establish its value domain. */
function digestMap(value: unknown, label: string): Record<string, string> {
  if (!isRecord(value)) {
    throw new Error(`candidate receipt requires ${label}`);
  }
  const result: Record<string, string> = {};
  for (const [name, digest] of Object.entries(value)) {
    relativeName(name);
    if (typeof digest !== 'string' || !SHA256.test(digest)) {
      throw new Error(`candidate receipt requires SHA-256 for ${label}.${name}`);
    }
    result[name] = digest;
  }
  return result;
}

/** Hashes file bytes, including binary WASM/tarballs, without text conversion. @internal */
function fileSha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/** Requires explicit candidate configuration and verifies the transported tarball before any install. @internal */
export function readCandidateReceipt(
  path: string | undefined,
  packageName: 'sh-ast' | 'sh-analysis' = 'sh-ast',
): ICandidateReceipt {
  const setting =
    packageName === 'sh-ast' ? 'SH_AST_CANDIDATE_RECEIPT' : 'SH_ANALYSIS_CANDIDATE_RECEIPT';
  if (!path) {
    throw new Error(`${setting} must identify an explicit candidate receipt`);
  }
  if (!isAbsolute(path)) {
    throw new Error(`${setting} must be absolute`);
  }
  const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!isRecord(value) || value.schemaVersion !== 1) {
    throw new Error('candidate receipt schemaVersion must be 1');
  }
  if (
    typeof value.packageDir !== 'string' ||
    !isAbsolute(value.packageDir) ||
    typeof value.tarballPath !== 'string' ||
    !isAbsolute(value.tarballPath)
  ) {
    throw new Error('candidate packageDir and tarballPath must be absolute');
  }
  if (typeof value.sourceCommit !== 'string' || !/^[a-f0-9]{40}$/.test(value.sourceCommit)) {
    throw new Error('candidate receipt sourceCommit must be a full Git SHA');
  }
  if (typeof value.sourcePatchSha256 !== 'string' || !SHA256.test(value.sourcePatchSha256)) {
    throw new Error('candidate receipt sourcePatchSha256 must be SHA-256');
  }
  if (typeof value.tarballSha256 !== 'string' || !SHA256.test(value.tarballSha256)) {
    throw new Error('candidate receipt tarballSha256 must be SHA-256');
  }
  const files = digestMap(value.files, 'files');
  const sourceUntrackedFiles = digestMap(value.sourceUntrackedFiles, 'sourceUntrackedFiles');
  for (const name of REQUIRED_ASSETS[packageName]) {
    if (!(name in files)) {
      throw new Error(`candidate receipt is missing ${name}`);
    }
  }
  if (fileSha256(value.tarballPath) !== value.tarballSha256) {
    throw new Error('candidate tarball hash does not match receipt');
  }
  return {
    schemaVersion: 1,
    packageName,
    packageDir: value.packageDir,
    tarballPath: value.tarballPath,
    tarballSha256: value.tarballSha256,
    sourceCommit: value.sourceCommit,
    sourcePatchSha256: value.sourcePatchSha256,
    sourceUntrackedFiles,
    files,
  };
}

/** Enumerates shipped code/declaration assets independently of the receipt, detecting omitted and stale files. @internal */
function candidateAssetNames(
  packageDir: string,
  packageName: ICandidateReceipt['packageName'],
): string[] {
  const result = [...REQUIRED_ASSETS[packageName]];
  const descend = (relative: string): void => {
    const absolute = join(packageDir, relative);
    if (!existsSync(absolute)) {
      return;
    }
    for (const entry of readdirSync(absolute)) {
      const name = `${relative}/${entry}`;
      const info = lstatSync(join(packageDir, name));
      if (info.isSymbolicLink()) {
        throw new Error(`candidate asset must be a regular file or directory: ${name}`);
      }
      if (info.isDirectory()) {
        descend(name);
      } else if (relative.startsWith('dist') || /\.(?:js|d\.ts)$/.test(name)) {
        result.push(name);
      }
    }
  };
  descend('dist');
  descend('generated');
  return [...new Set(result)].sort();
}

/** Proves exact code identity; a linked candidate additionally must resolve to its declared checkout. @internal */
export function assertCandidatePackage(
  receipt: ICandidateReceipt,
  packageDir: string,
  linked: boolean,
): string {
  const actual = realpathSync(packageDir);
  if (linked && actual !== realpathSync(receipt.packageDir)) {
    throw new Error(`linked candidate path differs: ${actual}`);
  }
  const names = candidateAssetNames(actual, receipt.packageName);
  if (JSON.stringify(names) !== JSON.stringify(Object.keys(receipt.files).sort())) {
    throw new Error(`candidate asset inventory differs at ${actual}`);
  }
  for (const name of names) {
    if (fileSha256(join(actual, name)) !== receipt.files[name]) {
      throw new Error(`candidate file hash differs: ${name} at ${actual}`);
    }
  }
  const manifest: unknown = JSON.parse(readFileSync(join(actual, 'package.json'), 'utf8'));
  if (!isRecord(manifest) || manifest.name !== receipt.packageName) {
    throw new Error(`candidate package name is not ${receipt.packageName} at ${actual}`);
  }
  return actual;
}

/** Resolves from the actual plugin importer, including nested npm installations rather than workspace hoisting. @internal */
export function resolveCandidatePackage(
  importer: string,
  packageName: ICandidateReceipt['packageName'] = 'sh-ast',
): string {
  // Analysis publishes an import condition. Resolve with Node's actual ESM resolver,
  // using the importer URL, before any measured first parse begins. The explicit flag
  // enables parentURL on supported Node 22 versions without copying package resolution.
  const entry =
    packageName === 'sh-analysis'
      ? fileURLToPath(
          execFileSync(
            process.execPath,
            [
              '--experimental-import-meta-resolve',
              '--input-type=module',
              '-e',
              'process.stdout.write(import.meta.resolve(process.argv[1], process.argv[2]))',
              packageName,
              pathToFileURL(importer).href,
            ],
            { encoding: 'utf8' },
          ),
        )
      : createRequire(importer).resolve(packageName);
  let current = dirname(realpathSync(entry));
  for (;;) {
    const manifestPath = join(current, 'package.json');
    if (existsSync(manifestPath)) {
      const manifest: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'));
      if (isRecord(manifest) && manifest.name === packageName) {
        return current;
      }
    }
    const parent = dirname(current);
    if (parent === current) {
      throw new Error(`cannot identify ${packageName} package resolved from ${importer}`);
    }
    current = parent;
  }
}
