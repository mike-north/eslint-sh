/**
 * Issue #198: the `sh` examples on every rule page are executed. Each fence under `### Incorrect`
 * must make its rule report, and each under `### Correct` must leave it silent, when linted with
 * the options and dialect the page documents (see `rule-doc-examples.ts` for the annotation that
 * carries them). The lint goes through the built plugin (`dist/index.js`, the module a consumer's
 * import resolves to) and ESLint's public `ESLint#lintText`, so a page cannot drift from the
 * shipped rule while every other test passes.
 *
 * The extraction, exemption bookkeeping and table parsing are unit-tested on synthetic pages first,
 * so the gate is shown to fail when it should.
 *
 * @see ../docs/rules/_template.md — where page authors learn the annotation
 */
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import {
  docsPagePaths,
  type DocExample,
  type ExampleExemption,
  exampleName,
  extractExamples,
  extractTransforms,
  parseRuleTable,
  pagesMissingExamples,
  parseShebangFixTable,
  partitionExemptions,
} from './rule-doc-examples.js';

const packageDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const docsRulesDir = join(packageDir, 'docs', 'rules');

/**
 * Fences deliberately not executed, each with the reason. Empty: every example on every page runs.
 * An entry that names no fence fails the suite, so this list cannot go stale.
 */
const EXEMPTIONS: readonly ExampleExemption[] = [];

/** The built plugin object, loaded the way a consumer's `import` resolves it. */
async function loadBuiltPlugin(): Promise<Record<string, unknown>> {
  const entry = pathToFileURL(join(packageDir, 'dist', 'index.js')).href;
  const module = (await import(entry)) as { default: Record<string, unknown> };
  return module.default;
}

/** Everything a lint of one example produced, reduced to what the page can claim. */
interface ExampleRun {
  /** Messages from the rule under test. */
  readonly findings: readonly Linter.LintMessage[];
  /** Messages with no rule id: parse errors and the like, never acceptable in an example. */
  readonly fatals: readonly Linter.LintMessage[];
  /** The source after applying every autofix. */
  readonly fixedSource: string;
  /** The source after applying each suggestion of the first finding. */
  readonly suggestionSources: readonly string[];
}

/** Applies one `{ range, text }` edit, the shape of an ESLint fix, to `source`. */
function applyEdit(source: string, fix: { range: [number, number]; text: string }): string {
  return source.slice(0, fix.range[0]) + fix.text + source.slice(fix.range[1]);
}

/**
 * Lints `code` with only `ruleName` enabled, at the options, dialect and convention in
 * `annotation`, through the public `ESLint` class against the built plugin.
 */
async function runExample(
  plugin: Record<string, unknown>,
  commentPragma: unknown,
  ruleName: string,
  code: string,
  annotation: DocExample['annotation'],
  extra: { fix?: boolean } = {},
): Promise<{ results: ESLint.LintResult[] }> {
  const filename = annotation.filename ?? 'example.sh';
  const eslint = new ESLint({
    cwd: tmpdir(),
    overrideConfigFile: true,
    fix: extra.fix === true,
    overrideConfig: [
      {
        files: ['**/*.sh', '**/*.bash'],
        plugins: { sh: plugin },
        language: 'sh/sh',
        // Examples run one rule, so directives may name rules the harness leaves off.
        linterOptions: { reportUnusedDisableDirectives: 'off' },
        languageOptions: {
          ...(annotation.dialect === undefined ? {} : { dialect: annotation.dialect }),
          ...(annotation.minBashVersion === undefined
            ? {}
            : { minBashVersion: annotation.minBashVersion }),
        },
        settings: {
          ...annotation.settings,
          sh: {
            ...annotation.settings?.sh,
            ...(annotation.convention === undefined
              ? {}
              : { declarationConvention: commentPragma }),
          },
        },
        rules: {
          [`sh/${ruleName}`]:
            annotation.options === undefined ? 'error' : ['error', annotation.options],
        },
      },
    ],
  });
  return { results: await eslint.lintText(code, { filePath: join(tmpdir(), filename) }) };
}

