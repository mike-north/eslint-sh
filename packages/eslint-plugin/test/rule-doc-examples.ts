import { readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Extraction and bookkeeping for the runnable examples on a rule's docs page. A rule page promises
 * behavior through the `sh` fences under its `### Incorrect` and `### Correct` headings; this module
 * turns those fences into data (code, the configuration the page documents for it, and any exact
 * outcome the page claims) so a test can lint each one. Its parsing and bookkeeping are pure (markdown text in,
 * data out; nothing here lints), so they are unit-testable on synthetic pages.
 *
 * ## The annotation
 *
 * A fence that needs more than the rule at its defaults says so in an HTML comment on the line(s)
 * directly above the fence. The comment renders as nothing, so readers only see the page's prose:
 *
 * ```md
 * <!-- example: {"options": {"maxNesting": 2}, "findings": 1} -->
 * ```
 *
 * The payload after `example:` is a JSON object with these optional keys:
 *
 * - `options`: the rule's single options value, exactly as it is written in a config.
 * - `settings`: the full nested ESLint settings object for shared project facts.
 * - `dialect`, `minBashVersion`: the `languageOptions` the example is documented under.
 * - `convention`: `"commentPragma"` binds that declaration convention in `settings.sh`.
 * - `filename`: the linted file's name (default `example.sh`).
 * - `findings`: (Incorrect only) the exact number of findings the page says the example yields.
 * - `messageIds`: (Incorrect only) the `messageId` of every finding, in report order.
 * - `output`: (Incorrect only) the exact source after applying every autofix.
 * - `suggestionOutputs`: (Incorrect only) the exact source after applying each suggestion of the
 *   first finding, in the order the rule offers them.
 *
 * A fence under those headings in any other language (`bash`, `text`, no tag, `~~~`) is an error, so
 * it cannot quietly drop out of the checks. One that is truly not an example says so with
 * `<!-- example-ignore: {"reason": "why this is not runnable"} -->` above it.
 *
 * An unknown key, malformed JSON, or a key that does not apply to the heading is an error, so a
 * typo in a page cannot silently weaken its test.
 *
 * ## The transform annotation
 *
 * Prose elsewhere on a page may show a rule rewriting code (a suggestion or an autofix). Such a fence
 * sits under `<!-- transform: {"kind": "suggestion"} -->` (or `"fix"`), carries the source, a line
 * that is exactly `# becomes` (or `# before` / `# after` around two blocks), and the expected result.
 * It accepts the same `settings`, `options`, `dialect`, `minBashVersion`, `convention` and `filename` keys.
 */

/**
 * Every file under `dir`, as paths relative to it with `/` separators. A rule
 * named `group/name` is documented at `group/name.md`, so pages nest.
 *
 * @internal
 */
export function docsPagePaths(dir: string, prefix = ''): string[] {
  return readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? docsPagePaths(dir, `${prefix}${entry.name}/`)
      : [`${prefix}${entry.name}`],
  );
}

/** The two headings whose `sh` fences are executed, and the outcome each one promises.
 *
 * @internal
 */
export type ExampleHeading = 'Incorrect' | 'Correct';

/** The configuration and exact claims a page attaches to one fence.
 *
 * @internal
 */
export interface ExampleAnnotation {
  readonly options?: unknown;
  /** Full nested ESLint settings needed by this example. */
  readonly settings?: { readonly sh?: Readonly<Record<string, unknown>> };
  readonly dialect?: string;
  readonly minBashVersion?: string;
  readonly convention?: 'commentPragma';
  readonly filename?: string;
  readonly findings?: number;
  readonly messageIds?: readonly string[];
  readonly output?: string;
  readonly suggestionOutputs?: readonly string[];
}

/** One runnable fence of one rule page.
 *
 * @internal
 */
export interface DocExample {
  /** Page path relative to `docs/rules/`, e.g. `no-eval.md` or `compat/no-mapfile.md`. */
  readonly page: string;
  readonly heading: ExampleHeading;
  /** One-based position of the fence among the `sh` fences under the same heading. */
  readonly ordinal: number;
  /** One-based line of the opening fence, for error messages. */
  readonly line: number;
  readonly code: string;
  readonly annotation: ExampleAnnotation;
}

/** A named reason a fence is not executed; it must match a fence that exists.
 *
 * @internal
 */
export interface ExampleExemption {
  readonly page: string;
  readonly heading: ExampleHeading;
  readonly ordinal: number;
  readonly reason: string;
}

