/**
 * `sh/prefer-local`: a variable assigned inside a function must be declared
 * `local` (or `declare`/`typeset`) in that function, so the function does not
 * overwrite a global its caller may depend on. Shell variables are global by
 * default, and a helper that assigns `i`, `tmp` or `result` silently corrupts
 * the same-named variable of every caller.
 *
 * **What counts as an assignment** inside a function body:
 *
 * - a plain assignment statement (`x=1`, `x+=1`, `x=$(cmd)`); an assignment
 *   that prefixes a command (`x=1 cmd`) only reaches that command's
 *   environment and is not reported;
 * - the variables named by `read` (`read -r a b`, `read -a arr`);
 * - the loop variable of `for x in …` / `select x in …`.
 *
 * **What is exempt:** a name that is declared `local`, `declare` or `typeset`
 * earlier in the function; a name assigned at top level before the function is
 * defined (an intentional global); a name declared with `declare -g`/
 * `typeset -g` or by `export`/`readonly` (an explicit global); and a name the
 * `allow` option lists or the `allowPattern` option matches (UPPER_CASE
 * globals by default). Each function is its own scope: nested function
 * definitions are checked on their own, and subshells, command substitutions
 * and process substitutions are skipped because their assignments cannot leak.
 * So is every element of a pipeline (`cmd | read x`, `ls | while read l; …`):
 * pipeline elements run in subshells, except that the last one runs in the
 * current shell when the file enables `shopt -s lastpipe`.
 * A function whose body is a subshell (`f() ( … )`) is skipped for the same
 * reason.
 *
 * Only the first assignment to a name in a function is reported: the
 * declaration that fixes it covers the rest.
 *
 * **Autofix.** The fix inserts one `local <name> <name> …` statement, naming
 * every name the function leaks, as the first statement of the function body
 * and leaves the assignments alone. Every report in the function carries that
 * same fix, so one pass settles the function whatever its number of names. Rewriting `x=$(cmd)` into
 * `local x=$(cmd)` would make the statement's exit status that of `local`,
 * masking a failure of `cmd` (shellcheck SC2155); a separate declaration keeps
 * the assignment's own status. A function whose body is not a `{ … }` block
 * (`f() if …; fi`) is reported without a fix, since it has no statement list
 * to insert into.
 *
 * `local` is not POSIX, so the rule is inert under `dialect: "posix"`.
 *
 * Words are read through `ShellSourceCode` (`getCommandName`,
 * `resolveWordText`); this rule never decides static-ness itself.
 */
import type { ShellNode } from '../language/syntax-view.js';
import { isShellNode, shellVisitorKeys, walkShell } from '../language/syntax-view.js';
import type { ShellSourceCode } from '../language/shell-source-code.js';
import { createRule } from './create-rule.js';
import { lineBreakOf } from '../language/line-breaks.js';

/**
 * The rule's single options object.
 *
 * @internal
 */
export interface PreferLocalOptions {
  /** Variable names that may be assigned in a function without `local`. */
  readonly allow?: readonly string[];
  /**
   * A regular expression (source text, matched with the `u` flag); a name that
   * matches it may be assigned without `local`. Defaults to UPPER_CASE names.
   */
  readonly allowPattern?: string;
}

/** The `allowPattern` used when none is configured: UPPER_CASE globals. */
const DEFAULT_ALLOW_PATTERN = '^[A-Z][A-Z0-9_]*$';

/** A valid shell variable name; anything else is not a binding target. */
const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/u;

/** Declaration builtins whose names are function-scoped unless `-g` is given. */
const SCOPED_DECLARATIONS: ReadonlySet<string> = new Set(['local', 'declare', 'typeset']);

/** `read` options that consume an argument that is not a variable name. */
const READ_OPTIONS_WITH_ARGUMENT: ReadonlySet<string> = new Set([
  'p',
  'd',
  'n',
  'N',
  't',
  'u',
  'i',
]);

/** How a statement affects a variable's scope. */
type BindingKind =
  /** Assigns the variable without declaring its scope. */
  | 'assign'
  /** Declares the variable function-local. */
  | 'local'
  /** Marks the variable as an intentional global (`declare -g`, `export`). */
  | 'global';

/** One variable a node assigns or declares. */
interface Binding {
  readonly name: string;
  readonly kind: BindingKind;
  /** The node a report points at. */
  readonly node: ShellNode;
}

/** Child nodes of `node` in the projected tree. */
function childrenOf(node: ShellNode): ShellNode[] {
  const children: ShellNode[] = [];
  for (const key of shellVisitorKeys[node.type] ?? []) {
    const value = node[key];
    if (Array.isArray(value)) children.push(...value.filter(isShellNode));
    else if (isShellNode(value)) children.push(value);
  }
  return children;
}

/** The list-typed field `key` of `node`, or an empty list. */
function nodeList(node: ShellNode, key: string): readonly ShellNode[] {
  const value = node[key];
  return Array.isArray(value) ? value.filter(isShellNode) : [];
}