/** Lints one example and gathers findings, fatals, the autofixed source and suggestion outputs. */
async function lintExample(
  plugin: Record<string, unknown>,
  commentPragma: unknown,
  example: DocExample,
): Promise<ExampleRun> {
  const ruleName = example.page.slice(0, -'.md'.length);
  const { results } = await runExample(
    plugin,
    commentPragma,
    ruleName,
    example.code,
    example.annotation,
  );
  const messages = results[0].messages;
  const fixed = await runExample(
    plugin,
    commentPragma,
    ruleName,
    example.code,
    example.annotation,
    {
      fix: true,
    },
  );
  const first = messages.find((message) => message.ruleId === `sh/${ruleName}`);
  return {
    findings: messages.filter((message) => message.ruleId === `sh/${ruleName}`),
    fatals: messages.filter((message) => message.ruleId === null),
    fixedSource: fixed.results[0].output ?? example.code,
    suggestionSources: (first?.suggestions ?? []).map((suggestion) =>
      applyEdit(example.code, suggestion.fix),
    ),
  };
}

describe('example extraction', () => {
  const page = [
    '# `sh/demo`',
    '',
    '```js',
    '// ### Incorrect is not a heading inside a fence',
    '```',
    '',
    '## Examples',
    '',
    '### Incorrect',
    '',
    'With the option:',
    '',
    '<!-- example: {"options": {"limit": 2}, "findings": 1} -->',
    '',
    '```sh',
    'a',
    'b',
    '```',
    '',
    '```sh',
    'c',
    '```',
    '',
    '### Correct',
    '',
    '<!-- example-ignore: {"reason": "not shell"} -->',
    '```js',
    'not shell',
    '```',
    '',
    '```sh',
    'd',
    '```',
    '',
    '## When not to use it',
    '',
    '```sh',
    'e',
    '```',
  ].join('\n');

  it('retains nested shared settings and a Bash floor for an executable example', () => {
    const settings = { sh: { transparentWrappers: ['with-retry'] } };
    const annotation = { settings, dialect: 'bash', minBashVersion: '3.2' };
    const markdown = `### Incorrect\n<!-- example: ${JSON.stringify(annotation)} -->\n\`\`\`sh\nwith-retry eval x\n\`\`\`\n`;
    expect(extractExamples('no-eval.md', markdown)[0].annotation).toEqual(annotation);
  });

  it('collects only sh fences under the Incorrect and Correct headings, in order', () => {
    expect(
      extractExamples('demo.md', page).map((e) => [e.heading, e.ordinal, e.code, e.line]),
    ).toEqual([
      ['Incorrect', 1, 'a\nb\n', 15],
      ['Incorrect', 2, 'c\n', 20],
      ['Correct', 1, 'd\n', 31],
    ]);
  });

  it('attaches the annotation above a fence, across blank lines, to that fence only', () => {
    expect(extractExamples('demo.md', page).map((e) => e.annotation)).toEqual([
      { options: { limit: 2 }, findings: 1 },
      {},
      {},
    ]);
  });

  it('rejects malformed JSON, an unknown key, and an Incorrect-only key under Correct', () => {
    const wrap = (heading: string, annotation: string): string =>
      `### ${heading}\n\n<!-- example: ${annotation} -->\n\n\`\`\`sh\nx\n\`\`\`\n`;
    expect(() => extractExamples('p.md', wrap('Incorrect', '{oops'))).toThrow(/not valid JSON/);
    expect(() => extractExamples('p.md', wrap('Incorrect', '{"bogus": 1}'))).toThrow(
      /key "bogus" is not allowed under Incorrect/,
    );
    expect(() => extractExamples('p.md', wrap('Correct', '{"findings": 1}'))).toThrow(
      /key "findings" is not allowed under Correct/,
    );
    expect(() => extractExamples('p.md', wrap('Correct', '[1]'))).toThrow(/must be a JSON object/);
  });

  it('rejects a non-sh fence under Incorrect or Correct, however it is labelled', () => {
    for (const heading of ['Incorrect', 'Correct']) {
      for (const open of ['```bash', '```shell', '```text', '```', '```sh title=x', '~~~sh']) {
        const close = open.startsWith('~') ? '~~~' : '```';
        expect(
          () => extractExamples('p.md', `### ${heading}\n\n${open}\nx\n${close}\n`),
          `${heading} ${open}`,
        ).toThrow(/is not "sh"/);
      }
    }
  });

  it('allows a non-sh fence only with an example-ignore annotation that gives a reason', () => {
    const wrap = (annotation: string): string =>
      `### Correct\n\n${annotation}\n\n\`\`\`text\nx\n\`\`\`\n\n\`\`\`sh\ny\n\`\`\`\n`;
    expect(
      extractExamples('p.md', wrap('<!-- example-ignore: {"reason": "program output"} -->')).map(
        (e) => e.code,
      ),
    ).toEqual(['y\n']);
    for (const bad of [
      '<!-- example-ignore: {"reason": ""} -->',
      '<!-- example-ignore: {} -->',
      '<!-- example-ignore: {"reason": "r", "extra": 1} -->',
      '<!-- example-ignore: nope -->',
    ]) {
      expect(() => extractExamples('p.md', wrap(bad)), bad).toThrow(/example-ignore/);
    }
  });

  it('still skips non-sh fences outside the example headings', () => {
    expect(
      extractExamples('p.md', '## Options\n\n```text\nx\n```\n\n### Correct\n\n```sh\ny\n```\n')
        .length,
    ).toBe(1);
  });

  it('rejects an unterminated fence', () => {
    expect(() => extractExamples('p.md', '### Correct\n\n```sh\nx\n')).toThrow(/unterminated/);
  });
});

