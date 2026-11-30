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
 * Adding a local declaration can change reads through dynamic scope and
 * which writes remain visible to the caller. Choosing that scope is a manual
 * edit.
 *
 * `local` is not POSIX, so the rule is inert under `dialect: "posix"`.
 *
 * The language resolves command names and words in their AST positions.
 */
import { resolveWordTextAtPosition } from '../language/word-resolution.js';
import type { ShellNode, ShellNodeOf } from '../language/syntax-view.js';
import { childNodes, walkShell } from '../language/syntax-view.js';
import type { ShellSourceCode } from '../language/shell-source-code.js';
import { createRule } from './create-rule.js';
import { compileUserPattern } from './user-pattern.js';

/**
 * The rule's single options object.
 *
 * @internal
 */
interface PreferLocalOptions {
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

/**
 * The variables a `read` command assigns, skipping its options. Option
 * clusters follow `read`'s own parsing: a letter that takes an argument uses
 * the rest of the cluster, or else the next word. `-a`'s array name is an
 * ordinary target word. Words that are not static are not guessed at.
 */
function readTargets(
  args: readonly ShellNodeOf<'Word'>[],
  sourceCode: ShellSourceCode,
  canReadCoprocess: boolean,
): Binding[] {
  const targets: Binding[] = [];
  let optionsEnded = false;
  let argumentTo: string | undefined;
  const unprovenMkshCoprocess = sourceCode.dialect === 'mksh' && !canReadCoprocess;
  for (const word of args.slice(1)) {
    const text = resolveWordTextAtPosition(sourceCode, word);
    if (argumentTo !== undefined) {
      if (unprovenMkshCoprocess && argumentTo === 'u' && (text === null || text === 'p')) return [];
      argumentTo = undefined;
      continue;
    }
    if (text === null) {
      if (unprovenMkshCoprocess && !optionsEnded) return [];
      continue;
    }
    if (!optionsEnded && text === '--') {
      optionsEnded = true;
      continue;
    }
    if (!optionsEnded && text.startsWith('-') && text.length > 1) {
      for (let index = 1; index < text.length; index += 1) {
        const letter = text.charAt(index);
        const coprocess =
          letter === 'p' && (sourceCode.dialect === 'zsh' || sourceCode.dialect === 'mksh');
        if (coprocess && !canReadCoprocess) return [];
        if (!coprocess && READ_OPTIONS_WITH_ARGUMENT.has(letter)) {
          const attached = text.slice(index + 1);
          if (unprovenMkshCoprocess && letter === 'u' && attached === 'p') return [];
          if (attached === '') argumentTo = letter;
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
function bindingsOf(
  node: ShellNode,
  sourceCode: ShellSourceCode,
  coprocessReads: ReadonlySet<ShellNodeOf<'CallExpr'>>,
): Binding[] {
  if (node.type === 'ForClause') {
    const { loop } = node;
    if (loop?.type !== 'WordIter' || loop.name === undefined) return [];
    return [{ name: loop.name.value, kind: 'assign', node: loop.name }];
  }
  if (node.type === 'CallExpr') {
    if (node.args.length === 0) {
      return node.assigns.flatMap((assign) =>
        assign.name === undefined
          ? []
          : [{ name: assign.name.value, kind: 'assign' as const, node: assign }],
      );
    }
    return sourceCode.getCommandName(node) === 'read'
      ? readTargets(
          node.args,
          sourceCode,
          sourceCode.dialect !== 'mksh' || coprocessReads.has(node),
        )
      : [];
  }
  if (node.type === 'DeclClause') {
    const variant = node.variant?.value;
    const flags = node.args
      .filter((arg) => arg.naked && arg.name === undefined && arg.value !== undefined)
      .map((arg) =>
        arg.value === undefined ? null : resolveWordTextAtPosition(sourceCode, arg.value),
      );
    const isGlobal =
      variant === undefined ||
      !SCOPED_DECLARATIONS.has(variant) ||
      flags.some((flag) => flag !== null && /^-[A-Za-z]*g/u.test(flag));
    return node.args.flatMap((arg) =>
      arg.name === undefined
        ? []
        : [
            {
              name: arg.name.value,
              kind: isGlobal ? ('global' as const) : ('local' as const),
              node: arg,
            },
          ],
    );
  }
  return [];
}

/** Node types whose contents run in a child process and cannot leak assignments. */
const ISOLATED_SCOPES: ReadonlySet<string> = new Set([
  'Subshell',
  'CmdSubst',
  'ProcSubst',
  'CoprocClause',
]);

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
    const words = node.args.slice(1).map((word) => resolveWordTextAtPosition(sourceCode, word));
    if (words.includes('-s') && words.includes('lastpipe')) enabled = true;
  });
  return enabled;
}

/** An unconditional statement in the current shell, with no redirection to set up. */
function plainStatement(stmt: ShellNodeOf<'Stmt'>): boolean {
  return !stmt.background && !stmt.disown && !stmt.negated && stmt.redirs.length === 0;
}

/**
 * mksh starts with no coprocess. A direct launch can supply a following read
 * before an intervening command can replace or consume its pipe. Follow only
 * the first command of a directly invoked function, and stop at opaque code.
 */
function provenMkshCoprocessReads(source: ShellSourceCode): Set<ShellNodeOf<'CallExpr'>> {
  const reads = new Set<ShellNodeOf<'CallExpr'>>();
  const functions = new Map<string, ShellNodeOf<'Stmt'>>();
  if (source.dialect !== 'mksh') return reads;

  function literalCall(stmt: ShellNodeOf<'Stmt'> | undefined): ShellNodeOf<'CallExpr'> | undefined {
    if (stmt === undefined || !plainStatement(stmt) || stmt.cmd?.type !== 'CallExpr')
      return undefined;
    const call = stmt.cmd;
    return call.assigns.length === 0 &&
      call.args.every((word) => resolveWordTextAtPosition(source, word) !== null)
      ? call
      : undefined;
  }

  let live = false;
  for (const stmt of source.ast.stmts) {
    if (!plainStatement(stmt)) break;
    if (!stmt.coprocess && stmt.cmd?.type === 'FuncDecl') {
      const { name, body } = stmt.cmd;
      if (name === undefined || body === undefined) break;
      functions.set(name.value, body);
      continue;
    }
    const call = literalCall(stmt);
    if (call === undefined) break;
    if (stmt.coprocess) {
      live = true;
      continue;
    }
    const name = source.getCommandName(call);
    if (name === null) break;
    const body = functions.get(name);
    if (body === undefined || !plainStatement(body) || body.coprocess) break;
    const statements = body.cmd?.type === 'Block' ? body.cmd.stmts : [body];
    const first = statements.at(0);
    const startsCoprocess = (first?.coprocess ?? false) && literalCall(first) !== undefined;
    const readStatement = statements[startsCoprocess ? 1 : 0];
    const read = literalCall(readStatement);
    if (
      (live || startsCoprocess) &&
      read !== undefined &&
      !readStatement.coprocess &&
      source.getCommandName(read) === 'read' &&
      !functions.has('read')
    ) {
      reads.add(read);
    }
    break;
  }
  return reads;
}

/**
 * Every binding in `root`'s own scope, in source order. Nested function
 * definitions and isolated scopes (subshells, substitutions, background jobs)
 * are not entered.
 * Pipeline elements run in subshells, so only the last element of a pipeline
 * is entered, and only when `lastpipe` is enabled.
 */
function scopeBindings(
  root: ShellNode,
  sourceCode: ShellSourceCode,
  lastpipe: boolean,
  coprocessReads: ReadonlySet<ShellNodeOf<'CallExpr'>>,
): Binding[] {
  const found: Binding[] = [];
  // Pre-order with an explicit stack: children are pushed in reverse so they pop in source order.
  const pending: ShellNode[] = [root];
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    if (node.type === 'FuncDecl' || ISOLATED_SCOPES.has(node.type)) continue;
    if (node.type === 'Stmt' && (node.background || node.coprocess || node.disown)) continue;
    if (node.type === 'BinaryCmd' && PIPE_OPS.has(node.op)) {
      if (lastpipe && node.y !== undefined) pending.push(node.y);
      continue;
    }
    found.push(...bindingsOf(node, sourceCode, coprocessReads));
    const children = childNodes(node);
    for (let index = children.length - 1; index >= 0; index--) pending.push(children[index]);
  }
  return found.sort((a, b) => a.node.range[0] - b.node.range[0]);
}

/** Built-in rule `sh/prefer-local`. @internal */
const preferLocal = createRule<[PreferLocalOptions], 'preferLocal'>({
  name: 'prefer-local',
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'require variables assigned inside a function to be declared `local`, unless intentionally global',
    },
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
    const [options] = context.options;
    const allowed = new Set(options.allow ?? []);
    // The configured ID owns option paths, independently of the rule's registry name.
    const allowPattern = compileUserPattern(
      context.id,
      'allowPattern',
      options.allowPattern ?? DEFAULT_ALLOW_PATTERN,
      'u',
    );
    // Validate configuration in every dialect, even where the rule is inert.
    // `local` is not POSIX: under `posix` there is nothing to declare with.
    if (sourceCode.dialect === 'posix') return {};

    const lastpipe = enablesLastpipe(sourceCode.ast, sourceCode);
    const coprocessReads = provenMkshCoprocessReads(sourceCode);

    // Names assigned or declared outside every function, with where each
    // binding ends: assigned before a function is defined, they are globals
    // the function is meant to share.
    const topLevelBindings: Binding[] = [];
    let topLevelCollected = false;
    const topLevelBefore = (position: number): ReadonlySet<string> => {
      if (!topLevelCollected) {
        topLevelBindings.push(
          ...scopeBindings(sourceCode.ast, sourceCode, lastpipe, coprocessReads),
        );
        topLevelCollected = true;
      }
      return new Set(
        topLevelBindings.filter((b) => b.node.range[1] <= position).map((b) => b.name),
      );
    };

    return {
      FuncDecl(func) {
        const { body } = func;
        if (body === undefined || body.cmd?.type === 'Subshell') return;

        const global = topLevelBefore(func.range[0]);
        const declared = new Set<string>();
        const functionName = func.name?.value ?? '';
        for (const binding of scopeBindings(body, sourceCode, lastpipe, coprocessReads)) {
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
          context.report({
            node: binding.node,
            messageId: 'preferLocal',
            data: { name, function: functionName },
          });
        }
      },
    };
  },
});

export { preferLocal };
