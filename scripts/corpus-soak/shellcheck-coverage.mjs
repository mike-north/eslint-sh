#!/usr/bin/env node
/**
 * Which shellcheck findings on the real-world corpus have an eslint-sh
 * finding beside them, measured rather than taken from the docs.
 *
 * Runs a real shellcheck over exactly the files the soak selects (see
 * `select-files.mjs`), counts its findings per SC code (total, files and
 * projects, and how many come with shellcheck's own fix), and compares them
 * per file and line with the eslint-sh findings in a soak `results.json`.
 * An eslint-sh finding is "beside" a shellcheck finding when both are in the
 * same file and their line ranges intersect. Findings of every soak run are
 * pooled and deduplicated, so a rule counts if any shipped preset enables it.
 *
 * Usage (run the soak first, so the clones and `results.json` exist):
 *
 *   pnpm soak:corpus -- --corpus DIR --out SOAK_OUT
 *   node scripts/corpus-soak/shellcheck-coverage.mjs --corpus DIR \
 *        --results SOAK_OUT/results.json --out OUT [--shellcheck PATH]
 *        [--jobs N] [--top N] [--sample N] [--project NAME]... [--reuse]
 *
 * `--shellcheck` (default `shellcheck` on `PATH`) is run with `--norc` and
 * `-f json1` from each project's root, so a project's own `.shellcheckrc`
 * does not hide codes, while in-file `# shellcheck disable=` directives are
 * honoured as shellcheck always does. `--top` (default 40) is how many of the
 * most frequent codes get a per-rule overlap table and a sample;
 * `--sample` (default 25) is the per-code sample size, chosen
 * deterministically and spread across projects. `--reuse` reads the
 * shellcheck findings from an earlier run's `OUT/shellcheck.json` instead of
 * running shellcheck again, which makes re-comparing against a new soak cheap.
 * Without `--results` only the shellcheck counts are written.
 *
 * Writes `OUT/shellcheck.json` (every shellcheck finding, repository-relative),
 * `OUT/coverage.json` (the counts and overlaps), `OUT/coverage.md` (the same
 * as tables) and `OUT/samples.md` (each sampled finding with its source line
 * and the eslint-sh rules beside it). Nothing is executed from the corpus.
 */
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { selectFiles } from './select-files.mjs';

const here = dirname(fileURLToPath(import.meta.url));

/** A stable hash, so samples are the same on every run. */
function hash(s) {
  return createHash('sha1').update(s).digest('hex');
}

/** Whether the line ranges `[a1, a2]` and `[b1, b2]` share a line. */
function linesIntersect(a1, a2, b1, b2) {
  return a1 <= (b2 ?? b1) && b1 <= (a2 ?? a1);
}

/**
 * eslint-sh findings pooled across soak runs: one per path, rule, line and
 * column, indexed by path. Parse-error messages (`ruleId: null`) are dropped.
 */
export function indexEslintFindings(findings) {
  const seen = new Set();
  const byPath = new Map();
  for (const f of findings) {
    if (f.ruleId === null || f.ruleId === undefined) continue;
    const key = JSON.stringify([f.path, f.ruleId, f.line, f.column]);
    if (seen.has(key)) continue;
    seen.add(key);
    if (!byPath.has(f.path)) byPath.set(f.path, []);
    byPath.get(f.path).push(f);
  }
  return byPath;
}

/** The eslint-sh rules with a finding beside shellcheck finding `c`, sorted. */
export function rulesBeside(c, byPath) {
  const rules = new Set();
  for (const f of byPath.get(c.path) ?? []) {
    if (linesIntersect(c.line, c.endLine, f.line, f.endLine)) rules.add(f.ruleId);
  }
  return [...rules].sort();
}

/**
 * Per SC code: findings, files, projects, findings with a shellcheck fix,
 * and, per eslint-sh rule, how many of the code's findings it is beside.
 * Only findings in a file of `compared` (the files eslint-sh parsed; every
 * file when omitted) count toward `compared` and the overlaps, so a file the
 * parser rejects cannot pass for one where no rule fires. Sorted by
 * findings, then code.
 */