describe('transform extraction', () => {
  const wrap = (annotation: string, body: string): string =>
    `text\n\n<!-- transform: ${annotation} -->\n\n\`\`\`sh\n${body}\n\`\`\`\n`;

  it('splits a fence at "# becomes" into source and expected result', () => {
    expect(
      extractTransforms(
        'p.md',
        wrap('{"kind": "suggestion", "dialect": "bash"}', 'a\n# becomes\nb\nc'),
      ),
    ).toEqual([
      {
        page: 'p.md',
        ordinal: 1,
        line: 5,
        kind: 'suggestion',
        before: 'a\n',
        after: 'b\nc\n',
        annotation: { dialect: 'bash' },
      },
    ]);
  });

  it('accepts the "# before" / "# after" spelling and drops the "# before" marker', () => {
    const [transform] = extractTransforms(
      'p.md',
      wrap('{"kind": "fix"}', '# before\nf() {\n  x=1\n}\n\n# after\nf() {\n  local x\n}'),
    );
    expect([transform.before, transform.after]).toEqual([
      'f() {\n  x=1\n}\n',
      'f() {\n  local x\n}\n',
    ]);
  });

  it('rejects a missing separator, an unknown kind, and a comment with no fence', () => {
    expect(() => extractTransforms('p.md', wrap('{"kind": "fix"}', 'a'))).toThrow(/exactly one/);
    expect(() => extractTransforms('p.md', wrap('{"kind": "x"}', 'a\n# becomes\nb'))).toThrow(
      /kind/,
    );
    expect(() =>
      extractTransforms('p.md', '<!-- transform: {"kind": "fix"} -->\n\ntext\n'),
    ).toThrow(/followed by an sh fence/);
  });
});