/** Keys valid on both headings. */
const COMMON_KEYS = [
  'settings',
  'options',
  'dialect',
  'minBashVersion',
  'convention',
  'filename',
] as const;
/** Keys that only make sense when the example is expected to report. */
const INCORRECT_ONLY_KEYS = ['findings', 'messageIds', 'output', 'suggestionOutputs'] as const;

const ANNOTATION = /^<!--\s*example:\s*(.*?)\s*-->$/u;

/**
 * Parses and validates one annotation payload. Throws, naming the page and line, so a bad
 * annotation fails the suite rather than being ignored.
 */
function parseAnnotation(
  payload: string,
  heading: ExampleHeading,
  where: string,
  extraKeys: readonly string[] = [],
): ExampleAnnotation {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    throw new Error(`${where}: example annotation is not valid JSON: ${payload}`);
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${where}: example annotation must be a JSON object`);
  }
  const allowed: readonly string[] =
    heading === 'Incorrect'
      ? [...COMMON_KEYS, ...INCORRECT_ONLY_KEYS]
      : [...COMMON_KEYS, ...extraKeys];
  for (const key of Object.keys(parsed)) {
    if (!allowed.includes(key)) {
      throw new Error(`${where}: example annotation key "${key}" is not allowed under ${heading}`);
    }
  }
  return parsed;
}

const IGNORE = /^<!--\s*example-ignore:\s*(.*?)\s*-->$/u;

/**
 * Whether the fence opening at `fenceLine` carries an `example-ignore` annotation, which exempts a
 * non-`sh` fence under an example heading from execution. The payload must be `{"reason": "..."}`
 * with a non-empty reason and nothing else; anything malformed throws so the escape hatch cannot
 * be used without saying why.
 */
function hasIgnoreAnnotation(lines: readonly string[], fenceLine: number, where: string): boolean {
  let above = fenceLine - 1;
  while (above >= 0 && lines[above].trim() === '') {
    above -= 1;
  }
  const match = above >= 0 ? IGNORE.exec(lines[above].trim()) : null;
  if (!match) {
    return false;
  }
  let payload: unknown;
  try {
    payload = JSON.parse(match[1]);
  } catch {
    throw new Error(`${where}: example-ignore annotation is not valid JSON: ${match[1]}`);
  }
  const reason = (payload as { reason?: unknown } | null)?.reason;
  if (
    typeof payload !== 'object' ||
    Object.keys(payload).join() !== 'reason' ||
    typeof reason !== 'string' ||
    reason.trim() === ''
  ) {
    throw new Error(`${where}: example-ignore must be exactly {"reason": "<why>"} with a reason`);
  }
  return true;
}

/**
 * Every `sh` fence under a page's `### Incorrect` and `### Correct` headings, in document order.
 * A fence belongs to the nearest preceding heading of level 2 or 3. Fences elsewhere on the page
 * (config snippets) are not examples. A fence under those headings that is not exactly `sh` throws
 * unless an `example-ignore` annotation with a reason sits above it.
 *
 * @internal
 */
export function extractExamples(page: string, markdown: string): DocExample[] {
  const lines = markdown.split('\n');
  const examples: DocExample[] = [];
  const counts: Record<ExampleHeading, number> = { Incorrect: 0, Correct: 0 };
  let heading: ExampleHeading | null = null;
  /** The marker that closes the non-example fence being skipped, or null outside one. */
  let skipUntil: string | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (skipUntil !== null) {
      if (line.startsWith(skipUntil)) {
        skipUntil = null;
      }
      continue;
    }
    const headingMatch = /^(#{2,3}) (.*)$/u.exec(line);
    if (headingMatch) {
      const text = headingMatch[2].trim();
      heading =
        headingMatch[1] === '###' && (text === 'Incorrect' || text === 'Correct') ? text : null;
      continue;
    }
    const marker = /^(```|~~~)/u.exec(line)?.[1];
    if (marker === undefined) {
      continue;
    }
    if (line.trim() !== '```sh') {
      // Outside the example headings a non-sh fence is just a config snippet. Under them it would
      // silently leave the checks, so it must say why it is not an example.
      if (heading !== null && !hasIgnoreAnnotation(lines, i, `${page}:${String(i + 1)}`)) {
        throw new Error(
          `${page}:${String(i + 1)}: fence "${line.trim()}" under ### ${heading} is not "sh", so it would not be run; ` +
            'use an sh fence, or put an example-ignore annotation with a reason above it',
        );
      }
      skipUntil = marker;
      continue;
    }
    if (heading === null) {
      skipUntil = marker;
      continue;
    }
    const close = lines.indexOf('```', i + 1);
    if (close === -1) {
      throw new Error(`${page}:${String(i + 1)}: unterminated code fence`);
    }
    let above = i - 1;
    while (above >= 0 && lines[above].trim() === '') {
      above -= 1;
    }
    const match = above >= 0 ? ANNOTATION.exec(lines[above].trim()) : null;
    counts[heading] += 1;
    examples.push({
      page,
      heading,
      ordinal: counts[heading],
      line: i + 1,
      code: `${lines.slice(i + 1, close).join('\n')}\n`,
      annotation: match ? parseAnnotation(match[1], heading, `${page}:${String(above + 1)}`) : {},
    });
    i = close;
  }
  return examples;
}

/** What `partitionExemptions` found.
 *
 * @internal
 */
export interface ExemptionOutcome {
  /** Fences to execute: every example not named by an exemption. */
  readonly runnable: readonly DocExample[];
  /** Exemptions that name no fence, or give no reason. Both lists empty means the set is sound. */
  readonly unused: readonly string[];
}

/** Human-readable name of a fence, shared by exemptions and failure messages.
 *
 * @internal
 */
export function exampleName(example: Pick<DocExample, 'page' | 'heading' | 'ordinal'>): string {
  return `${example.page} ${example.heading} #${String(example.ordinal)}`;
}

/**
 * Removes exempted fences from the examples to run. An exemption that matches no fence (the page
 * changed, or the exemption was a typo) or states no reason is reported rather than ignored, so the
 * exemption list can only shrink toward the truth.
 *
 * @internal
 */
export function partitionExemptions(
  examples: readonly DocExample[],
  exemptions: readonly ExampleExemption[],
): ExemptionOutcome {
  const names = new Set(examples.map(exampleName));
  const exempted = new Set(exemptions.map(exampleName));
  const unused = exemptions
    .filter((exemption) => !names.has(exampleName(exemption)) || exemption.reason.trim() === '')
    .map(exampleName);
  return { runnable: examples.filter((example) => !exempted.has(exampleName(example))), unused };
}

/**
 * Pages that would be left without a runnable fence under each heading. A page whose Incorrect or
 * Correct examples are all missing or all exempt promises nothing that is checked.
 *
 * @internal
 */
export function pagesMissingExamples(
  pages: readonly string[],
  runnable: readonly DocExample[],
): string[] {
  const missing: string[] = [];
  for (const page of pages) {
    for (const heading of ['Incorrect', 'Correct'] as const) {
      if (!runnable.some((example) => example.page === page && example.heading === heading)) {
        missing.push(`${page} ${heading}`);
      }
    }
  }
  return missing;
}

/** One data row of the autofix table on the `require-shebang` page.
 *
 * @internal
 */
export interface ShebangFixRow {
  readonly dialect: string;
  readonly style: 'env' | 'absolute';
  readonly line: string;
}

/**
 * Reads the `| dialect | env | absolute |` table under `### Autofix`: each backticked cell is an
 * inserted shebang line, so the table is data a test can check rather than prose.
 *
 * @internal
 */
export function parseShebangFixTable(markdown: string): ShebangFixRow[] {
  const section = markdown.split('### Autofix')[1]?.split(/\n#{2,3} /u)[0] ?? '';
  const rows: ShebangFixRow[] = [];
  for (const line of section.split('\n')) {
    const cells = line.split('|').map((cell) => cell.trim());
    const [, dialectCell, envCell, absoluteCell] = cells;
    const tick = /^`([^`]+)`/u;
    if (cells.length < 4) {
      continue;
    }
    const dialect = tick.exec(dialectCell)?.[1];
    const env = tick.exec(envCell)?.[1];
    const absolute = tick.exec(absoluteCell)?.[1];
    if (dialect !== undefined && env?.startsWith('#!') && absolute?.startsWith('#!')) {
      rows.push(
        { dialect, style: 'env', line: env },
        { dialect, style: 'absolute', line: absolute },
      );
    }
  }
  return rows;
}

/** A before/after pair shown outside the Incorrect and Correct headings.
 *
 * @internal
 */
export interface DocTransform {
  readonly page: string;
  /** One-based position among the page's transform fences. */
  readonly ordinal: number;
  readonly line: number;
  /** Whether the rewrite is the rule's first suggestion or its autofix. */
  readonly kind: 'suggestion' | 'fix';
  readonly before: string;
  readonly after: string;
  readonly annotation: ExampleAnnotation;
}

const TRANSFORM = /^<!--\s*transform:\s*(.*?)\s*-->$/u;
/** The line that separates a transform fence's source from its result. */
const TRANSFORM_SEPARATOR = /^# (?:becomes|after)$/u;

/**
 * Every `<!-- transform: ... -->` fence on a page. The comment must be followed (past blank lines)
 * by an `sh` fence (indented if it sits in a list item) holding exactly one separator line; anything else is an error so a broken
 * transform cannot silently stop being tested.
 *
 * @internal
 */
export function extractTransforms(page: string, markdown: string): DocTransform[] {
  const lines = markdown.split('\n');
  const transforms: DocTransform[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const match = TRANSFORM.exec(lines[i].trim());
    if (!match) {
      continue;
    }
    const where = `${page}:${String(i + 1)}`;
    let fence = i + 1;
    while (fence < lines.length && lines[fence].trim() === '') {
      fence += 1;
    }
    // A fence nested in a list item is indented; its body is indented by the same amount.
    const indent = /^\s*/u.exec(lines[fence] ?? '')?.[0] ?? '';
    const close = lines.indexOf(`${indent}\`\`\``, fence + 1);
    if (lines[fence]?.trim() !== '```sh' || close === -1) {
      throw new Error(`${where}: a transform annotation must be followed by an sh fence`);
    }
    const body = lines
      .slice(fence + 1, close)
      .map((line) => (line.startsWith(indent) ? line.slice(indent.length) : line))
      .filter((line) => line !== '# before');
    const separators = body.flatMap((line, index) =>
      TRANSFORM_SEPARATOR.test(line) ? [index] : [],
    );
    if (separators.length !== 1) {
      throw new Error(
        `${where}: a transform fence needs exactly one "# becomes" or "# after" line`,
      );
    }
    const { kind, ...rest } = parseAnnotation(match[1], 'Correct', where, [
      ...COMMON_KEYS,
      'kind',
    ]) as ExampleAnnotation & { kind?: string };
    if (kind !== 'suggestion' && kind !== 'fix') {
      throw new Error(`${where}: transform "kind" must be "suggestion" or "fix"`);
    }
    const trim = (parts: readonly string[]): string =>
      `${parts.join('\n').replace(/^\n+|\n+$/gu, '')}\n`;
    transforms.push({
      page,
      ordinal: transforms.length + 1,
      line: fence + 1,
      kind,
      before: trim(body.slice(0, separators[0])),
      after: trim(body.slice(separators[0] + 1)),
      annotation: rest,
    });
    i = close;
  }
  return transforms;
}

