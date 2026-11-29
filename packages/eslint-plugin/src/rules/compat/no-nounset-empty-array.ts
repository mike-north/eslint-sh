/**
 * `sh/compat/no-nounset-empty-array`: reports whole-array expansions
 * (`"${a[@]}"`, `${a[*]}`) in a file that turns on `set -u`, when its target
 * shell is Bash older than 4.4 (macOS's stock `/bin/bash` is 3.2) or POSIX
 * sh.
 *
 * The syntax is in every Bash, but through 4.3 expanding an empty array
 * while `nounset` is on aborts the script with "unbound variable". Bash 4.4
 * is the first release where it expands to nothing. This is the classic
 * "works on Linux CI, breaks on a Mac" failure for a script that passes an
 * optional, possibly empty, argument array under `set -euo pipefail`.
 *
 * The suggestion rewrites a word that is exactly `"${a[@]}"` to
 * `${a[@]+"${a[@]}"}`, which expands to nothing for an empty array and to the
 * same words otherwise, and a word that is exactly `"${a[*]}"` to
 * `"${a[*]-}"`, which keeps the one (empty) word `"${a[*]}"` gives for an
 * empty array. Other spellings (unquoted, or inside a longer word) are
 * reported without one. POSIX sh has no arrays at all; under
 * `dialect: "posix"` the parser rejects array syntax, so the rule never sees
 * one there.
 *
 * What is read:
 *
 * - whether the file turns `nounset` on anywhere: a `set` command that
 *   enables it (`set -u`, `set -eu`, `set -o nounset`), or a shebang that
 *   passes the flag (`#!/bin/bash -eu`). Where in the file that happens is
 *   not itself a proof of execution order: a function defined before
 *   `set -u` can run after it;
 * - every `${name[@]}` and `${name[*]}` with no operator, except inside
 *   `${name[@]+…}` or `${name[@]:+…}` of the same array (the guard this rule
 *   suggests), whose word Bash expands only when the array is set. `${#a[@]}`,
 *   `${!a[@]}` and `${a[@]-default}` work on an empty array under `set -u` in
 *   every Bash, so they are not reported. The slice `${a[@]:1}` and the
 *   replacement `${a[@]/x/y}` were observed to work on Bash 3.2 to 4.1 and
 *   fail only on 4.2 and 4.3, which a minimum-version gate cannot express, so
 *   they are not reported either.
 *
 * Local safety proofs suppress candidates when a preceding static `set +u`,
 * literal non-empty array assignment, or length guard establishes safety in
 * the same statement list. Calls and compound statements invalidate facts;
 * dynamic environment changes and variable attributes limit these proofs.
 * `nounset-array-proof.ts` owns those boundaries. Reports remain conditional:
 * unknown state is a reason to report, not proof that the array is empty.
 */
import { resolveWordTextAtPosition } from '../../language/word-resolution.js';
import { AlternateUnset, AlternateUnsetOrNull } from 'sh-ast';
import { createCompatRule } from './create-compat-rule.js';
import { createArraySafetyProof } from './nounset-array-proof.js';
import type { ShellNode, ShellNodeOf } from '../../language/syntax-view.js';
import { parseSetArguments, shebangOptionChanges } from '../set-options.js';
import type { SetOptionChange } from '../set-options.js';

/**
 * Message ids this rule reports with: `emptyArray` for the report and
 * `guardExpansion` for its suggestion.
 *
 * @internal
 */
export type NoNounsetEmptyArrayMessageId = 'emptyArray' | 'guardExpansion';

/** A shell variable name. */
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/u;

/**
 * The guarded spelling of `"${name[subscript]}"`: `${name[@]+"${name[@]}"}`
 * for `@` (no words for an empty array, the same words otherwise) and
 * `"${name[*]-}"` for `*` (one empty word for an empty array, as Bash 4.4
 * gives, and the same joined word otherwise).
 */
function guardedExpansion(name: string, subscript: string): string {
  return subscript === '@' ? `\${${name}[@]+"\${${name}[@]}"}` : `"\${${name}[*]-}"`;
}

/** Whether `changes` turn `nounset` on. */
function enablesNounset(changes: readonly SetOptionChange[]): boolean {
  return changes.some((change) => change.option === 'nounset' && change.enable);
}

