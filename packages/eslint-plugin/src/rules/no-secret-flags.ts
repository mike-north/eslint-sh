/**
 * `sh/no-secret-flags`: a heuristic screen for secrets written as literal
 * command-line flag values (`--password=hunter2`, `--token abc`).
 *
 * A command's argv is readable by every user on the machine (`ps`,
 * `/proc/<pid>/cmdline`), and a literal value in a script is also committed
 * with it. The correct pattern is a dynamic value (`--token="$TOKEN"`), or not
 * passing the secret through argv at all: stdin, a credential helper, or the
 * child process's environment.
 *
 * Scope, deliberately narrow:
 *
 * - Only command arguments are inspected: the words of a `CallExpr` after its
 *   command word. Assignment values (`X="--token=abc"`), heredoc bodies,
 *   here-strings, redirect targets, and `[[ … ]]` operands are never argv
 *   words, so they are never matched.
 * - Whether a word is static is answered only by
 *   the language's position-aware resolver. A value is reported only when its
 *   whole word resolves statically; any expansion, substitution, glob, or
 *   other dynamic part makes it fine.
 * - Matching is a name pattern, not secret detection. The default pattern
 *   stops matching when a letter directly follows the secret word, so
 *   `--author` is not `--auth`. It also excludes the `-stdin` and `-file`
 *   suffixes, which name the safe routes the message recommends
 *   (`--password-stdin`, `--token-file`). Other names that only look secret
 *   can still match; the `patterns` option replaces the list.
 */
import { resolveWordTextAtPosition } from '../language/word-resolution.js';
import { createRule } from './create-rule.js';
import { compileUserPattern } from './user-pattern.js';
import type { ShellNode, ShellNodeOf } from '../language/syntax-view.js';

/**
 * The default flag-name patterns, as regex sources. A flag whose name matches
 * any of them is treated as carrying a secret. Taken from the rule catalog's
 * default for `no-secret-flags`.
 *
 * The one default pattern reads, left to right:
 *
 * - `(?!.*-(?:stdin|file)$)`: a name ending in `-stdin` or `-file` never
 *   matches. Those flags take the secret from stdin or name a file that holds
 *   it, which are the alternatives the rule recommends, and the word after
 *   `--password-stdin` is a positional argument, not a value.
 * - `--?`: one or two leading dashes.
 * - `(?:access-|auth-?)?`: an optional qualifier, so `--access-token`,
 *   `--auth-token`, and `--authtoken` match. Other qualifiers stay
 *   unmatched (`--my-token`), because a general prefix would also catch
 *   negations such as `--no-password`, which take no value.
 * - `(?:password|passwd|token|secret|api-?key|auth(?:key|orization)?)`: the
 *   secret word. `authkey` (`tailscale up --authkey=…`) and `authorization`
 *   are spelled out because the next part would otherwise reject them.
 * - `(?![a-z])`: no letter may directly follow the secret word, so a longer
 *   word that only starts with one (`--author`, `--tokens`, `--tokenizer`)
 *   does not match. A digit (`--password2`, `--token1`) or a further
 *   `-segment` (`--secret-key`, `--authorization-token`) still matches.
 */
const DEFAULT_PATTERNS: readonly string[] = [
  '^(?!.*-(?:stdin|file)$)--?(?:access-|auth-?)?(?:password|passwd|token|secret|api-?key|auth(?:key|orization)?)(?![a-z])',
];

/**
 * Unicode matching that ignores case for both default and custom sources.
 * Keep the original flag name and pattern intact: lower-casing the subject
 * would make a custom pattern containing capitals silently stop matching.
 */
const PATTERN_FLAGS = 'iu';

/**
 * The rule's single options object.
 *
 * @internal
 */
export interface NoSecretFlagsOptions {
  /**
   * Regex sources tested against each flag's name (the word up to, not
   * including, its first `=`), with Unicode case-insensitive matching.
   * Replaces {@link DEFAULT_PATTERNS} entirely.
   */
  readonly patterns?: readonly string[];
  /** Regex sources added to `patterns`, or to the built-in defaults when it is omitted. */
  readonly additionalPatterns?: readonly string[];
}

/**
 * One secret-shaped flag found in a command's arguments.
 *
 * @internal
 */
