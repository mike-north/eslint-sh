/**
 * Enforce compiler-derived implicit-any errors for every authored TypeScript input,
 * including tests that Vitest transpiles without running the compiler's diagnostics.
 * Package typechecks retain responsibility for other compiler errors; runtime tests
 * deliberately exercise invalid API inputs that cannot satisfy a full test typecheck.
 */
import { execFileSync } from 'node:child_process';
import { dirname, relative, resolve } from 'node:path';
import ts from 'typescript';

const root = resolve(import.meta.dirname, '..');
// Include new work as well as committed inputs, while respecting generated/dependency ignores.
const files = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
  {
    cwd: root,
    encoding: 'utf8',
  },
)
  .split('\0')
  .filter((file) => /\.(?:[cm]?ts|tsx)$/.test(file))
  .map((file) => resolve(root, file));

const projects = new Map();
const diagnostics = [];
const otherCodes = new Map();
const formatHost = {
  getCanonicalFileName: (file) => file,
  getCurrentDirectory: () => root,
  getNewLine: () => '\n',
};

/** Identity includes the message so a changed diagnostic at the same span remains visible. */
function diagnosticKey(diagnostic) {
  return JSON.stringify([
    diagnostic.code,
    diagnostic.start,
    diagnostic.length,
    ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
  ]);
}

for (const file of files) {
  const config = ts.findConfigFile(dirname(file), ts.sys.fileExists);
  if (!config) {
    throw new Error(`No TypeScript project covers ${relative(root, file)}`);
  }
  if (!projects.has(config)) {
    projects.set(config, []);
  }
  projects.get(config).push(file);
}

for (const [config, members] of projects) {
  const parsed = ts.getParsedCommandLineOfConfigFile(
    config,
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (diagnostic) => diagnostics.push(diagnostic),
    },
  );
  if (!parsed || parsed.errors.length) {
    diagnostics.push(...(parsed?.errors ?? []));
    continue;
  }
  if (parsed.options.strict !== true || parsed.options.noImplicitAny !== true) {
    throw new Error(`${relative(root, config)} must enable strict and noImplicitAny`);
  }
  for (const file of members) {
    if (!parsed.fileNames.includes(file)) {
      throw new Error(`${relative(root, file)} is excluded from ${relative(root, config)}`);
    }
  }

  // Read the actual JavaScript tutorial modules so their imports have inferred types,
  // rather than manufacturing declarations or exempting missing-module implicit anys.
  // JavaScript itself is outside this authored-TypeScript policy and is not checked here.
  const options = { ...parsed.options, noEmit: true, allowJs: true, checkJs: false };
  const program = ts.createProgram({
    rootNames: parsed.fileNames,
    options,
    projectReferences: parsed.projectReferences,
  });
  // An otherwise identical compiler run attributes diagnostics to noImplicitAny itself.
  // This avoids a brittle list of compiler codes or blanket exemptions for test files.
  // The comparison program does not emit or replace any package's strict typecheck.
  const comparison = ts.createProgram({
    rootNames: parsed.fileNames,
    options: { ...options, noImplicitAny: false },
    projectReferences: parsed.projectReferences,
  });
  for (const file of members) {
    const source = program.getSourceFile(file);
    const comparisonSource = comparison.getSourceFile(file);
    if (!source || !comparisonSource) {
      throw new Error(`Compiler did not load ${relative(root, file)}`);
    }
    diagnostics.push(...program.getSyntacticDiagnostics(source));
    const unrelated = new Set(
      comparison.getSemanticDiagnostics(comparisonSource).map(diagnosticKey),
    );
    for (const diagnostic of program.getSemanticDiagnostics(source)) {
      if (unrelated.has(diagnosticKey(diagnostic))) {
        otherCodes.set(diagnostic.code, (otherCodes.get(diagnostic.code) ?? 0) + 1);
      } else {
        diagnostics.push(diagnostic);
      }
    }
  }
  console.log(`${relative(root, config)}: checked ${members.length} authored files`);
}

if (otherCodes.size) {
  console.log(
    `Other compiler diagnostics outside this focused gate: ${[...otherCodes]
      .sort(([a], [b]) => a - b)
      .map(([code, count]) => `TS${code}=${count}`)
      .join(', ')}`,
  );
}
if (diagnostics.length) {
  console.error(ts.formatDiagnostics(diagnostics, formatHost));
  process.exitCode = 1;
} else {
  console.log(`No implicit any: ${files.length} authored files in ${projects.size} projects`);
}
