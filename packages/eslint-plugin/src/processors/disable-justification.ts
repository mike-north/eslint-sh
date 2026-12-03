import { createHash } from 'node:crypto';
import type { LintMessage, Processor } from '@eslint/core';
import { ConfigCommentParser } from '@eslint/plugin-kit';
import type { ShellSourceCode } from '../language/shell-source-code.js';
import type { ShellComment } from '../language/syntax-view.js';
import { readPackageVersion } from '../version.js';

const name = 'require-disable-justification';
const ruleId = `sh/${name}`;
const version = readPackageVersion();
const commentParser = new ConfigCommentParser();
const hasReasonText = /[^\s\p{White_Space}]/u;

/** Captures diagnostics during one unchanged shell block's synchronous lint. */
interface PendingCheck {
  readonly processor: Processor;
  readonly rules: readonly string[] | undefined;
  findings?: LintMessage[];
}

/**
 * ESLint calls preprocess, constructs the source code for the unchanged block,
 * and calls postprocess synchronously. The per-file stack lets nested lint
 * calls collect their own findings. Pending checks retain diagnostics only.
 */
const pending = new Map<string, PendingCheck[]>();

function removePending(filename: string, check: PendingCheck): void {
  const checks = pending.get(filename);
  if (!checks) return;
  const index = checks.lastIndexOf(check);
  if (index !== -1) checks.splice(index, 1);
  if (checks.length === 0) pending.delete(filename);
}

/**
 * An empty directive list disables every selected rule. Named directives use
 * the same comma and quote handling as ESLint's suppression pipeline.
 */
function matchesDirective(value: string, rules: readonly string[] | undefined): boolean {
  if (rules === undefined) return true;
  const ids = Object.keys(commentParser.parseListConfig(value));
  return (
    ids.length === 0 ||
    rules.some((rule) =>
      rule.endsWith('*') ? ids.some((id) => id.startsWith(rule.slice(0, -1))) : ids.includes(rule),
    )
  );
}

/**
 * Uses the actual linted source and its language options. Findings are held
 * outside ESLint's rule pass and appended after suppression and unused-directive
 * accounting. The comment location is independent of the unused fix range.
 *
 * @internal
 */
export function collectDisableJustificationFindings(
  filename: string,
  sourceCode: ShellSourceCode,
): void {
  const check = pending.get(filename)?.at(-1);
  if (!check || check.findings) return;
  const findings: LintMessage[] = [];
  if (check.rules?.length !== 0) {
    for (const directive of sourceCode.getDisableDirectives().directives) {
      if (directive.type === 'enable' || hasReasonText.test(directive.justification ?? ''))
        continue;
      if (!matchesDirective(directive.value, check.rules)) continue;
      // ShellSourceCode builds each directive from a projected shell comment.
      const { start, end } = sourceCode.getLoc(directive.node as ShellComment);
      findings.push({
        ruleId,
        message: 'Explain this disable directive with a justification after "--".',
        severity: 2,
        line: start.line,
        column: start.column,
        endLine: end.line,
        endColumn: end.column,
      });
    }
  }
  check.findings = findings;
}

/** Ensures a malformed factory option cannot silently skip the directive check. */
function isRuleSelection(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) &&
    Array.from<unknown>(value).every((rule) => typeof rule === 'string' && rule.trim() !== '')
  );
}

/**
 * Creates a shell processor that requires reasons on inline disable directives.
 * Use with `language: 'sh/sh'`. Omit `rules` to check all directives, or
 * supply exact ESLint rule IDs or literal prefixes ending in `*`.
 *
 * @public
 */
export function createDisableJustificationProcessor(
  options: { readonly rules?: readonly string[] } = {},
): Processor {
  const { rules: configured } = options;
  if (configured !== undefined && !isRuleSelection(configured)) {
    throw new TypeError(
      'createDisableJustificationProcessor: rules must be an array of nonempty strings.',
    );
  }
  const rules = configured === undefined ? undefined : [...configured];
  // ESLint's config cache serializes processor metadata rather than closures.
  const fingerprint =
    rules === undefined
      ? ''
      : '/' + createHash('sha256').update(JSON.stringify(rules)).digest('hex');
  const processor: Processor = {
    meta: { name: `eslint-sh/${name}${fingerprint}`, version },
    supportsAutofix: true,
    preprocess(text, filename) {
      const check = { processor, rules };
      const checks = pending.get(filename) ?? [];
      checks.push(check);
      pending.set(filename, checks);
      // A thrown lint aborts before postprocess. Release the orphaned frame
      // once the synchronous lint stack unwinds.
      queueMicrotask(() => {
        removePending(filename, check);
      });
      return [text];
    },
    postprocess(groups, filename) {
      const check = pending
        .get(filename)
        ?.slice()
        .reverse()
        .find((entry) => entry.processor === processor);
      if (check) removePending(filename, check);
      const messages = groups.flat();
      if (!check?.findings && messages.every((message) => !message.fatal)) {
        throw new TypeError(`${ruleId} requires the eslint-sh shell language.`);
      }
      if (!check?.findings?.length) return messages;
      return [...messages, ...check.findings].sort(
        (a, b) => a.line - b.line || a.column - b.column,
      );
    },
  };
  return processor;
}