/** How a rule page's `Fixable` cell classifies the rule's editor/CLI fixes.
 *
 * @internal
 */
export type FixableClaim = 'none' | 'suggestions' | 'autofix';

/** The facts a rule page's summary table states about presets and fixes.
 *
 * @internal
 */
export interface RuleTableClaims {
  /** Backticked preset names in the `Configs` cell, with the severity if one follows in parentheses. */
  readonly configs: readonly { readonly name: string; readonly severity: string | null }[];
  readonly fixable: FixableClaim;
}

/**
 * Reads the page's `| Configs | Fixable | Languages |` summary table. The `Fixable` cell opens with a
 * closed vocabulary: `not fixable`, `suggestions` or `autofix`. A table that does not fit that shape
 * is an error, so a reworded cell cannot silently drop out of the check.
 *
 * @internal
 */
export function parseRuleTable(page: string, markdown: string): RuleTableClaims {
  const lines = markdown.split('\n');
  const header = lines.findIndex((line) => /^\|\s*Configs\s*\|\s*Fixable\s*\|/u.test(line));
  const row = header === -1 ? undefined : lines[header + 2];
  if (row === undefined) {
    throw new Error(`${page}: no "Configs | Fixable | Languages" summary table`);
  }
  const [, configsCell = '', fixableCell = ''] = row.split(/(?<!\\)\|/u).map((cell) => cell.trim());
  const fixable: FixableClaim | null = fixableCell.startsWith('not fixable')
    ? 'none'
    : fixableCell.startsWith('suggestions')
      ? 'suggestions'
      : fixableCell.startsWith('autofix')
        ? 'autofix'
        : null;
  if (fixable === null) {
    throw new Error(
      `${page}: Fixable cell must start with "not fixable", "suggestions" or "autofix"`,
    );
  }
  // Parentheticals other than a bare severity are asides ("inert until a `wrapper` is configured").
  const presets = configsCell.replace(/\((?!`?(?:warn|error)`?\))[^)]*\)/gu, '');
  const configs = [...presets.matchAll(/`([^`]+)`(?:\s*\(`?(warn|error)`?\))?/gu)].map((match) => ({
    name: match[1],
    severity: match[2] || null,
  }));
  return { configs, fixable };
}