/** The `Lit` text of `node[key]`, or `null` when it is not a literal node. */
function literalValue(node: ShellNode, key: string): string | null {
  const value = node[key];
  return isShellNode(value) && typeof value.value === 'string' ? value.value : null;
}

/**
 * The variables a `read` command assigns, skipping its options. Option
 * clusters follow `read`'s own parsing: a letter that takes an argument uses
 * the rest of the cluster, or else the next word. `-a`'s array name is an
 * ordinary target word. Words that are not static are not guessed at.
 */
function readTargets(args: readonly ShellNode[], sourceCode: ShellSourceCode): Binding[] {
  const targets: Binding[] = [];
  let optionsEnded = false;
  let nextIsOptionArgument = false;
  for (const word of args.slice(1)) {
    const text = sourceCode.resolveWordText(word);
    if (nextIsOptionArgument) {
      nextIsOptionArgument = false;
      continue;
    }
    if (text === null) continue;
    if (!optionsEnded && text === '--') {
      optionsEnded = true;
      continue;
    }
    if (!optionsEnded && text.startsWith('-') && text.length > 1) {
      for (let index = 1; index < text.length; index += 1) {
        const letter = text.charAt(index);
        if (READ_OPTIONS_WITH_ARGUMENT.has(letter)) {
          nextIsOptionArgument = index === text.length - 1;
          break;
        }
      }
      continue;
    }
    if (VARIABLE_NAME.test(text)) targets.push({ name: text, kind: 'assign', node: word });
  }
  return targets;
}

/**
 * The variables `node` assigns or declares, itself only (not its children).
 * `declare`/`typeset` with a `-g` flag, and every non-scoped declaration
 * (`export`, `readonly`), bind their names as intentional globals.
 */
function bindingsOf(node: ShellNode, sourceCode: ShellSourceCode): Binding[] {
  if (node.type === 'ForClause') {
    const loop = node.loop;
    if (!isShellNode(loop) || loop.type !== 'WordIter') return [];
    const name = literalValue(loop, 'name');
    return name !== null && isShellNode(loop.name)
      ? [{ name, kind: 'assign', node: loop.name }]
      : [];
  }
  if (node.type === 'CallExpr') {
    const args = nodeList(node, 'args');
    if (args.length === 0) {
      return nodeList(node, 'assigns').flatMap((assign) => {
        const name = literalValue(assign, 'name');
        return name === null ? [] : [{ name, kind: 'assign' as const, node: assign }];
      });
    }
    return sourceCode.getCommandName(node) === 'read' ? readTargets(args, sourceCode) : [];
  }
  if (node.type === 'DeclClause') {
    const variant = literalValue(node, 'variant');
    const args = nodeList(node, 'args');
    const flags = args
      .filter((arg) => arg.naked === true && arg.name === null && isShellNode(arg.value))
      .map((arg) => sourceCode.resolveWordText(arg.value as ShellNode));
    const isGlobal =
      variant === null ||
      !SCOPED_DECLARATIONS.has(variant) ||
      flags.some((flag) => flag !== null && /^-[A-Za-z]*g/u.test(flag));
    return args.flatMap((arg) => {
      const name = literalValue(arg, 'name');
      return name === null ? [] : [{ name, kind: isGlobal ? 'global' : 'local', node: arg }];
    });
  }
  return [];
}

/** Node types whose contents run in a child process and cannot leak assignments. */
const ISOLATED_SCOPES: ReadonlySet<string> = new Set(['Subshell', 'CmdSubst', 'ProcSubst']);

/** `BinaryCmd.op` values for `|` and `|&`, the pipeline operators. */
const PIPE_OPS: ReadonlySet<unknown> = new Set([13, 14]);

/**
 * Whether the file enables `shopt -s lastpipe`. With it, the last element of a
 * pipeline runs in the current shell, so what that element assigns does leak.
 * The option is read file-wide, wherever the `shopt` appears, because it
 * applies to every pipeline that runs after it.
 */
function enablesLastpipe(root: ShellNode, sourceCode: ShellSourceCode): boolean {
  let enabled = false;
  walkShell(root, (node) => {
    if (node.type !== 'CallExpr' || sourceCode.getCommandName(node) !== 'shopt') return;
    const words = nodeList(node, 'args')
      .slice(1)
      .map((word) => sourceCode.resolveWordText(word));
    if (words.includes('-s') && words.includes('lastpipe')) enabled = true;
  });
  return enabled;
}

/**
 * Every binding in `root`'s own scope, in source order. Nested function
 * definitions and isolated scopes (subshells, substitutions) are not entered.
 * Pipeline elements run in subshells, so only the last element of a pipeline
 * is entered, and only when `lastpipe` is enabled.
 */
function scopeBindings(root: ShellNode, sourceCode: ShellSourceCode, lastpipe: boolean): Binding[] {
  const found: Binding[] = [];
  const visit = (node: ShellNode): void => {
    if (node.type === 'FuncDecl' || ISOLATED_SCOPES.has(node.type)) return;
    if (node.type === 'BinaryCmd' && PIPE_OPS.has(node.op)) {
      if (lastpipe && isShellNode(node.y)) visit(node.y);
      return;
    }
    found.push(...bindingsOf(node, sourceCode));
    for (const child of childrenOf(node)) visit(child);
  };
  visit(root);
  return found.sort((a, b) => a.node.range[0] - b.node.range[0]);
}

