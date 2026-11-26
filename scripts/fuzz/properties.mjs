/**
 * The properties the fuzzer checks on every generated program, against the
 * built plugin in `packages/eslint-plugin/dist` (run `pnpm build` first).
 *
 * Each program is linted with every built-in rule that fixes or suggests
 * (and one program in eight with every built-in rule), unused directives
 * reported (so the language's own directive-removal fix runs too), the
 * reference `commentPragma` declaration convention bound, and the program's
 * dialect and minimum supported Bash version. Then:
 *
 * - `crash`: linting, and `--fix`, never throw.
 * - `parse`: a program the shells run cleanly also parses.
 * - `boundary`: every reported location, every fix range and every
 *   suggestion range lands on a character boundary of the source: inside it,
 *   not inside a surrogate pair, not between the `\r` and `\n` of a CRLF
 *   line break, and not past the end of its line. So does every node's
 *   range and location in the language's tree, and each node's `loc` agrees
 *   with its `range`. A character here is a code point; graphemes are
 *   outside the language's coordinate contract (see
 *   `packages/eslint-plugin/src/language/source-coordinates.ts`).
 * - `line-ending`: an edit to a CRLF body writes no bare `\n`, and an edit
 *   to an LF file writes no `\r`.
 * - `edit-parses`: every fix and every suggestion, applied alone, and the
 *   whole `--fix` output, still parse under the program's dialect.
 * - `behaviour`: the whole `--fix` output behaves exactly like the original
 *   in real shells: same exit status, stdout and stderr, under `bash` for
 *   Bash programs and under both `dash` and `bash --posix` for POSIX ones.
 *   So does each fix applied alone, one per rule, whenever the `--fix`
 *   output differs (to name the rule) and for one program in four otherwise.
 *   Suggestions are exempt: they are allowed to change behaviour.
 * - `settle`: after `--fix`, linting the output finds nothing more to fix,
 *   and `--fix` reaches that point without cycling. A file that settles only
 *   because `sh/prefer-local` needed more than ESLint's ten passes is not a
 *   failure here (that is tracked separately).
 * - `generator`: the original program misbehaved in a shell (failed, wrote to
 *   stderr or timed out), which is a bug in the generator, not in eslint-sh.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runnableText } from './generator.mjs';
import { SHELLS, createSandbox } from './sandbox.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const pluginDir = join(here, '..', '..', 'packages', 'eslint-plugin');

/**
 * One program in this many is linted with every built-in rule; the rest with
 * only the rules that fix or suggest. Linting dominates the fuzzer's cost and
 * grows with the number of rules.
 */
const ALL_RULES_EVERY = 8;
/** The passes `eslint --fix` makes at most (ESLint's `MAX_AUTOFIX_PASSES`). */
const MAX_AUTOFIX_PASSES = 10;
/** Further passes tried on a file that has not settled after `MAX_AUTOFIX_PASSES`. */
const EXTRA_FIX_PASSES = 40;
/** The rule whose need for more than ten passes is known and is not reported here. */
const KNOWN_SLOW_RULE = 'sh/prefer-local';

/**
 * A parser-runtime failure (a Go runtime abort in the WebAssembly parser),
 * which leaves the parser unusable; the soak recognizes the same messages.
 */
const RUNTIME_FAILURE =
  /memory access out of bounds|reading 'exports'|unreachable|Go program has already exited/u;

/** Thrown when the parser runtime has failed; the runner restarts the worker. */
export class RuntimeFailure extends Error {}

/**
 * Line geometry of a source string by the language's own rule: a line ends
 * at `\n` (so a CRLF line's `\r` is its last character). Built independently
 * of the plugin, so the boundary checks do not trust what they check.
 */
export function lineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 0x0a) starts.push(i + 1);
  return starts;
}

/** Why `index` is not a character boundary of `text`, or null if it is one. */
export function boundaryProblem(text, index) {
  if (!Number.isInteger(index)) return `index ${String(index)} is not an integer`;
  if (index < 0 || index > text.length) return `index ${index} is outside 0..${text.length}`;
  const before = text.charCodeAt(index - 1);
  const after = text.charCodeAt(index);
  if (before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff) {
    return `index ${index} splits a surrogate pair`;
  }
  if (before === 0x0d && after === 0x0a) return `index ${index} splits a CRLF line break`;
  return null;
}

