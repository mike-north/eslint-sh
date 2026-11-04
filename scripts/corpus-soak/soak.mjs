#!/usr/bin/env node
/**
 * Real-world corpus soak for eslint-sh (issue #183).
 *
 * Fetches every project in `manifest.json` read-only at its pinned commit,
 * selects the shell files in each, and lints them with each shipped preset
 * through ESLint's `Linter`, using the built plugin in
 * `packages/eslint-plugin/dist` (run `pnpm build` first). It measures what a
 * hand-written fixture cannot: crash-freedom, parse failures and finding
 * rates on scripts nobody wrote for this repository, and whether every
 * autofix and suggestion leaves a parseable file parseable.
 *
 * Each file is also linted as a CRLF copy (every `\n` written `\r\n`). The
 * copy must produce the same findings at the same places with the same
 * messages, and each of its edits must produce the LF edit's output with
 * CRLF line breaks.
 *
 * With `--fix-checks` the soak also asks three questions of every edit that a
 * parser cannot answer about its own output (see `fix-checks.mjs`):
 *
 * - A real shell must accept what the fixes produce. Under a `bash` config a
 *   file that `bash -n` accepts, and under `posix` a file that `sh -n`
 *   accepts, must still be accepted after each autofix, each suggestion and
 *   the full `--fix` output; anything newly rejected is reported with the
 *   rule and the edit. Files the shell already rejects (and `bats` files,
 *   which no shell reads as written) are counted and skipped. The shells'
 *   paths and versions are recorded in `results.json`.
 * - `--fix` must be stable: `--fix` over its own output changes nothing and
 *   leaves no fixable finding that the first run did not.
 * - Where several rules edit overlapping or adjacent text, `--fix` must lose
 *   none of the text the edits leave alone and add no more than they insert.
 *
 * Only syntax is checked; the corpus scripts are never executed.
 *
 * Usage:
 *
 *   node scripts/corpus-soak/soak.mjs [--corpus DIR] [--out DIR] [--sample N]
 *                                     [--jobs N] [--batch-size N] [--no-fetch]
 *                                     [--project NAME]... [--disable-rule ID]...
 *                                     [--fix-checks] [--bash PATH] [--sh PATH]
 *   node scripts/corpus-soak/soak.mjs compare BEFORE/results.json AFTER/results.json
 *
 * `--corpus` (default `$TMPDIR/eslint-sh-corpus`) holds the clones, outside
 * this repository so nothing is vendored. `--out` (default
 * `$TMPDIR/eslint-sh-soak-out`) receives `results.json` (every finding,
 * parse failure, crash, fix failure and CRLF mismatch), `samples.json` (the
 * per-rule classification sample) and `summary.md`. `--sample` is the
 * per-rule sample size (default 30); `--jobs` the number of worker threads
 * (default: one per CPU) and `--batch-size` the files each worker lints
 * before a fresh one replaces it (default 100). `--no-fetch` reuses existing
 * clones as they are. `--project` (repeatable) restricts the run to the named
 * manifest projects, for a quick subset. `--disable-rule` (repeatable) turns a
 * rule off in every config, which gives `compare` a known difference to find.
 * `--bash` and `--sh` name the shells `--fix-checks` asks (default: `bash` and
 * `sh` on `PATH`).
 *
 * `compare` reads two `results.json` files and reports what differs; see
 * `compare.mjs`. A `results.json` holds only repository-relative paths and the
 * pinned commits, so two runs over the same input compare equal.
 *
 * The process exits non-zero when any crash, fix-safety failure, CRLF
 * mismatch or (with `--fix-checks`) real-shell, idempotence or conflict
 * failure is found, so a re-run doubles as a regression check.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { availableParallelism, tmpdir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import {
  applyEdit,
  conflictGroups,
  conflictViolations,
  describeShell,
  idempotenceViolations,
  syntaxAccepts,
} from './fix-checks.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..');
const pluginDir = join(repoRoot, 'packages', 'eslint-plugin');

/** The wrapper name bound for `require-network-wrapper`; any name works, since the corpus uses none. */
const SOAK_WRAPPER = 'with-retry';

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
function selectFiles(dir) {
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

/**
 * Brings `project` to exactly its pinned commit in `corpusDir/<name>`, with a
 * shallow fetch of that one commit. A clone already at the commit is left
 * untouched.
 */
function fetchProject(project, corpusDir) {
  const dir = join(corpusDir, project.name);
  const git = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' }).trim();
  if (existsSync(join(dir, '.git'))) {
    try {
      if (git('rev-parse', 'HEAD') === project.commit) return dir;
    } catch {
      // No HEAD yet (an interrupted fetch): fetch again below.
    }
  } else {
    mkdirSync(dir, { recursive: true });
    git('init', '-q');
    git('remote', 'add', 'origin', project.url);
  }
  git('fetch', '-q', '--depth', '1', 'origin', project.commit);
  git('-c', 'advice.detachedHead=false', 'checkout', '-q', '--force', project.commit);
  return dir;
}

/** A stable hash, so samples are the same on every run. */
function hash(s) {
  return createHash('sha1').update(s).digest('hex');
}

/** `text` with one ESLint fix (`{ range, text }`) applied (BOM-aware, see `applyEdit`). */
const applyFix = applyEdit;

/** `text` with every `\n` line break written as `\r\n`. */
function toCrlf(text) {
  return text.replace(/\n/gu, '\r\n');
}

/** Every edit a message offers: its autofix, then each suggestion. */
function editsOf(message) {
  return [
    ...(message.fix ? [{ kind: 'fix', fix: message.fix }] : []),
    ...(message.suggestions ?? []).map((s) => ({ kind: 'suggestion', fix: s.fix })),
  ];
}

/**
 * Messages the language reports as a "parse error" that are really the
 * parser's WebAssembly runtime failing: a Go runtime abort (`fatal error: …`
 * on stderr) leaves the instance unusable, and every later parse in the same
 * thread fails with a trap or a missing-export error. These are crashes, not
 * properties of the input, so they are counted as such and end the worker.
 */
const RUNTIME_FAILURE =
  /memory access out of bounds|reading 'exports'|unreachable|Go program has already exited/u;

/**
 * The language's marker for a parse failure that is not a syntax error (a
 * parser runtime or bridge failure). The summary counts these apart from the
 * syntax errors they are otherwise listed with.
 */
const NOT_A_SYNTAX_ERROR = /eslint-sh parser runtime failure/u;

/** Thrown inside a worker when the parser runtime has failed; see `RUNTIME_FAILURE`. */
class RuntimeFailure extends Error {}

/** The fields two findings must share to be the same finding. */
function findingKey(m) {
  return JSON.stringify([m.ruleId, m.line, m.column, m.endLine, m.endColumn, m.message]);
}

/**
 * Worker side: lints the files in `workerData.files` under every run and
 * posts back one partial result, which the main thread merges.
 */
async function soakWorker({ corpusDir, files, disabledRules, shells }) {
  // The plugin's own ESLint (the version its peer range is tested against),
  // not the workspace root's, so the soak exercises what consumers install.
  const pluginRequire = createRequire(join(pluginDir, 'package.json'));
  const { Linter } = await import(pathToFileURL(pluginRequire.resolve('eslint')).href);
  const shAst = await import(pathToFileURL(pluginRequire.resolve('sh-ast')).href);
  const { default: sh, commentPragma } = await import(
    pathToFileURL(join(pluginDir, 'dist', 'index.js')).href
  );

  /** The parser variant per dialect, as the language maps them. */
  const VARIANTS = {
    bash: shAst.LangBash,
    posix: shAst.LangPOSIX,
    mksh: shAst.LangMirBSDKorn,
    bats: shAst.LangBats,
    zsh: shAst.LangZsh,
  };

  /**
   * The four presets as soak runs. `scope` says which files the preset is
   * meant for: in-scope findings are what the classification samples, while
   * out-of-scope runs still count crashes, parse failures and fix safety.
   * `recommended` and `agent-authored` take each file's own dialect; the two
   * target packs set theirs. The inert rules are bound so that they run: the
   * reference `commentPragma` convention, and a wrapper name.
   */
  const runs = [
    { name: 'recommended', preset: sh.configs.recommended, ownDialect: true, scope: () => true },
    {
      name: 'agent-authored',
      preset: sh.configs['agent-authored'],
      ownDialect: true,
      scope: () => true,
      settings: { sh: { declarationConvention: commentPragma } },
      rules: { 'sh/require-network-wrapper': ['error', { wrapper: SOAK_WRAPPER }] },
    },
    { name: 'bash-3.2', preset: sh.configs['bash-3.2'], scope: (f) => f.dialect === 'bash' },
    {
      name: 'posix-portable',
      preset: sh.configs['posix-portable'],
      scope: (f) => f.dialect === 'posix',
    },
  ];

  /** The flat config array a run lints `file` with. */
  function configFor(run, file) {
    // `**`, not `**/*`: ESLint does not let a pattern ending in `/*` match a
    // file on its own, so `**/*` would leave every file unconfigured.
    const entry = {
      ...run.preset,
      files: ['**'],
      settings: run.settings ?? {},
      rules: {
        ...run.preset.rules,
        ...run.rules,
        ...Object.fromEntries(disabledRules.map((id) => [id, 'off'])),
      },
    };
    if (run.ownDialect) entry.languageOptions = { dialect: file.dialect };
    return [entry];
  }

  /**
   * Whether `text` parses under `dialect`, with the parser the language uses.
   * Only a parse error means "does not parse"; any other throw is the
   * runtime failing.
   */
  function parses(text, dialect) {
    try {
      shAst.parseSync(text, { Variant: VARIANTS[dialect] });
      return true;
    } catch (error) {
      if (error instanceof shAst.ParseError || error instanceof shAst.LangError) return false;
      throw new RuntimeFailure(String(error?.stack ?? error));
    }
  }

  const linter = new Linter({ configType: 'flat' });
  /** A fresh, empty partial result. */
  const emptyResult = () => ({
    findings: [],
    parseFailures: [],
    crashes: [],
    fixFailures: [],
    crlfMismatches: [],
    shellFailures: [],
    idempotenceFailures: [],
    conflictFailures: [],
    crlfFiles: 0,
    fixesChecked: 0,
    suggestionsChecked: 0,
    shellFilesChecked: 0,
    shellFilesRejected: 0,
    shellFilesSkippedDialect: 0,
    shellFixesChecked: 0,
    shellSuggestionsChecked: 0,
    shellFixAllChecked: 0,
    idempotenceChecked: 0,
    conflictGroupsChecked: 0,
  });
  // `out` collects the file being linted; `commit` moves it into `committed`
  // once the file finishes, so a runtime failure mid-file leaves no trace.
  let out = emptyResult();
  const committed = emptyResult();
  const commit = () => {
    mergeInto(committed, out);
    out = emptyResult();
  };

  /**
   * Lints `text` once, sorting the outcome into a crash (any throw), a parse
   * failure (a fatal message) or the findings. A non-fatal message with no
   * rule means the soak's own config did not apply, which would make every
   * count meaningless, so it stops the soak.
   */
  function lint(text, config, path) {
    let messages;
    try {
      messages = linter.verify(text, config, path);
    } catch (error) {
      return { crash: String(error?.stack ?? error) };
    }
    const unconfigured = messages.find((m) => m.ruleId === null && !m.fatal);
    if (unconfigured) throw new Error(`${path}: ${unconfigured.message}`);
    const fatal = messages.find((m) => m.fatal);
    if (fatal && RUNTIME_FAILURE.test(fatal.message)) throw new RuntimeFailure(fatal.message);
    return fatal ? { fatal } : { messages };
  }

  /**
   * Lints the CRLF copy of a file under `run` and records every way its
   * result differs from the LF original's: a finding added, lost or moved, a
   * message that prints a `\r`, or an edit whose CRLF output is not the LF
   * output with CRLF line breaks (which catches a `\r` moved into quotes and
   * a fix that writes a bare `\n` into a CRLF file alike).
   */
  function compareCrlf(run, text, path, config, lfMessages) {
    const crlf = toCrlf(text);
    const outcome = lint(crlf, config, path);
    const record = (kind, detail) =>
      out.crlfMismatches.push({ run: run.name, path, kind, ...detail });
    if (outcome.crash) {
      out.crashes.push({ run: run.name, path, crlf: true, message: outcome.crash });
      return;
    }
    if (outcome.fatal) {
      record('parse', { message: outcome.fatal.message, line: outcome.fatal.line });
      return;
    }
    const lfByKey = new Map(lfMessages.map((m) => [findingKey(m), m]));
    const crlfKeys = new Set();
    for (const m of outcome.messages) {
      const key = findingKey(m);
      crlfKeys.add(key);
      const where = { ruleId: m.ruleId, line: m.line, column: m.column, message: m.message };
      const lf = lfByKey.get(key);
      if (lf === undefined) {
        record('extra-finding', where);
        continue;
      }
      const lfEdits = editsOf(lf);
      const crlfEdits = editsOf(m);
      if (lfEdits.length !== crlfEdits.length) {
        record('edit-count', where);
        continue;
      }
      crlfEdits.forEach((edit, index) => {
        const expected = toCrlf(applyFix(text, lfEdits[index].fix));
        if (applyFix(crlf, edit.fix) !== expected) {
          record('edit', { ...where, kind: edit.kind, edit: edit.fix });
        }
      });
    }
    for (const m of lfMessages) {
      if (!crlfKeys.has(findingKey(m))) {
        const { ruleId, line, column, message } = m;
        record('missing-finding', { ruleId, line, column, message });
      }
    }
  }

  /**
   * The real shell that judges a run's output, from the run's dialect: `bash`
   * for `bash`, `sh` for `posix`. Other dialects (`bats` above all, which no
   * shell reads as written) have no shell to ask.
   */
  function shellFor(dialect) {
    if (dialect === 'bash') return { name: 'bash', ...shells.bash };
    if (dialect === 'posix') return { name: 'sh', ...shells.sh };
    return undefined;
  }

  /**
   * Whether `shell` accepts `text`, remembered in `cache.verdicts` for this
   * file. The verdict is the shell's own: `syntaxAccepts` runs `shell -n`.
   */
  function accepted(shell, text, cache) {
    const key = `${shell.name}\u0000${text}`;
    let verdict = cache.verdicts.get(key);
    if (verdict === undefined) {
      verdict = syntaxAccepts(shell.path, text);
      cache.verdicts.set(key, verdict);
    }
    return verdict;
  }

  /**
   * The real-shell check. When the shell accepts the original file, every
   * autofix, every suggestion (each applied alone) and the full `--fix`
   * output must be accepted too. A file the shell already rejects is counted
   * and skipped: a rejection there says nothing about a fix.
   */
  function checkWithRealShell(run, path, text, dialect, messages, fixedAll, cache) {
    if (!messages.some((m) => m.fix || m.suggestions?.length)) return;
    const shell = shellFor(dialect);
    if (shell === undefined) {
      if (!cache.counted.has(`skipped:${dialect}`)) {
        cache.counted.add(`skipped:${dialect}`);
        out.shellFilesSkippedDialect++;
      }
      return;
    }
    // Each file counts once per shell, however many runs reach it.
    const countOnce = (counter) => {
      if (cache.counted.has(`${counter}:${shell.name}`)) return;
      cache.counted.add(`${counter}:${shell.name}`);
      out[counter]++;
    };
    if (!accepted(shell, text, cache).ok) {
      countOnce('shellFilesRejected');
      return;
    }
    countOnce('shellFilesChecked');
    const seen = cache.edits;
    for (const m of messages) {
      for (const edit of editsOf(m)) {
        const key = JSON.stringify([shell.name, edit.fix]);
        if (seen.has(key)) continue;
        seen.add(key);
        if (edit.kind === 'fix') out.shellFixesChecked++;
        else out.shellSuggestionsChecked++;
        const verdict = accepted(shell, applyFix(text, edit.fix), cache);
        if (!verdict.ok) {
          const { ruleId, line, column } = m;
          out.shellFailures.push({
            run: run.name,
            path,
            shell: shell.name,
            ruleId,
            kind: edit.kind,
            line,
            column,
            edit: edit.fix,
            error: verdict.error,
          });
        }
      }
    }
    if (fixedAll?.fixed) {
      out.shellFixAllChecked++;
      const verdict = accepted(shell, fixedAll.output, cache);
      if (!verdict.ok) {
        out.shellFailures.push({
          run: run.name,
          path,
          shell: shell.name,
          ruleId: '(all)',
          kind: 'fix-all',
          error: verdict.error,
        });
      }
    }
  }

  /** The idempotence check: `--fix` over `fixedAll`'s output, see `idempotenceViolations`. */
  function checkIdempotence(run, path, config, fixedAll) {
    out.idempotenceChecked++;
    let second;
    try {
      second = linter.verifyAndFix(fixedAll.output, config, path);
    } catch (error) {
      out.crashes.push({
        run: run.name,
        path,
        message: `verifyAndFix: ${String(error?.stack ?? error)}`,
      });
      return;
    }
    for (const v of idempotenceViolations(fixedAll, second)) {
      out.idempotenceFailures.push({ run: run.name, path, ...v });
    }
  }

  /** The conflict check over every fix the run offered, see `conflictViolations`. */
  function checkConflicts(run, path, text, messages, fixedAll) {
    const edits = messages
      .filter((m) => m.fix)
      .map((m) => ({ range: m.fix.range, text: m.fix.text, ruleId: m.ruleId }));
    const violations = conflictViolations(text, edits, fixedAll.output);
    out.conflictGroupsChecked += conflictGroups(edits).length;
    for (const v of violations) out.conflictFailures.push({ run: run.name, path, ...v });
  }

  for (const [index, file] of files.entries()) {
    try {
      soakFile(file);
    } catch (error) {
      if (!(error instanceof RuntimeFailure)) throw error;
      // Discard this file's partial results: they were gathered by a runtime
      // that was already failing. The main thread re-runs the rest.
      parentPort.postMessage({
        done: committed,
        aborted: { file, message: error.message },
        remaining: files.slice(index + 1),
      });
      return;
    }
    commit();
    parentPort.postMessage({ progress: 1 });
  }
  parentPort.postMessage({ done: committed });

  /** Lints one file under every run, accumulating into `out`. */
  function soakFile(file) {
    const path = `${file.project}/${file.rel}`;
    const text = readFileSync(join(corpusDir, path), 'utf8');
    // A file that already has a `\r` is not its own LF original: no CRLF copy.
    const crlfCopy = !text.includes('\r');
    if (crlfCopy) out.crlfFiles++;
    // Edits already proven safe on this file: the presets share rules, so the
    // same edit recurs across runs.
    const checkedEdits = new Set();
    // Real-shell verdicts on this file's texts, per shell: the same edit and
    // the same `--fix` output recur across runs.
    const shellCache = { verdicts: new Map(), edits: new Set(), counted: new Set() };
    for (const run of runs) {
      const inScope = run.scope(file);
      const config = configFor(run, file);
      const dialect = config[0].languageOptions?.dialect ?? run.preset.languageOptions.dialect;
      const outcome = lint(text, config, path);
      if (outcome.crash) {
        out.crashes.push({ run: run.name, path, message: outcome.crash });
        continue;
      }
      if (outcome.fatal) {
        const { line, message } = outcome.fatal;
        out.parseFailures.push({ run: run.name, path, inScope, line, message });
        continue;
      }
      const { messages } = outcome;
      for (const m of messages) {
        out.findings.push({
          run: run.name,
          path,
          inScope,
          dialect: file.dialect,
          ruleId: m.ruleId,
          line: m.line,
          column: m.column,
          endLine: m.endLine,
          endColumn: m.endColumn,
          message: m.message,
          fix: m.fix !== undefined,
          suggestions: m.suggestions?.length ?? 0,
        });
        // Every edit, applied alone to the original text, must keep it parseable.
        for (const edit of editsOf(m)) {
          if (edit.kind === 'fix') out.fixesChecked++;
          else out.suggestionsChecked++;
          const key = JSON.stringify([dialect, edit.fix]);
          if (checkedEdits.has(key)) continue;
          checkedEdits.add(key);
          if (!parses(applyFix(text, edit.fix), dialect)) {
            const { ruleId, line, column } = m;
            const failure = { run: run.name, path, ruleId, kind: edit.kind, line, column };
            out.fixFailures.push({ ...failure, edit: edit.fix });
          }
        }
      }
      // `eslint --fix`: every fix together, to a fixpoint, must keep it parseable too.
      let fixedAll;
      if (messages.some((m) => m.fix)) {
        try {
          fixedAll = linter.verifyAndFix(text, config, path);
          if (fixedAll.fixed && !parses(fixedAll.output, dialect)) {
            out.fixFailures.push({ run: run.name, path, ruleId: '(all)', kind: 'fix-all' });
          }
        } catch (error) {
          const message = `verifyAndFix: ${String(error?.stack ?? error)}`;
          out.crashes.push({ run: run.name, path, message });
        }
      }
      if (shells !== undefined) {
        checkWithRealShell(run, path, text, dialect, messages, fixedAll, shellCache);
        if (fixedAll?.fixed) {
          checkIdempotence(run, path, config, fixedAll);
          checkConflicts(run, path, text, messages, fixedAll);
        }
      }
      if (crlfCopy) compareCrlf(run, text, path, config, messages);
    }
  }
}

/** Adds partial result `part` into `target`: arrays concatenate, counts add. */
function mergeInto(target, part) {
  for (const [key, value] of Object.entries(part)) {
    if (Array.isArray(value)) target[key].push(...value);
    else target[key] += value;
  }
}

/** Lines `line-2 .. line+2` of `text`, numbered, for the classification sample. */
function context(text, line) {
  const lines = text.split('\n');
  const from = Math.max(1, line - 2);
  const to = Math.min(lines.length, line + 2);
  const out = [];
  for (let n = from; n <= to; n++) out.push(`${n === line ? '>' : ' '}${n}: ${lines[n - 1]}`);
  return out.join('\n');
}

/**
 * The classification sample: per rule, the in-scope findings deduplicated
 * across runs (the same rule at the same place in the same file is one
 * finding), ordered by a stable hash and taken round-robin across projects,
 * so that one large project cannot fill a rule's whole sample.
 */
function sample(findings, perRule, corpusDir) {
  const byRule = new Map();
  const seen = new Set();
  for (const f of findings) {
    if (!f.inScope) continue;
    const key = `${f.ruleId}|${f.path}|${f.line}|${f.column}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!byRule.has(f.ruleId)) byRule.set(f.ruleId, []);
    byRule.get(f.ruleId).push({ ...f, id: hash(key).slice(0, 10) });
  }
  const textCache = new Map();
  const textOf = (path) => {
    if (!textCache.has(path)) textCache.set(path, readFileSync(join(corpusDir, path), 'utf8'));
    return textCache.get(path);
  };
  const result = {};
  for (const [rule, list] of [...byRule].sort(([a], [b]) => a.localeCompare(b))) {
    list.sort((a, b) => a.id.localeCompare(b.id));
    const byProject = new Map();
    for (const f of list) {
      const p = f.path.slice(0, f.path.indexOf('/'));
      if (!byProject.has(p)) byProject.set(p, []);
      byProject.get(p).push(f);
    }
    const queues = [...byProject.values()];
    const picked = [];
    while (picked.length < perRule && queues.some((q) => q.length > 0)) {
      for (const q of queues) {
        if (q.length > 0 && picked.length < perRule) picked.push(q.shift());
      }
    }
    result[rule] = {
      total: list.length,
      sample: picked.map((f) => ({
        id: f.id,
        path: f.path,
        line: f.line,
        column: f.column,
        dialect: f.dialect,
        message: f.message,
        context: context(textOf(f.path), f.line),
      })),
    };
  }
  return result;
}

/** Main thread: fetch, select, fan the files out to workers, merge and report. */
async function main() {
  // `pnpm soak:corpus -- --jobs 4` passes the `--` through to node, and
  // parseArgs would read it as the end of options; a leading one is dropped so
  // that form and `pnpm soak:corpus --jobs 4` mean the same.
  const argv = process.argv.slice(2);
  if (argv[0] === '--') argv.shift();
  if (argv[0] === 'compare') {
    const { runCompare } = await import('./compare.mjs');
    process.exitCode = runCompare(argv.slice(1));
    return;
  }
  const { values: args } = parseArgs({
    args: argv,
    options: {
      corpus: { type: 'string', default: join(tmpdir(), 'eslint-sh-corpus') },
      out: { type: 'string', default: join(tmpdir(), 'eslint-sh-soak-out') },
      sample: { type: 'string', default: '30' },
      jobs: { type: 'string', default: String(availableParallelism()) },
      'batch-size': { type: 'string', default: '100' },
      'no-fetch': { type: 'boolean', default: false },
      project: { type: 'string', multiple: true, default: [] },
      'fix-checks': { type: 'boolean', default: false },
      bash: { type: 'string', default: 'bash' },
      sh: { type: 'string', default: 'sh' },
      'disable-rule': { type: 'string', multiple: true, default: [] },
    },
  });
  if (!existsSync(join(pluginDir, 'dist', 'index.js'))) {
    throw new Error('packages/eslint-plugin/dist is missing; run `pnpm build` first.');
  }
  const manifest = JSON.parse(readFileSync(join(here, 'manifest.json'), 'utf8'));
  const corpusDir = args.corpus;
  mkdirSync(corpusDir, { recursive: true });
  mkdirSync(args.out, { recursive: true });

  // The shells that judge fixes, identified once so the result names exactly
  // the programs that were asked.
  let shells;
  if (args['fix-checks']) {
    shells = {
      bash: describeShell(args.bash),
      sh: describeShell(args.sh),
    };
    for (const [name, shell] of Object.entries(shells)) {
      if (shell === undefined) throw new Error(`--fix-checks needs ${name}, which is not on PATH`);
      process.stderr.write(
        `${name}: ${shell.realPath} (${shell.version}) sha256 ${shell.sha256}\n`,
      );
    }
  }

  const projects = [];
  const files = [];
  const unknown = args.project.filter((n) => !manifest.projects.some((p) => p.name === n));
  if (unknown.length > 0) throw new Error(`not in the manifest: ${unknown.join(', ')}`);
  const chosen = manifest.projects.filter(
    (p) => args.project.length === 0 || args.project.includes(p.name),
  );
  for (const project of chosen) {
    const dir = args['no-fetch'] ? join(corpusDir, project.name) : fetchProject(project, corpusDir);
    const selected = selectFiles(dir);
    projects.push({ name: project.name, commit: project.commit, files: selected.length });
    for (const f of selected) files.push({ project: project.name, ...f });
    process.stderr.write(`${project.name}: ${selected.length} files\n`);
  }

  const results = {
    projects,
    files: files.length,
    crlfFiles: 0,
    fixesChecked: 0,
    suggestionsChecked: 0,
    findings: [],
    parseFailures: [],
    crashes: [],
    fixFailures: [],
    crlfMismatches: [],
    shellFailures: [],
    idempotenceFailures: [],
    conflictFailures: [],
    shellFilesChecked: 0,
    shellFilesRejected: 0,
    shellFilesSkippedDialect: 0,
    shellFixesChecked: 0,
    shellSuggestionsChecked: 0,
    shellFixAllChecked: 0,
    idempotenceChecked: 0,
    conflictGroupsChecked: 0,
    shells: shells ?? null,
  };

  // Batches go to short-lived workers, `jobs` at a time. When the parser
  // runtime fails in a worker, the file it was on is recorded as a crash and
  // retried once alone in a fresh worker (which shows whether the failure
  // follows the file or the runtime's accumulated state), and the rest of the
  // batch is queued again.
  const queue = [];
  // Files per worker: a runtime failure costs at most one batch's fresh start.
  const batchSize = Math.max(1, Number(args['batch-size']));
  for (let i = 0; i < files.length; i += batchSize) {
    queue.push({ files: files.slice(i, i + batchSize), retry: false });
  }
  const jobs = Math.max(1, Number(args.jobs));
  let done = 0;
  const runBatch = (batch) =>
    new Promise((resolve, reject) => {
      const worker = new Worker(fileURLToPath(import.meta.url), {
        workerData: { corpusDir, files: batch.files, disabledRules: args['disable-rule'], shells },
      });
      // Whether this batch's final `done` message arrived; a worker that exits
      // after sending it finished normally.
      let reported = false;
      worker.on('message', (message) => {
        if (message.done === undefined) {
          if (++done % 250 === 0) process.stderr.write(`${done}/${files.length} files\n`);
          return;
        }
        reported = true;
        mergeInto(results, message.done);
        if (message.aborted) {
          const { file, message: error } = message.aborted;
          const path = `${file.project}/${file.rel}`;
          results.crashes.push({
            run: '(parser runtime)',
            path,
            retry: batch.retry,
            message: error,
          });
          if (!batch.retry) queue.push({ files: [file], retry: true });
          if (message.remaining.length > 0) queue.push({ files: message.remaining, retry: false });
        }
        resolve();
      });
      worker.on('error', reject);
      // A worker that ends without reporting lost its whole batch; say so
      // rather than wait forever.
      worker.on('exit', (code) => {
        if (!reported) reject(new Error(`worker exited (code ${code}) before finishing its batch`));
      });
    });
  await Promise.all(
    Array.from({ length: jobs }, async () => {
      while (queue.length > 0) await runBatch(queue.shift());
    }),
  );
  // A total order, so that two runs over the same input write identical
  // files whatever order the workers finished in.
  const byPlace = (a, b) =>
    a.path.localeCompare(b.path) ||
    (a.line ?? 0) - (b.line ?? 0) ||
    (a.column ?? 0) - (b.column ?? 0) ||
    a.run.localeCompare(b.run) ||
    String(a.ruleId ?? '').localeCompare(String(b.ruleId ?? '')) ||
    String(a.message ?? '').localeCompare(String(b.message ?? ''));
  for (const key of [
    'findings',
    'parseFailures',
    'crashes',
    'fixFailures',
    'crlfMismatches',
    'shellFailures',
    'idempotenceFailures',
    'conflictFailures',
  ]) {
    results[key].sort(byPlace);
  }

  writeFileSync(join(args.out, 'results.json'), JSON.stringify(results, null, 2));
  writeFileSync(
    join(args.out, 'samples.json'),
    JSON.stringify(sample(results.findings, Number(args.sample), corpusDir), null, 2),
  );

  // Findings per rule and run: in-scope files, then all files in parentheses when different.
  const runNames = ['recommended', 'agent-authored', 'bash-3.2', 'posix-portable'];
  const rules = [...new Set(results.findings.map((f) => f.ruleId))].sort();
  const lines = [
    `files: ${results.files} from ${projects.length} projects`,
    `parse failures (in scope): ${results.parseFailures.filter((p) => p.inScope).length}`,
    `parse failures (all runs): ${results.parseFailures.length}`,
    `  of which parser runtime failures, not syntax errors (all runs): ${
      results.parseFailures.filter((p) => NOT_A_SYNTAX_ERROR.test(p.message)).length
    }`,
    `crashes: ${results.crashes.length}`,
    `fixes checked: ${results.fixesChecked}, suggestions checked: ${results.suggestionsChecked}`,
    `fix-safety failures: ${results.fixFailures.length}`,
    `CRLF copies: ${results.crlfFiles}, CRLF mismatches: ${results.crlfMismatches.length}`,
    ...(shells === undefined
      ? []
      : [
          `bash: ${shells.bash.realPath} (${shells.bash.version}) sha256 ${shells.bash.sha256}`,
          `sh: ${shells.sh.realPath} (${shells.sh.version}) sha256 ${shells.sh.sha256}`,
          `real shell: ${results.shellFilesChecked} file-shells accepted by their shell and checked, ${results.shellFilesRejected} already rejected and skipped, ${results.shellFilesSkippedDialect} in a dialect no shell reads (bats) and skipped`,
          `real shell: ${results.shellFixesChecked} autofixes, ${results.shellSuggestionsChecked} suggestions, ${results.shellFixAllChecked} --fix outputs checked; newly rejected: ${results.shellFailures.length}`,
          `idempotence: ${results.idempotenceChecked} --fix outputs re-fixed; violations: ${results.idempotenceFailures.length}`,
          `conflicts: ${results.conflictGroupsChecked} overlapping or adjacent fix groups; violations: ${results.conflictFailures.length}`,
        ]),
    '',
    `| rule | ${runNames.join(' | ')} |`,
    `| --- | ${runNames.map(() => '---').join(' | ')} |`,
  ];
  for (const rule of rules) {
    const cells = runNames.map((run) => {
      const all = results.findings.filter((f) => f.ruleId === rule && f.run === run);
      const scoped = all.filter((f) => f.inScope).length;
      return all.length === scoped ? `${all.length}` : `${scoped} (${all.length})`;
    });
    lines.push(`| ${rule} | ${cells.join(' | ')} |`);
  }
  const summary = lines.join('\n');
  writeFileSync(join(args.out, 'summary.md'), `${summary}\n`);
  process.stdout.write(`${summary}\n\nwrote ${args.out}/results.json, samples.json, summary.md\n`);

  const failures =
    results.crashes.length +
    results.fixFailures.length +
    results.crlfMismatches.length +
    results.shellFailures.length +
    results.idempotenceFailures.length +
    results.conflictFailures.length;
  process.exitCode = failures > 0 ? 1 : 0;
}

if (isMainThread) await main();
else await soakWorker(workerData);
