/**
 * `sh/no-secret-env-reads`: a heuristic screen for reads of secret-shaped
 * environment variables (`$GITHUB_TOKEN`, `${DB_PASSWORD}`) outside the
 * commands a project has vetted to receive them.
 *
 * Once a secret is expanded into a command's arguments it is visible to every
 * user on the machine (`ps`, `/proc/<pid>/cmdline`) and tends to end up in
 * logs and `set -x` traces. The safe pattern is to hand the secret to a child
 * process through that child's own environment, which expands in the parent
 * but never appears in argv: `TOKEN=$GITHUB_TOKEN tool`.
 *
 * Scope, deliberately narrow:
 *
 * - Only reads are inspected: every parameter expansion (`$NAME`, `${NAME…}`)
 *   whose name matches a pattern. Assignments to such names (`API_KEY=…`)
 *   are not expansions, so they are never reported.
 * - An expansion that never yields the value is not a read of the secret: a
 *   length (`${#NAME}`) expands to a number, and an alternate value
 *   (`${NAME:+word}`, `${NAME+word}`) expands to `word` or to nothing. Any
 *   read nested in `word` is its own expansion and is judged on its own.
 * - A read that appears only inside the value of an assignment prefix of a
 *   command that runs (`TOKEN=$GITHUB_TOKEN tool`) is the recommended
 *   pattern and is clean. A read nested deeper (a command substitution in
 *   that value) belongs to the inner command and is judged there.
 * - A read in an argument after the final allow-listed sink command is clean.
 *   Wrapper-owned flags and operands receive no sink exemption. The nearest
 *   enclosing `CallExpr` supplies argv ownership, and its resolved final
 *   command index separates wrapper operands from the sink's arguments.
 * - Matching is a name pattern, not secret detection.
 */
import { AlternateUnset, AlternateUnsetOrNull } from 'sh-ast/analyze';

import { resolveTransparentWrappers } from './resolve-transparent-wrappers.js';
import { createRule } from './create-rule.js';
import { compileUserPattern } from './user-pattern.js';
import type { ShellNode, ShellNodeOf } from '../language/syntax-view.js';

/**
 * The default variable-name patterns, as regex sources. A variable whose name
 * matches any of them is treated as holding a secret. Taken from the rule
 * catalog's default for `no-secret-env-reads`. Case-sensitive on purpose:
 * environment variables are upper-case by convention, and lower-case shell
 * locals such as `cache_key` are not secrets.
 */
const DEFAULT_PATTERNS: readonly string[] = ['(_TOKEN|_SECRET|_PASSWORD|_KEY)$'];

/**
 * The rule's single options object.
 *
 * @internal
 */
export interface NoSecretEnvReadsOptions {
  /**
   * Case-sensitive Unicode regex sources tested against each expanded
   * variable's name. Replaces
   * {@link DEFAULT_PATTERNS} entirely.
   */
  readonly patterns?: readonly string[];
  /** Regex sources added to `patterns`, or to the built-in defaults when it is omitted. */
  readonly additionalPatterns?: readonly string[];
  /**
   * Command names whose own arguments may read a secret-shaped variable. Wrapper-owned operands are still checked normally. A command
   * run by path matches by basename.
   */
  readonly allowedSinks?: readonly string[];
}

/** The operators of `${NAME+word}` and `${NAME:+word}`, which expand `word`, never the value. */
const ALTERNATE_OPERATORS: ReadonlySet<unknown> = new Set([AlternateUnset, AlternateUnsetOrNull]);

/**
 * Whether the expansion `node` can produce the variable's value. A length
 * (`${#NAME}`) produces a number and an alternate value (`${NAME:+word}`)
 * produces `word`, so neither exposes the secret in argv, logs or traces.
 */
function expandsValue(node: ShellNodeOf<'ParamExp'>): boolean {
  return !node.length && !ALTERNATE_OPERATORS.has(node.exp?.op);
}

/** The final path segment of `command`, so `/usr/bin/vault` matches `vault`. */
function basename(command: string): string {
  return command.slice(command.lastIndexOf('/') + 1);
}

/**
 * The `sh/no-secret-env-reads` rule module, registered as
 * `no-secret-env-reads`.
 *
 * @internal
 */
