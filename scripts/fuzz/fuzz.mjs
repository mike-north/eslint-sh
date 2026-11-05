#!/usr/bin/env node
/**
 * Generator-based fuzzing of eslint-sh: generates seeded shell programs
 * (`generator.mjs`) and checks the plugin's properties on each
 * (`properties.mjs`) against the built plugin. See `README.md` here.
 *
 * Usage:
 *
 *   node scripts/fuzz/fuzz.mjs [--seed N] [--count N] [--jobs N] [--no-shells] [--out FILE]
 *   node scripts/fuzz/fuzz.mjs show SEED
 *   node scripts/fuzz/fuzz.mjs check SEED
 *   node scripts/fuzz/fuzz.mjs shrink SEED [--signature SIGNATURE] [--no-shells]
 *   node scripts/fuzz/fuzz.mjs summarize RESULTS.json...
 *
 * The default form checks the programs for seeds `seed .. seed+count-1`
 * (default 1 and 1000) on `jobs` worker threads (default: one per CPU),
 * prints a summary grouped by failure signature with example seeds, writes
 * every failure to `--out` as JSON when given, and exits non-zero when any
 * failure is not a known dependency issue (`known-issues.mjs`). `--no-shells`
 * skips the properties that run real shells.
 *
 * `show` prints a seed's program exactly as generated (CRLF and all). `check`
 * runs every property on one seed and prints its failures in full. `shrink`
 * deletes lines from a seed's program while a failure with the same
 * signature (the first unknown one, unless `--signature` names another)
 * persists, and prints the smallest program found, which is where a
 * regression test starts. `summarize` merges `--out` files, from one run or
 * several, and prints their summary against the current known-issue list.
 */
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { readFileSync, writeFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { generateProgram } from './generator.mjs';
import { knownIssueOf } from './known-issues.mjs';
import { RuntimeFailure, createChecker } from './properties.mjs';
import { shellsUnavailable } from './sandbox.mjs';

/** Seeds each worker message covers; small enough for steady progress output. */
const CHUNK = 25;

/** Worker side: checks the seeds `from .. to-1`, posting results per chunk. */
async function worker({ from, to, runShells }) {
  const checker = await createChecker({ runShells });
  for (let start = from; start < to; start += CHUNK) {
    const failures = [];
    const stats = {};
    const end = Math.min(to, start + CHUNK);
    for (let seed = start; seed < end; seed++) {
      const program = generateProgram(seed);
      let result;
      try {
        result = checker.check(program);
      } catch (error) {
        if (!(error instanceof RuntimeFailure)) throw error;
        // The parser runtime is unusable now: report this seed and let a fresh worker go on.
        failures.push({
          seed,
          property: 'crash',
          ruleId: '(parser runtime)',
          kind: 'runtime',
          detail: error.message.slice(0, 400),
          signature: 'crash|(parser runtime)|runtime',
        });
        parentPort.postMessage({ failures, stats, done: seed - start + 1, restartAt: seed + 1 });
        checker.dispose();
        return;
      }
      failures.push(...result.failures);
      add(stats, result.stats);
      add(stats, {
        programs: 1,
        [`dialect:${program.dialect}`]: 1,
        [`endings:${program.lineEnding}`]: 1,
      });
    }
    parentPort.postMessage({ failures, stats, done: end - start });
  }
  checker.dispose();
  parentPort.postMessage({ finished: true });
}

/** Adds the counts of `more` into `into`. */
function add(into, more) {
  for (const [key, value] of Object.entries(more)) into[key] = (into[key] ?? 0) + value;
}

/** Runs the seeds on `jobs` workers and returns every failure and the summed stats. */
async function runSeeds({ seed, count, jobs, runShells }) {
  const failures = [];
  const stats = {};
  const perWorker = Math.ceil(count / jobs);
  let done = 0;
  let lastReport = Date.now();
  const started = Date.now();
  const runRange = (from, to) =>
    new Promise((resolve, reject) => {
      if (from >= to) return resolve();
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { from, to, runShells } });
      let restartAt = null;
      w.on('message', (message) => {
        if (message.finished) return;
        failures.push(...message.failures);
        add(stats, message.stats);
        done += message.done;
        if (message.restartAt !== undefined) restartAt = message.restartAt;
        if (Date.now() - lastReport > 30_000) {
          lastReport = Date.now();
          const rate = done / ((Date.now() - started) / 1000);
          process.stderr.write(
            `${done}/${count} programs, ${failures.length} failures, ${rate.toFixed(1)}/s\n`,
          );
        }
      });
      w.on('error', reject);
      w.on('exit', (code) => {
        if (restartAt !== null) resolve(runRange(restartAt, to));
        else if (code === 0) resolve();
        else reject(new Error(`worker for seeds ${from}..${to - 1} exited with code ${code}`));
      });
    });
  const ranges = [];
  for (let i = 0; i < jobs; i++) {
    const from = seed + i * perWorker;
    ranges.push(runRange(from, Math.min(seed + count, from + perWorker)));
  }
  await Promise.all(ranges);
  failures.sort((a, b) => a.seed - b.seed || a.signature.localeCompare(b.signature));
  return { failures, stats, seconds: (Date.now() - started) / 1000 };
}

