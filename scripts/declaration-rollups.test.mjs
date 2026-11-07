/**
 * Issue #213: `build` alone produces every declaration file a package's `types` conditions point
 * at, and the Nx graph says so, so a dependent can never compile against a rollup left in `dist`
 * by an earlier checkout.
 *
 * Criterion → test mapping:
 *   - criterion 1 ("`build` produces everything `types` points at") and criterion 5 ("a test
 *     fails if the rollup stops being produced by `build`") → "`build` rewrites stale rollups".
 *   - criterion 2 (the task graph and cache state the dependency) → the "Nx …" tests.
 *   - the inventory test keeps the table below complete when a package or entry point is added.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const workspaceRoot = fileURLToPath(new URL('..', import.meta.url));

/**
 * Every declaration file a workspace package's `types` conditions name, with text it must
 * contain, written out by hand. `rollup: true` marks declarations written after `tsc` (generated rollups or
 * handwritten interop entries); the others are `tsc`'s own output for the entry module.
 */
const DECLARATIONS = [
  {
    dir: 'packages/ast-services',
    file: 'dist/ast-services.d.ts',
    rollup: true,
    contains:
      'export declare function createEditor(text: string, options?: EditorOptions): Editor;',
  },
  {
    dir: 'packages/ast-services',
    file: 'dist/cjs/ast-services.d.cts',
    rollup: true,
    contains:
      'export declare function createEditor(text: string, options?: EditorOptions): Editor;',
  },
  {
    dir: 'packages/eslint-plugin',
    file: 'dist/eslint-plugin.d.ts',
    rollup: true,
    contains: "export { commonJsModule as 'module.exports' };",
  },
  {
    dir: 'packages/eslint-plugin',
    file: 'dist/eslint-plugin-syntax.d.ts',
    rollup: true,
    contains: 'export * from "sh-ast";',
  },
  {
    dir: 'packages/eslint-plugin',
    file: 'dist/eslint-plugin-syntax-analyze.d.ts',
    rollup: true,
    contains: 'export * from "sh-ast/analyze";',
  },
  {
    dir: 'packages/eslint-sh',
    file: 'dist/eslint-sh.d.ts',
    rollup: true,
    contains: 'export * from "@eslint-sh/eslint-plugin";',
  },
  {
    dir: 'packages/eslint-sh',
    file: 'dist/eslint-sh-syntax.d.ts',
    rollup: true,
    contains: 'export * from "@eslint-sh/eslint-plugin/syntax";',
  },
  {
    dir: 'packages/eslint-sh',
    file: 'dist/eslint-sh-syntax-analyze.d.ts',
    rollup: true,
    contains: 'export * from "@eslint-sh/eslint-plugin/syntax/analyze";',
  },
  {
    dir: 'examples/container-entrypoint-pack',
    file: 'dist/index.d.ts',
    rollup: false,
    contains: 'export default',
  },
  {
    dir: 'examples/third-party-pack',
    file: 'dist/index.d.ts',
    rollup: false,
    contains: 'export default',
  },
];

const readJson = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));