export function coverageByCode(comments, byPath, compared) {
  const codes = new Map();
  for (const c of comments) {
    const code = `SC${c.code}`;
    if (!codes.has(code)) {
      codes.set(code, {
        code,
        level: c.level,
        findings: 0,
        files: new Set(),
        projects: new Map(),
        withShellcheckFix: 0,
        compared: 0,
        besideAny: 0,
        besideRule: {},
      });
    }
    const e = codes.get(code);
    e.findings++;
    e.files.add(c.path);
    const project = c.path.slice(0, c.path.indexOf('/'));
    e.projects.set(project, (e.projects.get(project) ?? 0) + 1);
    if (c.fix) e.withShellcheckFix++;
    if (compared !== undefined && !compared.has(c.path)) continue;
    e.compared++;
    const rules = rulesBeside(c, byPath);
    if (rules.length > 0) e.besideAny++;
    for (const r of rules) e.besideRule[r] = (e.besideRule[r] ?? 0) + 1;
  }
  return [...codes.values()]
    .map((e) => ({
      ...e,
      files: e.files.size,
      projects: Object.fromEntries([...e.projects].sort(([a], [b]) => a.localeCompare(b))),
      projectCount: e.projects.size,
      besideRule: Object.fromEntries(
        Object.entries(e.besideRule).sort(([a, x], [b, y]) => y - x || a.localeCompare(b)),
      ),
    }))
    .sort((a, b) => b.findings - a.findings || a.code.localeCompare(b.code));
}

/**
 * Per eslint-sh rule: its pooled findings and, per SC code, how many of
 * them have that code beside them. The reverse view of `coverageByCode`.
 */
export function coverageByRule(comments, byPath, compared) {
  const scByPath = new Map();
  for (const c of comments) {
    if (!scByPath.has(c.path)) scByPath.set(c.path, []);
    scByPath.get(c.path).push(c);
  }
  const rules = new Map();
  for (const [path, list] of byPath) {
    if (compared !== undefined && !compared.has(path)) continue;
    for (const f of list) {
      if (!rules.has(f.ruleId))
        rules.set(f.ruleId, { rule: f.ruleId, findings: 0, besideAny: 0, besideCode: {} });
      const e = rules.get(f.ruleId);
      e.findings++;
      const codes = new Set();
      for (const c of scByPath.get(path) ?? []) {
        if (linesIntersect(f.line, f.endLine, c.line, c.endLine)) codes.add(`SC${c.code}`);
      }
      if (codes.size > 0) e.besideAny++;
      for (const code of codes) e.besideCode[code] = (e.besideCode[code] ?? 0) + 1;
    }
  }
  return [...rules.values()]
    .map((e) => ({
      ...e,
      besideCode: Object.fromEntries(
        Object.entries(e.besideCode).sort(([a, x], [b, y]) => y - x || a.localeCompare(b)),
      ),
    }))
    .sort((a, b) => b.findings - a.findings || a.rule.localeCompare(b.rule));
}

/**
 * `n` findings of one code, chosen by a stable hash and taken round-robin
 * across projects so one large project cannot fill the sample.
 */
export function sampleCode(comments, n) {
  const byProject = new Map();
  const sorted = [...comments].sort((a, b) =>
    hash(`${a.path}:${a.line}:${a.column}:${a.code}`).localeCompare(
      hash(`${b.path}:${b.line}:${b.column}:${b.code}`),
    ),
  );
  for (const c of sorted) {
    const project = c.path.slice(0, c.path.indexOf('/'));
    if (!byProject.has(project)) byProject.set(project, []);
    byProject.get(project).push(c);
  }
  const queues = [...byProject.keys()].sort().map((k) => byProject.get(k));
  const out = [];
  while (out.length < n && queues.some((q) => q.length > 0)) {
    for (const q of queues) if (q.length > 0 && out.length < n) out.push(q.shift());
  }
  return out;
}

/**
 * shellcheck's findings for `file` (relative to `cwd`), via `-f json1`, or
 * `undefined` when it runs past `timeout` ms. One file per process: on a few
 * corpus files shellcheck runs for minutes and takes gigabytes, and a batch
 * would lose every other file with it.
 */
function runShellcheck(shellcheck, cwd, file, timeout) {
  return new Promise((resolve, reject) => {
    execFile(
      shellcheck,
      ['--norc', '-f', 'json1', '--', file],
      { cwd, maxBuffer: 1 << 28, timeout, killSignal: 'SIGKILL' },
      (error, stdout, stderr) => {
        if (error?.killed) {
          resolve(undefined);
          return;
        }
        // Exit 1 means "findings"; anything else, or no JSON, is a failure.
        if (error && error.code !== 1) {
          reject(new Error(`shellcheck failed in ${cwd}: ${stderr || error.message}`));
          return;
        }
        try {
          resolve(JSON.parse(stdout).comments);
        } catch (parseError) {
          reject(
            new Error(`shellcheck output for ${cwd}/${file} is not JSON: ${parseError.message}`),
          );
        }
      },
    );
  });
}

function pct(n, d) {
  return d === 0 ? '–' : `${Math.round((100 * n) / d)}%`;
}