/** The summary printed after a run: totals, then failures grouped by signature. */
function summarize({ failures, stats, seconds }, label) {
  const lines = [`seeds ${label}: ${stats.programs ?? 0} programs in ${seconds.toFixed(0)}s`];
  const keys = Object.keys(stats)
    .filter((k) => k !== 'programs')
    .sort();
  lines.push(keys.map((k) => `${k}=${stats[k]}`).join(' '));
  // Some known-issue matchers read the program, which its seed regenerates.
  const knownOf = (f) => knownIssueOf(f, generateProgram(f.seed));
  const groups = new Map();
  for (const f of failures) {
    const known = knownOf(f);
    const key = `${known ? `known:${known.id}` : 'NEW'} ${f.signature}`;
    if (!groups.has(key)) groups.set(key, { count: 0, seeds: [], detail: f.detail, known });
    const g = groups.get(key);
    g.count++;
    if (g.seeds.length < 8 && !g.seeds.includes(f.seed)) g.seeds.push(f.seed);
  }
  const sorted = [...groups].sort(([a], [b]) => a.localeCompare(b));
  const fresh = failures.filter((f) => !knownOf(f));
  lines.push(`failures: ${fresh.length} new, ${failures.length - fresh.length} known`);
  for (const [key, g] of sorted) {
    lines.push(`  ${key}  x${g.count}  seeds ${g.seeds.join(', ')}`);
    lines.push(`      ${g.detail.split('\n')[0].slice(0, 220)}`);
  }
  return { text: lines.join('\n'), fresh };
}

/**
 * Shrinks `program` by deleting runs of lines while `stillFails` holds,
 * from large runs to single lines, until no deletion keeps the failure.
 */
function shrinkProgram(program, stillFails) {
  // Each line keeps its own terminator, so a mixed-ending program keeps every
  // remaining line break exactly as it was.
  let lines = program.text.split(/(?<=\n)/u);
  const textOf = (ls) => ls.join('');
  for (let changed = true; changed;) {
    changed = false;
    for (let size = Math.max(1, lines.length >> 1); size >= 1; size >>= 1) {
      for (let i = 0; i + size <= lines.length;) {
        const candidate = [...lines.slice(0, i), ...lines.slice(i + size)];
        if (candidate.length > 0 && stillFails({ ...program, text: textOf(candidate) })) {
          lines = candidate;
          changed = true;
        } else {
          i++;
        }
      }
    }
  }
  return { ...program, text: textOf(lines) };
}