/** Collects the `types` field and every `types` condition nested anywhere under `exports`. */
function typesTargets(manifest) {
  const found = new Set();
  if (manifest.types) found.add(manifest.types);
  const visit = (node) => {
    if (node === null || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node)) {
      if (key === 'types' && typeof value === 'string') found.add(value);
      else visit(value);
    }
  };
  visit(manifest.exports);
  return [...found].map((target) => target.replace(/^\.\//u, ''));
}

/** The workspace's package directories, from the globs in pnpm-workspace.yaml. */
function workspacePackageDirs() {
  return ['packages', 'examples'].flatMap((parent) =>
    readdirSync(new URL(`../${parent}`, import.meta.url), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `${parent}/${entry.name}`),
  );
}

/** The Nx-resolved configuration of one project, read once per project. */
const nxProjects = new Map();
function nxProject(name) {
  if (nxProjects.has(name)) return nxProjects.get(name);
  const json = execFileSync('pnpm', ['exec', 'nx', 'show', 'project', name, '--json'], {
    cwd: workspaceRoot,
    encoding: 'utf8',
    env: { ...process.env, NX_TUI: 'false', NX_DAEMON: 'false' },
  });
  nxProjects.set(name, JSON.parse(json));
  return nxProjects.get(name);
}

const resolveRoot = (pattern, root) => pattern.replaceAll('{projectRoot}', root);

test('the table names every types target in the workspace', () => {
  const actual = workspacePackageDirs()
    .flatMap((dir) => typesTargets(readJson(`${dir}/package.json`)).map((file) => `${dir}/${file}`))
    .sort();
  const expected = DECLARATIONS.map(({ dir, file }) => `${dir}/${file}`).sort();
  assert.deepEqual(actual, expected);
});

for (const dir of new Set(DECLARATIONS.map((entry) => entry.dir))) {
  const name = readJson(`${dir}/package.json`).name;
  const declarations = DECLARATIONS.filter((entry) => entry.dir === dir);

  test(`Nx ${name}:build caches every declaration its types conditions name`, () => {
    const { targets } = nxProject(name);
    const outputs = targets.build.outputs.map((output) => resolveRoot(output, dir));
    for (const { file } of declarations) {
      const path = `${dir}/${file}`;
      assert.ok(
        outputs.some((output) => path === output || path.startsWith(`${output}/`)),
        `${path} is not covered by build outputs ${JSON.stringify(outputs)}`,
      );
    }
  });

  test(`Nx ${name}: no task but build declares outputs in dist`, () => {
    const { targets } = nxProject(name);
    for (const [targetName, target] of Object.entries(targets)) {
      if (targetName === 'build') continue;
      for (const output of target.outputs ?? []) {
        assert.ok(
          !resolveRoot(output, dir).startsWith(`${dir}/dist`),
          `${targetName} declares ${output}, so it could restore a stale dist file from cache`,
        );
      }
    }
  });

  test(`Nx ${name}:build hashes its dependencies' declaration outputs`, () => {
    const { targets } = nxProject(name);
    assert.deepEqual(targets.build.dependsOn, ['^build']);
    assert.ok(
      targets.build.inputs.some(
        (input) =>
          input.dependentTasksOutputFiles === '**/*.d.{ts,cts}' && input.transitive === true,
      ),
      `build inputs ${JSON.stringify(targets.build.inputs)} omit dependency declarations`,
    );
  });
}

/** A regenerated rollup must describe the accepted API, not merely differ from a stale sentinel. */
function assertCurrentDeclaration(text, { file, contains }) {
  assert.ok(text.includes(contains), `${file} does not contain ${contains}`);
}

test('accepted service declarations reject missing and legacy parser-option rollups', () => {
  const staleRollups = [
    '// stale declaration rollup left by an earlier checkout\nexport {};\n',
    'export declare function createEditor(text: string, options?: ParseOptions): Editor;',
  ];
  for (const declaration of DECLARATIONS.filter((entry) => entry.dir === 'packages/ast-services')) {
    for (const stale of staleRollups) {
      assert.throws(() => assertCurrentDeclaration(stale, declaration), { code: 'ERR_ASSERTION' });
    }
  }
});

for (const dir of new Set(DECLARATIONS.filter((entry) => entry.rollup).map((entry) => entry.dir))) {
  const rollups = DECLARATIONS.filter((entry) => entry.rollup && entry.dir === dir);

  test(`\`build\` rewrites stale rollups in ${dir}`, () => {
    const stale = '// stale declaration rollup left by an earlier checkout\nexport {};\n';
    for (const { file } of rollups) writeFileSync(`${workspaceRoot}/${dir}/${file}`, stale);

    // The package's own script, not `nx run`, so no cache entry can stand in for the build.
    execFileSync('pnpm', ['run', 'build'], { cwd: `${workspaceRoot}/${dir}`, stdio: 'pipe' });

    for (const { file, contains } of rollups) {
      const rebuilt = readFileSync(`${workspaceRoot}/${dir}/${file}`, 'utf8');
      assert.notEqual(rebuilt, stale, `${file} was not rewritten`);
      assertCurrentDeclaration(rebuilt, { file, contains });
    }
  });
}