async function main() {
  const { values: args } = parseArgs({
    options: {
      corpus: { type: 'string' },
      results: { type: 'string' },
      out: { type: 'string' },
      shellcheck: { type: 'string', default: 'shellcheck' },
      jobs: { type: 'string', default: String(availableParallelism()) },
      top: { type: 'string', default: '40' },
      sample: { type: 'string', default: '25' },
      project: { type: 'string', multiple: true, default: [] },
      reuse: { type: 'boolean', default: false },
      timeout: { type: 'string', default: '120' },
    },
  });
  for (const k of ['corpus', 'out']) {
    if (!args[k]) throw new Error(`--${k} is required; see the header of this script`);
  }
  const reused = args.reuse
    ? JSON.parse(readFileSync(join(args.out, 'shellcheck.json'), 'utf8'))
    : undefined;
  const version =
    reused?.version ??
    execFileSync(args.shellcheck, ['--version'], { encoding: 'utf8' }).match(
      /version: (\S+)/u,
    )?.[1];
  const manifest = JSON.parse(readFileSync(join(here, 'manifest.json'), 'utf8'));
  const soak = args.results
    ? JSON.parse(readFileSync(args.results, 'utf8'))
    : { projects: [], findings: [] };
  mkdirSync(args.out, { recursive: true });

  const chosen = manifest.projects.filter(
    (p) => args.project.length === 0 || args.project.includes(p.name),
  );
  const projects = [];
  const tasks = [];
  for (const project of chosen) {
    const dir = join(args.corpus, project.name);
    if (!existsSync(join(dir, '.git'))) throw new Error(`${dir} is missing; run the soak first`);
    const head = execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    if (head !== project.commit)
      throw new Error(`${project.name} is at ${head}, not ${project.commit}`);
    const files = selectFiles(dir).map((f) => f.rel);
    projects.push({
      name: project.name,
      commit: project.commit,
      files: files.length,
      paths: files.map((f) => `${project.name}/${f}`),
    });
    for (const file of files) tasks.push({ project: project.name, dir, file });
  }
  const soakFiles = Object.fromEntries((soak.projects ?? []).map((p) => [p.name, p.files]));
  for (const p of projects) {
    if (soakFiles[p.name] !== undefined && soakFiles[p.name] !== p.files) {
      throw new Error(`${p.name}: ${p.files} files here, ${soakFiles[p.name]} in ${args.results}`);
    }
  }

  // A reused run may cover more projects than `--project` selects now.
  const selected = new Set(projects.flatMap((p) => p.paths));
  const comments = (reused?.comments ?? []).filter((c) => selected.has(c.path));
  const timedOut = (reused?.timedOut ?? []).filter((p) => selected.has(p));
  if (reused) tasks.length = 0;
  let done = 0;
  await Promise.all(
    Array.from({ length: Math.max(1, Number(args.jobs)) }, async () => {
      while (tasks.length > 0) {
        const task = tasks.shift();
        const found = await runShellcheck(
          args.shellcheck,
          task.dir,
          task.file,
          Number(args.timeout) * 1000,
        );
        if (++done % 500 === 0) process.stderr.write(`shellcheck: ${done} files\n`);
        if (found === undefined) {
          timedOut.push(`${task.project}/${task.file}`);
          continue;
        }
        for (const c of found) {
          comments.push({
            path: `${task.project}/${c.file}`,
            line: c.line,
            endLine: c.endLine,
            column: c.column,
            endColumn: c.endColumn,
            level: c.level,
            code: c.code,
            message: c.message,
            fix: c.fix !== null && c.fix !== undefined,
          });
        }
      }
    }),
  );
  comments.sort(
    (a, b) =>
      a.path.localeCompare(b.path) || a.line - b.line || a.column - b.column || a.code - b.code,
  );

  timedOut.sort();
  // Compare only files both tools read: eslint-sh parsed the file under its
  // own dialect (the `recommended` run) and shellcheck finished it.
  const unparsed = new Set(
    (soak.parseFailures ?? []).filter((f) => f.run === 'recommended').map((f) => f.path),
  );
  const allPaths = projects.flatMap((p) => p.paths);
  const compared = new Set(allPaths.filter((p) => !unparsed.has(p) && !timedOut.includes(p)));
  const byPath = indexEslintFindings(soak.findings);
  const byCode = coverageByCode(comments, byPath, args.results ? compared : new Set());
  const byRule = coverageByRule(comments, byPath, compared);
  const fileCount = allPaths.length;
  const eslintCount = [...byPath.values()].reduce((n, l) => n + l.length, 0);
  writeFileSync(
    join(args.out, 'shellcheck.json'),
    JSON.stringify({ version, timedOut, comments }, null, 1),
  );
  for (const p of projects) delete p.paths;
  writeFileSync(
    join(args.out, 'coverage.json'),
    JSON.stringify(
      {
        shellcheck: version,
        projects,
        files: fileCount,
        shellcheckTimedOut: timedOut,
        eslintUnparsed: unparsed.size,
        comparedFiles: compared.size,
        shellcheckFindings: comments.length,
        eslintFindings: eslintCount,
        byCode,
        byRule,
      },
      null,
      2,
    ),
  );

  const top = byCode.slice(0, Number(args.top));
  const lines = [
    `# shellcheck coverage on the corpus`,
    '',
    `shellcheck ${version} (\`--norc\`, default severity) over ${fileCount} files from ${projects.length} projects: ` +
      `${comments.length} findings in ${byCode.length} codes. eslint-sh: ${eslintCount} findings pooled across the soak's runs.`,
    '',
    `Overlap is measured on the ${compared.size} files both tools read: ${unparsed.size} files eslint-sh could not parse under their own dialect and ${timedOut.length} files shellcheck did not finish within ${args.timeout}s are left out of it (${timedOut.join(', ') || 'none'}).`,
    '',
    '"Beside" means an eslint-sh finding in the same file on an intersecting line range. It is an upper bound on coverage: a rule can sit on the same line for an unrelated reason.',
    '',
    '## Every code',
    '',
    '| Code | Level | Findings | Files | Projects | shellcheck fix | Compared | Beside any eslint-sh finding | Most frequent rule beside it |',
    '| ---- | ----- | -------: | ----: | -------: | -------------: | -------: | ---------------------------: | ---------------------------- |',
  ];
  for (const e of byCode) {
    const [rule, n] = Object.entries(e.besideRule)[0] ?? [];
    lines.push(
      `| ${e.code} | ${e.level} | ${e.findings} | ${e.files} | ${e.projectCount} | ${pct(e.withShellcheckFix, e.findings)} | ${e.compared} | ${pct(e.besideAny, e.compared)} | ${rule ? `\`${rule}\` ${pct(n, e.compared)}` : '–'} |`,
    );
  }
  lines.push('', '## Rules beside the most frequent codes', '');
  for (const e of top) {
    const rules = Object.entries(e.besideRule)
      .slice(0, 5)
      .map(([r, n]) => `\`${r}\` ${n} (${pct(n, e.compared)})`)
      .join(', ');
    lines.push(`- **${e.code}** (${e.findings}; ${e.compared} compared): ${rules || 'none'}`);
  }
  lines.push('', '## Codes beside each eslint-sh rule', '');
  lines.push('| Rule | Findings | Beside any SC code | Most frequent codes beside it |');
  lines.push('| ---- | -------: | -----------------: | ----------------------------- |');
  for (const e of byRule) {
    const codes = Object.entries(e.besideCode)
      .slice(0, 4)
      .map(([c, n]) => `${c} ${pct(n, e.findings)}`)
      .join(', ');
    lines.push(
      `| \`${e.rule}\` | ${e.findings} | ${pct(e.besideAny, e.findings)} | ${codes || '–'} |`,
    );
  }
  writeFileSync(join(args.out, 'coverage.md'), `${lines.join('\n')}\n`);

  const sourceCache = new Map();
  const sourceLine = (path, line) => {
    if (!sourceCache.has(path)) {
      sourceCache.set(path, readFileSync(join(args.corpus, path), 'utf8').split('\n'));
    }
    return (sourceCache.get(path)[line - 1] ?? '').replace(/\r$/u, '');
  };
  const sampleLines = ['# Sampled shellcheck findings', ''];
  for (const e of top) {
    const of = comments.filter((c) => `SC${c.code}` === e.code && compared.has(c.path));
    sampleLines.push(`## ${e.code} (${e.findings} findings, ${e.projectCount} projects)`, '');
    for (const c of sampleCode(of, Number(args.sample))) {
      const rules = rulesBeside(c, byPath);
      sampleLines.push(
        `- \`${c.path}:${c.line}:${c.column}\` ${c.message}${c.fix ? ' [shellcheck fix]' : ''}${rules.length ? ` — beside: ${rules.join(', ')}` : ''}`,
        `  \`${sourceLine(c.path, c.line).trim().slice(0, 200).replaceAll('`', 'ˋ')}\``,
      );
    }
    sampleLines.push('');
  }
  writeFileSync(join(args.out, 'samples.md'), `${sampleLines.join('\n')}\n`);
  process.stdout.write(
    `${lines.slice(0, 3).join('\n')}\n\nwrote ${args.out}/coverage.md, coverage.json, samples.md, shellcheck.json\n`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
