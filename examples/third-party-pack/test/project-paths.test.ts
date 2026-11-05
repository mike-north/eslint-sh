/**
 * Regression test for the macOS failure of `tarball.test.ts`: a temp root reached through a
 * symlink must yield a directory whose path equals the path a child process reports. A symlink
 * stands in for macOS's `/var` → `/private/var`, so this runs on any platform that has symlinks.
 */
import { mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRealTempDir } from './project-paths.js';

let realRoot: string;
let linkRoot: string;

beforeAll(() => {
  realRoot = realpathSync(mkdtempSync(join(tmpdir(), 'example-pack-real-root-')));
  linkRoot = `${realRoot}-link`;
  symlinkSync(realRoot, linkRoot, 'dir');
});

afterAll(() => {
  rmSync(linkRoot, { force: true });
  rmSync(realRoot, { recursive: true, force: true });
});

describe('createRealTempDir', () => {
  it('returns the real path when the parent is reached through a symlink', () => {
    const dir = createRealTempDir(linkRoot, 'project-');

    expect(dir.startsWith(`${realRoot}/`)).toBe(true);
    expect(dir.startsWith(linkRoot)).toBe(false);
    expect(realpathSync(dir)).toBe(dir);
  });
});