/** Compiles `allowPattern`, rejecting an invalid expression as a configuration error. */
function compileAllowPattern(source: string): RegExp {
  try {
    return new RegExp(source, 'u');
  } catch {
    throw new TypeError(
      `sh/prefer-local: \`allowPattern\` must be a valid regular expression; got ${JSON.stringify(source)}.`,
    );
  }
}

/** Built-in rule `sh/prefer-local`. @internal */
export const preferLocal = createRule<[PreferLocalOptions], 'preferLocal'>({
  name: 'prefer-local',
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'require variables assigned inside a function to be declared `local`, unless intentionally global',
    },
    fixable: 'code',
    schema: [
      {
        type: 'object',
        properties: {
          allow: { type: 'array', items: { type: 'string' }, uniqueItems: true },
          allowPattern: { type: 'string' },
        },
        additionalProperties: false,
      },
    ],
    defaultOptions: [{ allow: [], allowPattern: DEFAULT_ALLOW_PATTERN }],
    messages: {
      preferLocal:
        '`{{name}}` is assigned in function `{{function}}` without being declared `local`, so it leaks into the global scope. Declare it with `local {{name}}`.',
    },
  },
  create(context) {
    const { sourceCode } = context;
    // `local` is not POSIX: under `posix` there is nothing to declare with.
    if (sourceCode.dialect === 'posix') return {};

    const [options] = context.options;
    const allowed = new Set(options.allow ?? []);
    const allowPattern = compileAllowPattern(options.allowPattern ?? DEFAULT_ALLOW_PATTERN);
    const text = sourceCode.text;
    const lastpipe = enablesLastpipe(sourceCode.ast, sourceCode);

    // Names assigned or declared outside every function, with where each
    // binding ends: assigned before a function is defined, they are globals
    // the function is meant to share.
    const topLevelBindings: Binding[] = [];
    let topLevelCollected = false;
    const topLevelBefore = (position: number): ReadonlySet<string> => {
      if (!topLevelCollected) {
        topLevelBindings.push(...scopeBindings(sourceCode.ast, sourceCode, lastpipe));
        topLevelCollected = true;
      }
      return new Set(
        topLevelBindings.filter((b) => b.node.range[1] <= position).map((b) => b.name),
      );
    };

    /**
     * The one `local` declaration that covers `names`, as `[index, text]`, or
     * `null` when the function has no `{ … }` block with a first statement to
     * insert before. Every report of a function carries this same insertion
     * (with the function's whole name list), because fixes that insert at one
     * offset conflict: ESLint applies one per pass and stops after 10, so a
     * function with more than 10 names would otherwise never settle.
     */
    const insertionFor = (
      func: ShellNode,
      names: readonly string[],
    ): readonly [number, string] | null => {
      const body = func.body;
      const block = isShellNode(body) ? body.cmd : undefined;
      if (!isShellNode(block) || block.type !== 'Block') return null;
      const first = nodeList(block, 'stmts').at(0);
      if (first === undefined) return null;
      const lineStart = Math.max(
        text.lastIndexOf('\n', first.range[0] - 1),
        text.lastIndexOf('\r', first.range[0] - 1),
      );
      const indent = text.slice(lineStart + 1, first.range[0]);
      const separator = /^[ \t]*$/u.test(indent) ? lineBreakOf(text) + indent : '; ';
      return [first.range[0], `local ${names.join(' ')}${separator}`];
    };

    return {
      FuncDecl(func) {
        const body = isShellNode(func.body) ? func.body : undefined;
        if (body === undefined || (isShellNode(body.cmd) && body.cmd.type === 'Subshell')) return;

        const global = topLevelBefore(func.range[0]);
        const declared = new Set<string>();
        const functionName = literalValue(func, 'name') ?? '';
        const leaks: Binding[] = [];
        for (const binding of scopeBindings(body, sourceCode, lastpipe)) {
          const { name } = binding;
          if (binding.kind !== 'assign') {
            declared.add(name);
            continue;
          }
          if (
            declared.has(name) ||
            global.has(name) ||
            allowed.has(name) ||
            allowPattern.test(name)
          ) {
            continue;
          }
          declared.add(name);
          leaks.push(binding);
        }
        if (leaks.length === 0) return;
        const insertion = insertionFor(
          func,
          leaks.map((binding) => binding.name),
        );
        for (const binding of leaks) {
          const { name } = binding;
          context.report({
            node: binding.node,
            messageId: 'preferLocal',
            data: { name, function: functionName },
            fix:
              insertion === null
                ? null
                : (fixer) =>
                    fixer.insertTextBeforeRange([insertion[0], insertion[0]], insertion[1]),
          });
        }
      },
    };
  },
});