/**
 * The index a one-based `line`/`column` names, or a problem string when the
 * location is not inside the source or lies past the end of its line.
 */
export function indexOfLoc(text, starts, line, column) {
  if (!Number.isInteger(line) || !Number.isInteger(column)) {
    return { problem: `location ${line}:${column} is not integral` };
  }
  if (line < 1 || line > starts.length)
    return { problem: `line ${line} is outside 1..${starts.length}` };
  const lineEnd = line < starts.length ? starts[line] - 1 : text.length;
  const index = starts[line - 1] + column - 1;
  if (column < 1 || index > lineEnd) {
    return {
      problem: `column ${column} is outside line ${line} (length ${lineEnd - starts[line - 1]})`,
    };
  }
  return { index };
}

/** Whether `s` holds a lone surrogate (which no UTF-8 file can contain). */
function hasLoneSurrogate(s) {
  return /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/u.test(s);
}

/** The text ESLint uses for source coordinates, after stripping a leading BOM. */
function withoutBom(text) {
  return text.startsWith('\uFEFF') ? text.slice(1) : text;
}

/** Accept ESLint's BOM removal range only when there is a BOM to remove. */
function editRangeProblem(text, source, [from, to]) {
  if (from === -1 && to === 0 && text.startsWith('\uFEFF')) return null;
  return (
    boundaryProblem(source, from) ??
    boundaryProblem(source, to) ??
    (from > to ? `range [${from}, ${to}] is reversed` : null)
  );
}

/** Applies disjoint edits expressed in ordinary text coordinates. */
function applyTextEdits(text, edits) {
  for (const {
    range: [from, to],
    text: replacement,
  } of [...edits].reverse()) {
    text = text.slice(0, from) + replacement + text.slice(to);
  }
  return text;
}

/**
 * The entries of `edits` (each `{ edit }`, with in-bounds ranges) that, applied
 * alone to `text`, leave it failing `parses`; each such entry is also marked
 * `breaks: true`. Parsing dominates the fuzzer's cost, so edits are first
 * applied in batches of non-overlapping edits, one parse per batch, and only
 * the edits of a batch that fails are parsed one by one.
 */
export function editsThatBreakParsing(text, edits, parses, applyEdits = applyTextEdits) {
  const batches = [];
  for (const entry of [...edits].sort((a, b) => a.edit.range[0] - b.edit.range[0])) {
    // First batch whose last edit ends before this one starts (touching insertions excluded).
    const batch = batches.find((b) => b.at(-1).edit.range[1] < entry.edit.range[0]);
    if (batch) batch.push(entry);
    else batches.push([entry]);
  }
  const broken = [];
  for (const batch of batches) {
    const combined = applyEdits(
      text,
      batch.map(({ edit }) => edit),
    );
    if (parses(combined)) continue;
    for (const entry of batch) {
      if (!parses(applyEdits(text, [entry.edit]))) {
        entry.breaks = true;
        broken.push(entry);
      }
    }
  }
  return broken;
}

/** Which line endings `text` uses: `lf`, `crlf`, `none` or `mixed`. */
function lineEndingsOf(text) {
  const crlf = /\r\n/u.test(text);
  const lf = /(?:^|[^\r])\n/u.test(text);
  if (crlf && lf) return 'mixed';
  if (crlf) return 'crlf';
  return lf ? 'lf' : 'none';
}

/** Why written `text` breaks a file's `ending` convention, or null. */
export function lineEndingProblem(ending, text) {
  if (ending === 'crlf' && /(?:^|[^\r])\n/u.test(text)) return 'writes a bare \\n into a CRLF file';
  if (ending === 'lf' && text.includes('\r')) return 'writes a \\r into an LF file';
  return null;
}