/** `value` as an integer of at least `min`, or a usage error naming `name`. */
function integerArg(name, value, min) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > 0xffffffff) {
    throw new Error(
      `${name} must be an integer from ${min} to 4294967295; got ${JSON.stringify(value)}`,
    );
  }
  return n;
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv[0] === '--') argv.shift();
  const command = /^[a-z]+$/u.test(argv[0] ?? '') ? argv.shift() : 'run';
  const { values: args, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      seed: { type: 'string', default: '1' },
      count: { type: 'string', default: '1000' },
      jobs: { type: 'string', default: String(availableParallelism()) },
      'no-shells': { type: 'boolean', default: false },
      out: { type: 'string' },
      signature: { type: 'string' },
    },
  });
  const runShells = !args['no-shells'];
  if (runShells) {
    const unavailable = shellsUnavailable();
    if (unavailable !== null) {
      console.error(`${unavailable}. Fix that, or pass --no-shells to leave real shells out.`);
      process.exit(2);
    }
  }

  if (command === 'summarize') {
    // Re-reads `--out` files, possibly from several runs, and summarizes them
    // with the current known-issue list.
    const merged = { failures: [], stats: {}, seconds: 0 };
    const seeds = [];
    for (const file of positionals) {
      const part = JSON.parse(readFileSync(file, 'utf8'));
      merged.failures.push(...part.failures);
      add(merged.stats, part.stats);
      merged.seconds += part.seconds;
      if (part.range) seeds.push(part.range);
    }
    const label = seeds.map(([from, to]) => `${from}..${to}`).join(', ') || positionals.join(', ');
    const { text, fresh } = summarize(merged, label);
    process.stdout.write(`${text}\n`);
    process.exitCode = fresh.length > 0 ? 1 : 0;
    return;
  }
  if (command === 'show') {
    process.stdout.write(generateProgram(integerArg('SEED', positionals[0], 0)).text);
    return;
  }
  if (command === 'check' || command === 'shrink') {
    const seed = integerArg('SEED', positionals[0], 0);
    const program = generateProgram(seed);
    const checker = await createChecker({ runShells });
    try {
      const { failures } = checker.check(program);
      if (command === 'check') {
        process.stdout.write(
          `seed ${seed}: ${program.dialect}, ${program.lineEnding}, minBashVersion ${program.minBashVersion ?? '-'}\n`,
        );
        for (const f of failures) {
          const known = knownIssueOf(f, program);
          process.stdout.write(
            `${known ? `[known: ${known.id}] ` : ''}${f.signature}\n  ${f.detail}\n`,
          );
        }
        process.exitCode = failures.some((f) => !knownIssueOf(f, program)) ? 1 : 0;
        return;
      }
      const target = args.signature ?? failures.find((f) => !knownIssueOf(f, program))?.signature;
      if (target === undefined) throw new Error(`seed ${seed} has no unknown failure to shrink`);
      if (!failures.some((f) => f.signature === target)) {
        throw new Error(`seed ${seed} has no ${target} failure to shrink`);
      }
      const shrunk = shrinkProgram(program, (candidate) =>
        checker.check(candidate).failures.some((f) => f.signature === target),
      );
      process.stderr.write(
        `shrunk ${program.text.length} -> ${shrunk.text.length} characters, keeping ${target}\n`,
      );
      process.stdout.write(
        `${JSON.stringify({ dialect: shrunk.dialect, minBashVersion: shrunk.minBashVersion, text: shrunk.text })}\n`,
      );
    } finally {
      checker.dispose();
    }
    return;
  }

  const seed = integerArg('--seed', args.seed, 0);
  const count = integerArg('--count', args.count, 1);
  const jobs = Math.min(integerArg('--jobs', args.jobs, 1), count);
  const result = await runSeeds({ seed, count, jobs, runShells });
  const { text, fresh } = summarize(result, `${seed}..${seed + count - 1}`);
  process.stdout.write(`${text}\n`);
  if (args.out) {
    writeFileSync(
      args.out,
      JSON.stringify({ range: [seed, seed + count - 1], ...result }, null, 1),
    );
  }
  process.exitCode = fresh.length > 0 ? 1 : 0;
}

if (isMainThread) await main();
else await worker(workerData);
