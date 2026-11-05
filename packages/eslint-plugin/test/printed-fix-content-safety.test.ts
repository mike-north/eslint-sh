/** The actual ESLint --fix command must refuse printed fixes that corrupt literal control bytes. */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const eslintBin = join(dirname(require.resolve('eslint/package.json')), 'bin', 'eslint.js');
const pluginUrl = new URL('../dist/index.js', import.meta.url).href;

/** Builds a real rule that renames the command and can introduce a string or byte-valued edit. */
function configuration(editedValue?: string): string {
  return `import sh from ${JSON.stringify(pluginUrl)};
const rename = {
  meta: { fixable: 'code', schema: [] },
  create(context) {
    return { CallExpr(node) {
      if (context.sourceCode.getText(node.args[0]) !== 'printf') return;
      const copy = context.sourceCode.getEditableSyntax(node);
      copy.Args[0].Parts[0].Value = 'echo';
      ${editedValue === undefined ? '' : `copy.Args[2].Parts[0].Value = ${editedValue};`}
      const replacement = context.sourceCode.getPrintedReplacement(node, copy);
      context.report({ node, message: 'Rename command',
        fix: fixer => fixer.replaceTextRange(replacement.range, replacement.text) });
    } };
  }
};
export default [{ files: ['**/*.sh'], plugins: { sh, test: { rules: { rename } } },
  language: 'sh/sh', rules: { 'test/rename': 'error' } }];`;
}

describe('printed fix content safety through ESLint CLI', () => {
  it('prints a control-free 1 MiB edited byte value without an argument-count failure', () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'printed-fix-safety-')));
    const path = join(dir, 'script.sh');
    const configPath = join(dir, 'eslint.config.mjs');
    writeFileSync(path, "printf '%s' 'ab'\n");
    writeFileSync(configPath, configuration('new Uint8Array(1024 * 1024).fill(120)'));
    const result = spawnSync(
      process.execPath,
      [eslintBin, '--no-config-lookup', '--config', configPath, '--fix', path],
      { cwd: dir, encoding: 'utf8' },
    );
    expect(result.error).toBeUndefined();
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('');
    expect(readFileSync(path, 'utf8')).toBe(`echo '%s' '${'x'.repeat(1024 * 1024)}'\n`);
  });

  for (const control of ['\v', '\f']) {
    for (const location of ['source', 'edited string', 'edited bytes']) {
      it(`refuses U+${control.charCodeAt(0).toString(16)} in ${location}`, () => {
        // ESLint canonicalizes its base directory, so fixture paths must use that same spelling.
        const dir = realpathSync(mkdtempSync(join(tmpdir(), 'printed-fix-safety-')));
        const path = join(dir, 'script.sh');
        const configPath = join(dir, 'eslint.config.mjs');
        const source =
          location === 'source' ? `printf '%s' 'a${control}b'\n` : "printf '%s' 'ab'\n";
        const editedValue =
          location === 'edited string'
            ? JSON.stringify(`a${control}b`)
            : location === 'edited bytes'
              ? `new Uint8Array([97, ${String(control.charCodeAt(0))}, 98])`
              : undefined;
        writeFileSync(path, source);
        writeFileSync(configPath, configuration(editedValue));
        const result = spawnSync(
          process.execPath,
          [eslintBin, '--no-config-lookup', '--config', configPath, '--fix', path],
          { cwd: dir, encoding: 'utf8' },
        );
        expect(result.error).toBeUndefined();
        expect(result.stdout).toBe('');
        expect.soft(readFileSync(path)).toEqual(Buffer.from(source));
        expect(result.status).toBe(2);
        expect(result.stderr).toContain('TypeError');
        expect(result.stderr).toContain('vertical tabs and form feeds');
      });
    }
  }
});