/** The kernel-facing line uses LF even when the shell body uses CRLF. */
function withoutLfShebang(text) {
  return text.replace(/^#![^\r\n]+\n/u, '');
}

/** A short, single-line excerpt of a value for a failure report. */
function excerpt(value, max = 160) {
  const s = typeof value === 'string' ? value : JSON.stringify(value);
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

/**
 * Loads the built plugin, its ESLint and its parser, and returns a checker:
 * `check(program)` runs every property on one generated program and returns
 * `{ failures, stats }`. With `runShells: false` the `behaviour` and
 * `generator` properties are skipped. `dispose()` removes the sandbox.
 */
export async function createChecker({ runShells = true } = {}) {
  const pluginRequire = createRequire(join(pluginDir, 'package.json'));
  const eslintEntry = pluginRequire.resolve('eslint');
  const { Linter } = await import(pathToFileURL(eslintEntry).href);
  // ESLint's own fix applier, which `Linter#verifyAndFix` uses; not a public export.
  const SourceCodeFixer = pluginRequire(
    join(dirname(eslintEntry), 'linter', 'source-code-fixer.js'),
  );
  const applyEdits = (text, edits) =>
    SourceCodeFixer.applyFixes(
      text,
      edits.map((fix) => ({ fix })),
      true,
    ).output;
  const shAst = await import(pathToFileURL(pluginRequire.resolve('sh-ast')).href);
  const { default: plugin, commentPragma } = await import(
    pathToFileURL(join(pluginDir, 'dist', 'index.js')).href
  );
  const variants = { bash: shAst.LangBash, posix: shAst.LangPOSIX };

  const allRules = Object.fromEntries(
    Object.keys(plugin.rules).map((name) => [`sh/${name}`, 'error']),
  );
  allRules['sh/require-network-wrapper'] = ['error', { wrapper: 'with-retry' }];
  const editingRules = Object.entries(plugin.rules)
    .filter(([, rule]) => rule.meta?.fixable || rule.meta?.hasSuggestions)
    .map(([name]) => `sh/${name}`)
    .sort();
  const editingOnly = Object.fromEntries(editingRules.map((id) => [id, allRules[id]]));

  const configs = new Map();
  /**
   * The flat config for a dialect, minimum supported version and rule set, built once
   * each. `all` enables every rule; otherwise only the rules that fix or
   * suggest, which are the ones whose edits the properties check.
   */
  function configFor(dialect, minBashVersion, all) {
    const rules = all ? allRules : editingOnly;
    const key = `${dialect}|${minBashVersion ?? ''}|${all}`;
    if (!configs.has(key)) {
      configs.set(key, [
        {
          files: ['**'],
          plugins: { sh: plugin },
          language: 'sh/sh',
          languageOptions: { dialect, ...(minBashVersion ? { minBashVersion } : {}) },
          linterOptions: {
            reportUnusedDisableDirectives: 'error',
            reportUnusedInlineConfigs: 'error',
          },
          settings: { sh: { declarationConvention: commentPragma } },
          rules,
        },
      ]);
    }
    return configs.get(key);
  }

  const linter = new Linter({ configType: 'flat' });
  const sandbox = runShells ? createSandbox() : null;

  /** Whether `text` parses as `dialect`; any throw other than a parse error is a runtime failure. */
  function parses(text, dialect) {
    try {
      shAst.parseSync(withoutBom(text), { Variant: variants[dialect] });
      return true;
    } catch (error) {
      if (error instanceof shAst.ParseError || error instanceof shAst.LangError) return false;
      throw new RuntimeFailure(String(error?.stack ?? error));
    }
  }

  /** The rule a thrown lint error names, if ESLint attributed it to one. */
  function ruleOfError(error) {
    return /Rule: "([^"]+)"/u.exec(String(error?.message ?? ''))?.[1] ?? null;
  }

  function check(program) {
    const failures = [];
    const stats = { messages: 0, fixes: 0, suggestions: 0, behaviourRuns: 0, slowPreferLocal: 0 };
    const { seed, dialect, minBashVersion, text } = program;
    const source = withoutBom(text);
    // Every rule runs on one program in `ALL_RULES_EVERY`, chosen by seed, so
    // rules without edits are still checked for crashes and locations.
    const config = configFor(dialect, minBashVersion, seed % ALL_RULES_EVERY === 0);
    const ending = lineEndingsOf(text);
    const fail = (property, ruleId, kind, detail) =>
      failures.push({
        seed,
        property,
        ruleId,
        kind,
        detail,
        signature: `${property}|${ruleId ?? '-'}|${kind}`,
      });

    /** Lints `source`; a throw is a `crash`, a runtime-failure "parse error" ends the worker. */
    const lint = (source, label) => {
      try {
        const messages = linter.verify(source, config, 'fuzz.sh');
        const fatal = messages.find((m) => m.fatal);
        if (fatal && RUNTIME_FAILURE.test(fatal.message)) throw new RuntimeFailure(fatal.message);
        return { messages, sourceCode: linter.getSourceCode(), fatal };
      } catch (error) {
        if (error instanceof RuntimeFailure) throw error;
        fail('crash', ruleOfError(error), label, excerpt(String(error?.stack ?? error), 600));
        return null;
      }
    };

    /**
     * `eslint --fix` from a text whose messages are already known: ESLint's own
     * `SourceCodeFixer` applies the fixes, then the text is linted again, for
     * up to `maxPasses` passes, stopping when no fix applies or the text
     * returns to the one two passes back (ESLint's cycle check). This is
     * `Linter#verifyAndFix` without its first lint, which `check` has already
     * done. Returns the output, the messages of a lint of the output, the rules
     * that supplied fixes, and whether it cycled; or null after a crash.
     */
    const fixLoop = (source, messages, maxPasses) => {
      let current = source;
      let previous;
      let secondPrevious;
      let latest = messages;
      const fixingRules = new Set();
      for (let pass = 1; ; pass++) {
        for (const m of latest) if (m.fix) fixingRules.add(m.ruleId ?? '(directive)');
        const result = SourceCodeFixer.applyFixes(current, latest, true);
        secondPrevious = previous;
        previous = current;
        current = result.output;
        if (!result.fixed) return { output: current, messages: latest, fixingRules, cycle: false };
        const linted = lint(current, 'fixed');
        if (linted === null) return null;
        latest = linted.messages;
        if (linted.fatal) return { output: current, messages: latest, fixingRules, cycle: false };
        if (pass > 1 && current === secondPrevious)
          return { output: current, messages: latest, fixingRules, cycle: true };
        if (pass >= maxPasses)
          return { output: current, messages: latest, fixingRules, cycle: false };
      }
    };

    /** Checks every message's location and every edit's range against `source`. */
    const checkMessages = (rawText, messages, label) => {
      const source = withoutBom(rawText);
      const starts = lineStarts(source);
      const sourceEnding = lineEndingsOf(source);
      for (const m of messages) {
        const ruleId = m.ruleId ?? '(directive)';
        const where = `${label} ${m.line}:${m.column}-${m.endLine ?? ''}:${m.endColumn ?? ''}`;
        const start = indexOfLoc(source, starts, m.line, m.column);
        const startProblem = start.problem ?? boundaryProblem(source, start.index);
        if (startProblem) fail('boundary', ruleId, 'message-start', `${where}: ${startProblem}`);
        if (m.endLine !== undefined) {
          const end = indexOfLoc(source, starts, m.endLine, m.endColumn);
          const endProblem = end.problem ?? boundaryProblem(source, end.index);
          if (endProblem) fail('boundary', ruleId, 'message-end', `${where}: ${endProblem}`);
          else if (start.index !== undefined && end.index < start.index) {
            fail('boundary', ruleId, 'message-order', `${where}: ends before it starts`);
          }
        }
        const edits = [
          ...(m.fix ? [['fix', m.fix]] : []),
          ...(m.suggestions ?? []).map((s) => ['suggestion', s.fix]),
        ];
        for (const [kind, edit] of edits) {
          const [from, to] = edit.range;
          const problem =
            editRangeProblem(rawText, source, edit.range) ??
            (hasLoneSurrogate(edit.text) ? 'replacement text holds a lone surrogate' : null);
          if (problem)
            fail(
              'boundary',
              ruleId,
              `${kind}-range`,
              `${where}: ${problem}; edit ${excerpt(edit)}`,
            );
          const insertsShebang =
            ruleId === 'sh/require-shebang' &&
            to === 0 &&
            (from === 0 || (from === -1 && rawText.startsWith('\uFEFF')));
          const endingProblem = lineEndingProblem(
            sourceEnding,
            insertsShebang ? withoutLfShebang(edit.text) : edit.text,
          );
          if (endingProblem)
            fail('line-ending', ruleId, kind, `${where}: ${endingProblem}; edit ${excerpt(edit)}`);
        }
      }
    };

    /** Checks the language's tree: every node's range on a boundary, its `loc` matching its `range`. */
    const checkTree = (source, sourceCode) => {
      const starts = lineStarts(source);
      const locOf = (index) => {
        let low = 0;
        let high = starts.length;
        while (low + 1 < high) {
          const mid = (low + high) >>> 1;
          if (starts[mid] <= index) low = mid;
          else high = mid;
        }
        return { line: low + 1, column: index - starts[low] + 1 };
      };
      for (const step of sourceCode.traverse()) {
        if (step.kind !== 1 || step.phase !== 1) continue;
        const node = step.target;
        const [from, to] = node.range ?? [];
        const problem =
          boundaryProblem(source, from) ??
          boundaryProblem(source, to) ??
          (from > to ? `range [${from}, ${to}] is reversed` : null);
        if (problem) {
          fail(
            'boundary',
            '(language)',
            `node-range:${node.type}`,
            `${node.type} ${excerpt(node.range)}: ${problem}`,
          );
          continue;
        }
        if (node.loc) {
          const start = locOf(from);
          const end = locOf(to);
          const { start: ls, end: le } = node.loc;
          if (
            ls.line !== start.line ||
            ls.column !== start.column ||
            le.line !== end.line ||
            le.column !== end.column
          ) {
            fail(
              'boundary',
              '(language)',
              `node-loc:${node.type}`,
              `${node.type} range [${from}, ${to}] is ${start.line}:${start.column}-${end.line}:${end.column}, loc says ${ls.line}:${ls.column}-${le.line}:${le.column}`,
            );
          }
        }
      }
    };

    // Runs `candidate` and the original in every shell for the dialect and compares.
    const originals = new Map();
    const shells = SHELLS[dialect];
    let wellBehaved = true;
    const runOriginal = () => {
      if (originals.size > 0) return wellBehaved;
      for (const [label, argv] of shells) {
        const result = sandbox.run(argv, runnableText(text));
        originals.set(label, result);
        if (result.timedOut || result.status !== program.expectedStatus || result.stderr !== '') {
          wellBehaved = false;
          fail(
            'generator',
            null,
            label,
            `original: status ${result.status}${result.timedOut ? ' (timed out)' : ''}, want ${program.expectedStatus}; stderr ${excerpt(result.stderr)}`,
          );
        }
      }
      return wellBehaved;
    };
    /** Whether `candidate` behaves as the original (true too when shells are not run). */
    const sameBehaviour = (candidate, ruleId, kind) => {
      if (!sandbox || !runOriginal()) return true;
      let same = true;
      for (const [label, argv] of shells) {
        stats.behaviourRuns++;
        const before = originals.get(label);
        const after = sandbox.run(argv, runnableText(candidate));
        const diff = ['status', 'stdout', 'stderr', 'timedOut'].filter(
          (k) => before[k] !== after[k],
        );
        if (diff.length > 0) {
          const detail = diff
            .map((k) => `${k}: ${excerpt(before[k], 80)} -> ${excerpt(after[k], 80)}`)
            .join('; ');
          fail('behaviour', ruleId, `${kind}:${label}`, detail);
          same = false;
        }
      }
      return same;
    };

    // ---- the original
    const first = lint(text, 'original');
    if (first === null) return { failures, stats };
    if (first.fatal) {
      // Valid by construction unless a shell disagrees, which `runOriginal` reports.
      if (!sandbox || runOriginal()) {
        // The line before the error too: a known-issue match may depend on it.
        const lines = text.split('\n');
        const previous = excerpt(lines[first.fatal.line - 2] ?? '', 400);
        fail(
          'parse',
          '(language)',
          'original',
          `${first.fatal.line}:${first.fatal.column} ${first.fatal.message}; previous line ${JSON.stringify(previous)}`,
        );
      }
      return { failures, stats };
    }
    checkMessages(text, first.messages, 'original');
    checkTree(source, first.sourceCode);
    stats.messages += first.messages.length;

    // ---- each edit alone
    const edits = [];
    const checkedEdits = new Set();
    for (const m of first.messages) {
      const ruleId = m.ruleId ?? '(directive)';
      const own = [
        ...(m.fix ? [['fix', m.fix]] : []),
        ...(m.suggestions ?? []).map((s) => ['suggestion', s.fix]),
      ];
      for (const [kind, edit] of own) {
        if (kind === 'fix') stats.fixes++;
        else stats.suggestions++;
        const perRule = `${kind}:${ruleId}`;
        stats[perRule] = (stats[perRule] ?? 0) + 1;
        const key = JSON.stringify(edit);
        if (checkedEdits.has(key)) continue;
        checkedEdits.add(key);
        if (editRangeProblem(text, source, edit.range)) continue; // reported above
        edits.push({ m, ruleId, kind, edit });
      }
    }
    for (const broken of editsThatBreakParsing(
      text,
      edits,
      (t) => parses(t, dialect),
      applyEdits,
    )) {
      const { m, ruleId, kind, edit } = broken;
      fail('edit-parses', ruleId, kind, `${m.line}:${m.column} edit ${excerpt(edit)}`);
    }
    // ---- `--fix`
    if (!first.messages.some((m) => m.fix)) return { failures, stats };
    const fixed = fixLoop(text, first.messages, MAX_AUTOFIX_PASSES);
    if (fixed === null) return { failures, stats };
    const output = fixed.output;
    const outputBody = source.startsWith('#!') ? output : withoutLfShebang(output);
    if (ending === 'crlf' && /(?:^|[^\r])\n/u.test(outputBody)) {
      fail('line-ending', '(fix-all)', 'fix-all', 'the --fix output has a bare \\n in a CRLF file');
    } else if (ending === 'lf' && output.includes('\r')) {
      fail('line-ending', '(fix-all)', 'fix-all', 'the --fix output has a \\r in an LF file');
    }
    const outputFatal = fixed.messages.find((m) => m.fatal);
    if (outputFatal) {
      fail(
        'edit-parses',
        '(fix-all)',
        'fix-all',
        `the --fix output does not parse: ${outputFatal.message}`,
      );
      return { failures, stats };
    }
    checkMessages(output, fixed.messages, 'fixed');

    // ---- behaviour: the whole `--fix` output always; fixes alone to attribute
    // a difference, and otherwise for one program in four (deterministically by
    // seed), since shell runs cost as much as linting.
    const singleFixes = edits.filter((e) => e.kind === 'fix' && !e.breaks);
    const fixAllSame = sameBehaviour(output, '(fix-all)', 'fix-all');
    const singleRuns = new Set();
    const singleLimit = fixAllSame ? (seed % 4 === 0 ? 1 : 0) : Infinity;
    for (const { ruleId, edit } of singleFixes) {
      if (singleRuns.size >= singleLimit) break;
      if (singleRuns.has(ruleId)) continue;
      singleRuns.add(ruleId);
      sameBehaviour(applyEdits(text, [edit]), ruleId, 'fix');
    }

    // ---- settling
    if (fixed.cycle) {
      fail(
        'settle',
        [...fixed.fixingRules].sort().join(','),
        'cycle',
        '--fix returned to an earlier text',
      );
      return { failures, stats };
    }
    const pending = new Set(
      fixed.messages.filter((m) => m.fix).map((m) => m.ruleId ?? '(directive)'),
    );
    if (pending.size > 0) {
      const more = fixLoop(output, fixed.messages, EXTRA_FIX_PASSES);
      if (more === null) return { failures, stats };
      const rules = [...new Set([...pending, ...more.fixingRules])].sort();
      if (more.cycle) fail('settle', rules.join(','), 'cycle', '--fix returned to an earlier text');
      else if (more.messages.some((m) => m.fix)) {
        fail(
          'settle',
          rules.join(','),
          'unsettled',
          `still fixable after ${MAX_AUTOFIX_PASSES + EXTRA_FIX_PASSES} passes`,
        );
      } else if (rules.every((r) => r === KNOWN_SLOW_RULE)) stats.slowPreferLocal++;
      else
        fail(
          'settle',
          rules.join(','),
          'slow',
          `needed more than ${MAX_AUTOFIX_PASSES} --fix passes`,
        );
    }
    return { failures, stats };
  }

  return { check, editingRules, dispose: () => sandbox?.dispose() };
}