/**
 * The `sh/compat/no-nounset-empty-array` rule module.
 *
 * @internal
 */
export const noNounsetEmptyArray = createCompatRule<NoNounsetEmptyArrayMessageId>({
  name: 'compat/no-nounset-empty-array',
  feature: 'nounsetEmptyArray',
  meta: {
    type: 'problem',
    hasSuggestions: true,
    docs: {
      description:
        'Disallow whole-array expansions under `set -u` when the target shell aborts on an empty array',
    },
    messages: {
      emptyArray:
        'This expansion is not proven safe. If this array is empty, `${{{name}}[{{subscript}}]}` under `set -u` needs {{required}}, but this file must support {{target}}, where it aborts with "unbound variable". Guard it, for example `{{example}}`.',
      guardExpansion: 'Replace with `{{replacement}}`.',
    },
  },
  create(context, gate) {
    const { sourceCode } = context;
    let nounset = enablesNounset(shebangOptionChanges(sourceCode.text));
    const candidates: { node: ShellNodeOf<'ParamExp'>; name: string; subscript: string }[] = [];

    /** The `@` or `*` of a whole-array subscript, or `undefined`. */
    function wholeArraySubscript(index: ShellNode | undefined): string | undefined {
      if (index?.type !== 'Word') return undefined;
      const text = resolveWordTextAtPosition(sourceCode, index) ?? sourceCode.getText(index);
      return text === '@' || text === '*' ? text : undefined;
    }

    /**
     * Whether `node` sits inside `${name[…]+…}` or `${name[…]:+…}` of the same
     * array, as in the guard `${a[@]+"${a[@]}"}`: Bash expands that inner
     * word only when the array is set, so it cannot abort.
     */
    function insideOwnGuard(node: ShellNodeOf<'ParamExp'>, name: string): boolean {
      for (let up = sourceCode.getParent(node); up !== undefined; up = sourceCode.getParent(up)) {
        if (
          up.type === 'ParamExp' &&
          up.param?.value === name &&
          (up.exp?.op === AlternateUnset || up.exp?.op === AlternateUnsetOrNull)
        ) {
          return true;
        }
      }
      return false;
    }

    /**
     * The quoted expansion `node` is when it is the whole of a word that is
     * exactly `"${name[@]}"` or `"${name[*]}"`, or `undefined`.
     */
    function wholeQuotedWord(node: ShellNodeOf<'ParamExp'>): ShellNode | undefined {
      const quoted = sourceCode.getParent(node);
      if (quoted?.type !== 'DblQuoted' || quoted.parts.length !== 1) return undefined;
      const word = sourceCode.getParent(quoted);
      return word?.type === 'Word' && word.parts.length === 1 ? quoted : undefined;
    }

    return {
      CallExpr(node) {
        if (sourceCode.getCommandName(node) !== 'set') return;
        const args = node.args.slice(1).map((word) => resolveWordTextAtPosition(sourceCode, word));
        if (enablesNounset(parseSetArguments(args).changes)) nounset = true;
      },
      ParamExp(node) {
        const name = node.param?.value;
        if (name === undefined || !IDENTIFIER.test(name)) return;
        if (node.exp !== undefined || node.slice !== undefined || node.repl !== undefined) return;
        if (node.length || node.excl || node.width || node.isset || node.modifiers.length > 0) {
          return;
        }
        const subscript = wholeArraySubscript(node.index);
        if (subscript === undefined || insideOwnGuard(node, name)) return;
        candidates.push({ node, name, subscript });
      },
      'File:exit'() {
        if (!nounset || candidates.length === 0) return;
        const arraySafety = createArraySafetyProof(sourceCode);
        for (const { node, name, subscript } of candidates) {
          const safety = arraySafety(node, name);
          if (safety === 'safe') continue;
          const replacement = guardedExpansion(name, subscript);
          const quoted = wholeQuotedWord(node);
          context.report({
            node,
            messageId: 'emptyArray',
            data: { ...gate, name, subscript, example: replacement },
            suggest:
              quoted === undefined || safety === 'unresolved-word'
                ? []
                : [
                    {
                      messageId: 'guardExpansion',
                      data: { replacement },
                      fix: (fixer) => fixer.replaceText(quoted, replacement),
                    },
                  ],
          });
        }
      },
    };
  },
});