describe('rule table parsing', () => {
  const table = (configs: string, fixable: string): string =>
    `| Configs | Fixable | Languages |\n| --- | --- | --- |\n| ${configs} | ${fixable} | \`sh/sh\` |\n`;

  it('reads preset names, stated severities, and the fixable keyword', () => {
    expect(
      parseRuleTable(
        'p.md',
        table(
          '`recommended` (warn), `agent-authored` (error)',
          'suggestions (append `\\|\\| exit`)',
        ),
      ),
    ).toEqual({
      configs: [
        { name: 'recommended', severity: 'warn' },
        { name: 'agent-authored', severity: 'error' },
      ],
      fixable: 'suggestions',
    });
    expect(parseRuleTable('p.md', table('`bash-3.2`', 'not fixable')).configs).toEqual([
      { name: 'bash-3.2', severity: null },
    ]);
    expect(
      parseRuleTable('p.md', table('`recommended`', 'autofix (missing shebang only)')).fixable,
    ).toBe('autofix');
  });

  it('rejects a page with no table or an unrecognised Fixable cell', () => {
    expect(() => parseRuleTable('p.md', '# nothing')).toThrow(/no "Configs/);
    expect(() => parseRuleTable('p.md', table('`recommended`', 'sometimes'))).toThrow(
      /Fixable cell/,
    );
  });
});

describe('exemption bookkeeping', () => {
  const examples = extractExamples(
    'demo.md',
    '### Incorrect\n\n```sh\na\n```\n\n```sh\nb\n```\n\n### Correct\n\n```sh\nc\n```\n',
  );
  const exempt = (ordinal: number, reason: string): ExampleExemption => ({
    page: 'demo.md',
    heading: 'Incorrect',
    ordinal,
    reason,
  });

  it('removes an exempted fence from the runnable set', () => {
    const outcome = partitionExemptions(examples, [exempt(2, 'needs a second file')]);
    expect(outcome.runnable.map(exampleName)).toEqual([
      'demo.md Incorrect #1',
      'demo.md Correct #1',
    ]);
    expect(outcome.unused).toEqual([]);
  });

  it('reports an exemption that names no fence', () => {
    expect(partitionExemptions(examples, [exempt(3, 'gone')]).unused).toEqual([
      'demo.md Incorrect #3',
    ]);
  });

  it('reports an exemption that gives no reason', () => {
    expect(partitionExemptions(examples, [exempt(1, '  ')]).unused).toEqual([
      'demo.md Incorrect #1',
    ]);
  });

  it('reports a page whose fences under a heading are all missing or exempt', () => {
    const { runnable } = partitionExemptions(examples, [exempt(1, 'r'), exempt(2, 'r')]);
    expect(pagesMissingExamples(['demo.md', 'empty.md'], runnable)).toEqual([
      'demo.md Incorrect',
      'empty.md Incorrect',
      'empty.md Correct',
    ]);
  });
});

describe('the require-shebang autofix table parser', () => {
  it('reads each dialect row into an env and an absolute shebang line', () => {
    const markdown = [
      '### Autofix',
      '',
      '| `dialect` | env | absolute |',
      '| --- | --- | --- |',
      '| `bash` (default) | `#!/usr/bin/env bash` | `#!/bin/bash` |',
      '| `posix` | `#!/usr/bin/env sh` | `#!/bin/sh` |',
      '',
      '## Options',
      '| `x` | `#!/not/in/section` | `#!/nope` |',
    ].join('\n');
    expect(parseShebangFixTable(markdown)).toEqual([
      { dialect: 'bash', style: 'env', line: '#!/usr/bin/env bash' },
      { dialect: 'bash', style: 'absolute', line: '#!/bin/bash' },
      { dialect: 'posix', style: 'env', line: '#!/usr/bin/env sh' },
      { dialect: 'posix', style: 'absolute', line: '#!/bin/sh' },
    ]);
  });
});

describe('rule docs examples run against the built plugin (issue #198)', async () => {
  const pages = docsPagePaths(docsRulesDir).filter(
    (path) => path.endsWith('.md') && !path.startsWith('_') && path !== 'README.md',
  );
  const examples = pages.flatMap((page) =>
    extractExamples(page, readFileSync(join(docsRulesDir, page), 'utf8')),
  );
  const { runnable, unused } = partitionExemptions(examples, EXEMPTIONS);
  const plugin = await loadBuiltPlugin();
  const commentPragma = (
    (await import(pathToFileURL(join(packageDir, 'dist', 'index.js')).href)) as {
      commentPragma: unknown;
    }
  ).commentPragma;

  it('has no exemption that matches no fence or lacks a reason', () => {
    expect(unused).toEqual([]);
  });

  it('gives every page at least one runnable Incorrect and one runnable Correct example', () => {
    expect(pagesMissingExamples(pages, runnable)).toEqual([]);
  });

  it.each(runnable.map((example) => [exampleName(example), example] as const))(
    '%s',
    async (_name, example) => {
      const run = await lintExample(plugin, commentPragma, example);
      const { annotation } = example;
      expect(
        run.fatals.map((m) => m.message),
        'parse errors',
      ).toEqual([]);
      if (example.heading === 'Correct') {
        expect(run.findings.map((m) => [m.line, m.column, m.messageId])).toEqual([]);
        return;
      }
      expect(run.findings.length, 'findings').toBeGreaterThan(0);
      if (annotation.findings !== undefined) {
        expect(run.findings.length).toBe(annotation.findings);
      }
      if (annotation.messageIds !== undefined) {
        expect(run.findings.map((m) => m.messageId)).toEqual(annotation.messageIds);
      }
      if (annotation.output !== undefined) {
        expect(run.fixedSource).toBe(annotation.output);
      }
      if (annotation.suggestionOutputs !== undefined) {
        expect(run.suggestionSources).toEqual(annotation.suggestionOutputs);
      }
    },
    30_000,
  );

  it.each(
    pages.flatMap((page) =>
      extractTransforms(page, readFileSync(join(docsRulesDir, page), 'utf8')).map(
        (transform) => [`${page} transform #${String(transform.ordinal)}`, transform] as const,
      ),
    ),
  )(
    '%s',
    async (_name, transform) => {
      const ruleName = transform.page.slice(0, -'.md'.length);
      const options = { ...transform.annotation, filename: transform.annotation.filename };
      const { results } = await runExample(
        plugin,
        commentPragma,
        ruleName,
        transform.before,
        options,
        {
          fix: transform.kind === 'fix',
        },
      );
      if (transform.kind === 'fix') {
        expect(results[0].output).toBe(transform.after);
        return;
      }
      const finding = results[0].messages.find((m) => m.ruleId === `sh/${ruleName}`);
      const [suggestion] = finding?.suggestions ?? [];
      expect(suggestion, 'a suggestion').toBeDefined();
      expect(applyEdit(transform.before, suggestion.fix)).toBe(transform.after);
    },
    30_000,
  );

  it.each(pages.map((page) => [page] as const))(
    "%s's summary table matches the rule's presets and fixes",
    (page) => {
      const ruleName = page.slice(0, -'.md'.length);
      const claims = parseRuleTable(page, readFileSync(join(docsRulesDir, page), 'utf8'));
      const rule = (
        plugin.rules as Record<string, { meta: { fixable?: string; hasSuggestions?: boolean } }>
      )[ruleName];
      const configs = plugin.configs as Record<string, { rules?: Record<string, unknown> }>;
      const entry = (preset: string): unknown => configs[preset].rules?.[`sh/${ruleName}`];
      const severityOf = (value: unknown): unknown => (Array.isArray(value) ? value[0] : value);

      expect(
        rule.meta.fixable !== undefined
          ? 'autofix'
          : rule.meta.hasSuggestions
            ? 'suggestions'
            : 'none',
      ).toBe(claims.fixable);
      for (const preset of Object.keys(configs)) {
        const named = claims.configs.find((config) => config.name === preset);
        expect(entry(preset) !== undefined, `${preset} membership`).toBe(named !== undefined);
        if (named?.severity) {
          expect(severityOf(entry(preset)), `${preset} severity`).toBe(named.severity);
        }
      }
      for (const config of claims.configs) {
        expect(Object.keys(configs), 'preset names').toContain(config.name);
      }
    },
  );

  it('inserts the shebang line the require-shebang autofix table names, per dialect and style', async () => {
    const rows = parseShebangFixTable(
      readFileSync(join(docsRulesDir, 'require-shebang.md'), 'utf8'),
    );
    expect(rows.map((row) => `${row.dialect}/${row.style}`)).toEqual([
      'bash/env',
      'bash/absolute',
      'posix/env',
      'posix/absolute',
      'mksh/env',
      'mksh/absolute',
      'zsh/env',
      'zsh/absolute',
      'bats/env',
      'bats/absolute',
    ]);
    for (const row of rows) {
      const { results } = await runExample(
        plugin,
        commentPragma,
        'require-shebang',
        'echo hi\n',
        { dialect: row.dialect, options: { style: row.style } },
        { fix: true },
      );
      expect(results[0].output, `${row.dialect}/${row.style}`).toBe(`${row.line}\necho hi\n`);
    }
  }, 30_000);
});