export interface SecretFlagFinding {
  /** The flag's name as written, without `=` or value: `--token`. */
  readonly flag: string;
  /** The first word of the finding: the flag word. */
  readonly start: ShellNode;
  /** The last word of the finding: the flag word itself, or its separate value word. */
  readonly end: ShellNode;
}

/**
 * Splits a static argument word into the flag name the patterns are tested
 * against and the value written in the same word, if any. `--token=abc` is
 * `{ name: '--token', value: 'abc' }`; `--token` is `{ name: '--token',
 * value: undefined }`.
 */
function splitFlagWord(text: string): { readonly name: string; readonly value?: string } {
  const eq = text.indexOf('=');
  return eq === -1 ? { name: text } : { name: text.slice(0, eq), value: text.slice(eq + 1) };
}

/**
 * Whether a static word following a valueless flag is that flag's value. A
 * word starting with `-` is another flag (or `-`/`--`, the stdin and
 * end-of-options conventions), and an empty word passes nothing; neither is a
 * literal secret.
 */
function isLiteralValueWord(text: string): boolean {
  return text !== '' && !text.startsWith('-');
}

/**
 * The `sh/no-secret-flags` rule module, registered as `no-secret-flags`.
 *
 * @internal
 */
export const noSecretFlags = createRule<[NoSecretFlagsOptions?], 'secretFlag'>({
  name: 'no-secret-flags',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow secret-shaped command-line flags (`--password=`, `--token`, …) with a literal value',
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
            // Syntax is checked with the actual flags by compileUserPattern,
            // which also names the option index and source in errors.
            items: { type: 'string' },
          },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      secretFlag:
        "'{{flag}}' passes a literal value on the command line, where any user can read it with `ps` and it is committed with the script. Read the secret from stdin, use a credential helper, or pass it to the child process through an environment variable instead.",
    },
  },
  create(context) {
    const options = context.options[0];
    // An explicit replacement, including [], owns the base policy. Additions
    // extend that base per file; compile separately to retain each option's identity.
    // Diagnostic rule paths follow the configured ID, including plugin registration aliases.
    const patterns = [
      ...(options?.patterns ?? DEFAULT_PATTERNS).map((source, index) =>
        compileUserPattern(context.id, `patterns[${String(index)}]`, source, PATTERN_FLAGS),
      ),
      ...(options?.additionalPatterns ?? []).map((source, index) =>
        compileUserPattern(
          context.id,
          `additionalPatterns[${String(index)}]`,
          source,
          PATTERN_FLAGS,
        ),
      ),
    ];
    const isSecretFlag = (name: string): boolean => patterns.some((pattern) => pattern.test(name));
    const { sourceCode } = context;

    /** Finds every secret-shaped flag with a literal value among `args` (argv, command word first). */
    function findSecretFlags(args: readonly ShellNodeOf<'Word'>[]): SecretFlagFinding[] {
      const findings: SecretFlagFinding[] = [];
      // `args[0]` is the command word, not an argument.
      for (let i = 1; i < args.length; i++) {
        const word = args.at(i);
        if (word === undefined) continue;
        const text = resolveWordTextAtPosition(sourceCode, word);
        if (text === null) continue;
        const { name, value } = splitFlagWord(text);
        if (!isSecretFlag(name)) continue;

        if (value !== undefined) {
          // `--flag=value` in one word; an empty value passes nothing.
          if (value !== '') findings.push({ flag: name, start: word, end: word });
          continue;
        }

        // `--flag value` across two words: the next word is the value when it
        // is static and not itself a flag.
        const next = args.at(i + 1);
        const nextText = next === undefined ? null : resolveWordTextAtPosition(sourceCode, next);
        if (next !== undefined && nextText !== null && isLiteralValueWord(nextText)) {
          findings.push({ flag: name, start: word, end: next });
          i++; // the value word is consumed; it is not a flag in its own right
        }
      }
      return findings;
    }

    return {
      CallExpr(node) {
        for (const { flag, start, end } of findSecretFlags(node.args)) {
          context.report({
            loc: { start: start.loc.start, end: end.loc.end },
            messageId: 'secretFlag',
            data: { flag },
          });
        }
      },
    };
  },
});
