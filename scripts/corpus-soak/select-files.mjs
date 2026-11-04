/**
 * Which files of a checked-out corpus project are shell scripts, and the
 * dialect each is linted under. Shared by the soak (`soak.mjs`) and the
 * shellcheck coverage measurement (`shellcheck-coverage.mjs`), so both read
 * exactly the same files.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';

/** Shell interpreters whose scripts are read with `dialect: "posix"`. */
const POSIX_SHELLS = new Set(['sh', 'dash', 'ash']);
/** Interpreters this soak selects; zsh, ksh and fish scripts are out of scope. */
const SELECTED_SHELLS = new Set([...POSIX_SHELLS, 'bash', 'bats']);
/** Extensions selected without a shebang. */
const SHELL_EXTENSIONS = new Set(['.sh', '.bash', '.bats']);

/** The interpreter a script's shebang names (`#!/usr/bin/env bash` → `bash`), or undefined. */
function shebangShell(text) {
  const match = /^#![ \t]*(\S+)(?:[ \t]+(\S+))?/u.exec(text);
  if (!match) return undefined;
  const [, interp, arg] = match;
  const base = interp.slice(interp.lastIndexOf('/') + 1);
  if (base === 'env') return arg?.startsWith('-') ? undefined : arg;
  return base;
}

/**
 * A file's dialect, chosen the way a correctly configured project would: the
 * shebang's shell when there is one, else the extension (`.bats` → `bats`),
 * else eslint-sh's default, `bash`.
 */
function dialectFor(path, text) {
  const shell = shebangShell(text);
  if (shell === 'bats' || extname(path) === '.bats') return 'bats';
  if (shell !== undefined && POSIX_SHELLS.has(shell)) return 'posix';
  return 'bash';
}

/**
 * The shell files of a checked-out project: tracked files with a shell
 * extension, or extensionless files whose shebang names a selected shell.
 * A file whose shebang names any other interpreter is skipped even with a
 * `.sh` extension. Binary files and files over 512 KiB (generated output)
 * are skipped too.
 */
export function selectFiles(dir) {
  const tracked = execFileSync('git', ['-C', dir, 'ls-files', '-z'], {
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  })
    .split('\0')
    .filter(Boolean);
  const files = [];
  for (const rel of tracked) {
    const ext = extname(rel);
    if (ext !== '' && !SHELL_EXTENSIONS.has(ext)) continue;
    let buf;
    try {
      buf = readFileSync(join(dir, rel));
    } catch {
      continue; // a symlink to a directory, or a dangling link
    }
    if (buf.length > 512 * 1024 || buf.includes(0)) continue;
    const text = buf.toString('utf8');
    const shell = shebangShell(text);
    if (shell !== undefined && !SELECTED_SHELLS.has(shell)) continue;
    if (ext === '' && shell === undefined) continue;
    files.push({ rel, dialect: dialectFor(rel, text) });
  }
  return files;
}
