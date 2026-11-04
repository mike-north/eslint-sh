/**
 * Derives the CommonJS build from the ESM output of `tsc`.
 *
 * The package source is authored once, as ESM. A second compile with a CommonJS `module`
 * setting is not possible under `NodeNext` for a `"type": "module"` package, so each emitted
 * ESM file, at any depth, is transpiled to CommonJS at the same relative path under
 * `dist/cjs/`, where a nested `package.json` marks `.js` files as CommonJS. Relative
 * specifiers keep their `.js` extension and so resolve within that tree.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const packageDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const esmDir = join(packageDir, 'dist');
const cjsDir = join(esmDir, 'cjs');

mkdirSync(cjsDir, { recursive: true });
writeFileSync(join(cjsDir, 'package.json'), '{ "type": "commonjs" }\n');

for (const file of readdirSync(esmDir, { recursive: true, encoding: 'utf8' })) {
  if (!file.endsWith('.js') || file.split(sep)[0] === 'cjs') continue;
  const { outputText } = ts.transpileModule(readFileSync(join(esmDir, file), 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: false,
    },
    fileName: file,
  });
  mkdirSync(dirname(join(cjsDir, file)), { recursive: true });
  writeFileSync(join(cjsDir, file), outputText);
}
