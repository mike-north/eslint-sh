/**
 * Enforce compiler-derived implicit-any errors for every authored TypeScript input,
 * including tests that Vitest transpiles without running the compiler's diagnostics.
 * Package typechecks retain responsibility for other compiler errors; runtime tests
 * deliberately exercise invalid API inputs that cannot satisfy a full test typecheck.
 */
import { execFileSync } from 'node:child_process';
import { dirname, relative, resolve } from 'node:path';
import ts from 'typescript';
import { assertSupportedCompilerVersion, isImplicitAnyDiagnostic } from './implicit-any-policy.mjs';

assertSupportedCompilerVersion(ts.version);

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

/** Config/options/global errors invalidate the analysis environment, regardless of their code. */
function recordConfigurationErrors(candidates) {
  const errors = candidates.filter(
    (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error,
  );
  diagnostics.push(...errors);
  return errors.length > 0;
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
  const readDiagnostics = [];
  const parsed = ts.getParsedCommandLineOfConfigFile(
    config,
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (diagnostic) => readDiagnostics.push(diagnostic),
    },
  );
  // parsed.errors alone omits recoverable config syntax errors, including a missing brace.
  const configDiagnostics = [
    ...readDiagnostics,
    ...(parsed ? ts.getConfigFileParsingDiagnostics(parsed) : []),
  ];
  if (recordConfigurationErrors(configDiagnostics)) {
    continue;
  }
  if (!parsed) {
    throw new Error(`Compiler could not parse ${relative(root, config)}`);
  }
  if (parsed.options.strict !== true || parsed.options.noImplicitAny !== true) {
    throw new Error(`${relative(root, config)} must enable strict and noImplicitAny`);
  }
  if (parsed.options.noCheck === true) {
    throw new Error(
      `${relative(root, config)} cannot certify implicit-any coverage with noCheck enabled`,
    );
  }
  for (const file of members) {
    if (!parsed.fileNames.includes(file)) {
      throw new Error(`${relative(root, file)} is excluded from ${relative(root, config)}`);
    }
  }

  // Validate the original project before overrides can hide invalid combinations.
  // Constructing a Program and querying diagnostics never emits, even when its
  // original options describe an emitting package build.
  const original = ts.createProgram({
    rootNames: parsed.fileNames,
    options: parsed.options,
    projectReferences: parsed.projectReferences,
    configFileParsingDiagnostics: configDiagnostics,
  });
  if (
    recordConfigurationErrors([
      ...original.getOptionsDiagnostics(),
      ...original.getGlobalDiagnostics(),
    ])
  ) {
    continue;
  }

  // Read the actual JavaScript tutorial modules so their imports have inferred types,
  // rather than manufacturing declarations or exempting missing-module implicit anys.
  // JavaScript itself is outside this authored-TypeScript policy and is not checked here.
  const options = { ...parsed.options, noEmit: true, allowJs: true, checkJs: false };
  const program = ts.createProgram({
    rootNames: parsed.fileNames,
    options,
    projectReferences: parsed.projectReferences,
    configFileParsingDiagnostics: configDiagnostics,
  });
  if (
    recordConfigurationErrors([
      ...program.getOptionsDiagnostics(),
      ...program.getGlobalDiagnostics(),
    ])
  ) {
    continue;
  }
  for (const file of members) {
    const source = program.getSourceFile(file);
    if (!source) {
      throw new Error(`Compiler did not load ${relative(root, file)}`);
    }
    diagnostics.push(...program.getSyntacticDiagnostics(source));
    // Other per-file semantics, including test rootDir emit-containment errors,
    // remain observable but outside this policy. Package checks and explicit type
    // contracts retain their full semantic responsibilities. Inference changes
    // from toggling noImplicitAny cannot classify these diagnostics reliably.
    for (const diagnostic of program.getSemanticDiagnostics(source)) {
      if (isImplicitAnyDiagnostic(diagnostic)) {
        diagnostics.push(diagnostic);
      } else {
        otherCodes.set(diagnostic.code, (otherCodes.get(diagnostic.code) ?? 0) + 1);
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