export const noSecretEnvReads = createRule<[NoSecretEnvReadsOptions?], 'secretEnvRead'>({
  name: 'no-secret-env-reads',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow reading secret-shaped environment variables (`*_TOKEN`, `*_SECRET`, …) outside allowed sink commands',
    },
    schema: [
      {
        type: 'object',
        properties: {
          additionalPatterns: {
            type: 'array',
            // Validate with the rule's actual Unicode/case flags in create(),
            // so syntax and safety errors identify the original option and source.
            items: { type: 'string' },
          },
          patterns: {
            type: 'array',
            // The shared compiler validates Unicode syntax and identifies
            // the option index and source; flagless schema checks cannot.
            items: { type: 'string' },
          },
          allowedSinks: {
            type: 'array',
            items: { type: 'string' },
            uniqueItems: true,
          },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      secretEnvRead:
        "'{{name}}' looks like a secret, and expanding it here can expose it in `ps` output, logs, and traces. Pass it to the child process through its environment instead (`TOKEN=${{name}} tool`), or read it from stdin or a credential helper.",
    },
  },
  create(context) {
    const options = context.options[0];
    // An explicit replacement, including [], owns the base policy. Additions
    // extend that base per file; compile separately to retain each option's identity.
    // Diagnostic rule paths follow the configured ID, including plugin registration aliases.
    const patterns = [
      ...(options?.patterns ?? DEFAULT_PATTERNS).map((source, index) =>
        compileUserPattern(context.id, `patterns[${String(index)}]`, source, 'u'),
      ),
      ...(options?.additionalPatterns ?? []).map((source, index) =>
        compileUserPattern(context.id, `additionalPatterns[${String(index)}]`, source, 'u'),
      ),
    ];
    const allowedSinks = new Set(options?.allowedSinks ?? []);
    const { sourceCode } = context;
    const transparentWrappers = resolveTransparentWrappers(context);

    const isSecretName = (name: string): boolean => patterns.some((pattern) => pattern.test(name));

    /** Whether this direct argument word belongs to the final approved sink. */
    function isAllowedSink(callExpr: ShellNodeOf<'CallExpr'>, argument: ShellNode): boolean {
      if (allowedSinks.size === 0 || argument.type !== 'Word') {
        return false;
      }
      // Sink policy names the program receiving these arguments. An interpreter's
      // command-string selector does not change that recipient; judging its code
      // belongs to no-dynamic-invocation rather than this explicit allowance.
      const invoked = sourceCode.resolveInvokedCommand(callExpr, {
        transparentWrappers,
        embeddedCommandInterpreters: [],
      });
      if (!invoked?.effective.static) {
        return false;
      }
      const effectiveIndex = invoked.chainIndices.at(-1);
      if (effectiveIndex === undefined || callExpr.args.indexOf(argument) <= effectiveIndex) {
        return false;
      }
      const { effective } = invoked;
      return allowedSinks.has(effective.text) || allowedSinks.has(basename(effective.text));
    }

    /**
     * Whether the read at `node` is permitted: it sits in an actual argument of
     * the final allowed sink, or in an assignment prefix of a command that runs.
     * The nearest enclosing `Assign` or `CallExpr` decides, so a read inside a
     * command substitution is judged by the inner command, not the outer one.
     */
    function isPermittedRead(node: ShellNode): boolean {
      // Keep the direct child by identity: argument ownership needs no range
      // arithmetic and nested commands retain their own nearest call boundary.
      let child = node;
      for (let up = sourceCode.getParent(node); up !== undefined; up = sourceCode.getParent(up)) {
        if (up.type === 'CallExpr') {
          return isAllowedSink(up, child);
        }
        if (up.type === 'Assign') {
          const owner = sourceCode.getParent(up);
          return owner?.type === 'CallExpr' && owner.args.length > 0;
        }
        child = up;
      }
      return false;
    }

    return {
      ParamExp(node) {
        const name = node.param?.value;
        if (name === undefined || !isSecretName(name)) return;
        if (!expandsValue(node) || isPermittedRead(node)) return;
        context.report({ node, messageId: 'secretEnvRead', data: { name } });
      },
    };
  },
});
