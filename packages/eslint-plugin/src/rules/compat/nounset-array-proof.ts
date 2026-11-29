/**
 * Local proofs for the empty-array nounset gate. Facts belong to one sequential
 * statement list: a successful literal assignment, a static option change, or
 * a length test whose empty path exits. Calls and compound statements discard
 * facts instead of guessing their effects. Function/loop/branch bodies start
 * afresh; only a positive length condition supplies a fact to an if's then arm.
 *
 * This is deliberately not a shell interpreter or interprocedural analysis.
 * Dynamic code, traps and redefined proof builtins disable proofs for the file;
 * readonly, integer and reference attributes disable local proofs, since an
 * apparent assignment may fail, write through another name, or evaluate arithmetic. Unknown means
 * report, never assume safety from source order across execution boundaries.
 */
import {
  resolveWordAtPosition,
  resolveWordTextAtPosition,
} from '../../language/word-resolution.js';
import type { WordResolution } from 'sh-analysis';
import {
  AndStmt,
  AssignUnset,
  AssignUnsetOrNull,
  TsEql,
  TsGeq,
  TsGtr,
  TsLeq,
  TsLss,
  TsNeq,
  TsVarSet,
} from 'sh-ast';
import type { ShellSourceCode } from '../../language/shell-source-code.js';
import { walkShell } from '../../language/syntax-view.js';
import type { ShellNode, ShellNodeOf } from '../../language/syntax-view.js';
import { parseSetArguments } from '../set-options.js';
import { hasSpecialBashIntegerSetter } from '../bash-variable-semantics.js';

/** How the local proof treats an array expansion. @internal */
export type ArraySafety = 'safe' | 'unresolved-word' | 'unproven';

/** Local evidence immediately before a statement. Unresolved words can only withhold edits. */
interface IArrayFacts {
  /** Whether the local option changes establish that nounset is off. */
  readonly nounsetOff: ArraySafety;
  /** Evidence of at least one array member, including a member with empty text. */
  readonly nonEmpty: ReadonlyMap<string, Exclude<ArraySafety, 'unproven'>>;
}

/** No local evidence is available on an unexamined execution path. */
const UNKNOWN: IArrayFacts = { nounsetOff: 'unproven', nonEmpty: new Map() };

/** Locale and tilde uncertainty can obscure text even when the word survives as a field. */
function hasLocaleOrTildeUncertainty(resolution: WordResolution): boolean {
  return !resolution.static && (resolution.reason === 'locale' || resolution.reason === 'tilde');
}

/** These commands can install effects that outlive a later simple assignment. */
const DYNAMIC_ENVIRONMENT = new Set([
  'eval',
  'source',
  '.',
  'trap',
  'alias',
  'unalias',
  'enable',
  'fc',
  'read',
  'mapfile',
  'readarray',
  'getopts',
  'unset',
  'let',
]);
/** Length/exit/option proofs require these names to retain their builtin meaning. */
const PROOF_BUILTINS = new Set([
  'set',
  '[',
  'test',
  'return',
  'exit',
  'builtin',
  'command',
  'printf',
]);
/** Numeric [[ tests recursively evaluate their operands as arithmetic. */
const NUMERIC_TESTS: ReadonlySet<ShellNodeOf<'BinaryTest'>['op']> = new Set([
  TsEql,
  TsNeq,
  TsGtr,
  TsGeq,
  TsLss,
  TsLeq,
]);
/** Only these simple string conversions are known not to write printf's %n destination. */
const INERT_PRINTF_FORMAT = /^(?:[^%]|%%|%[sbqc])*$/u;
/** Fixed unary tests inspect their operand as data, without looking up a variable by name. */
const INERT_TEST_UNARY = new Set([
  '!',
  '-n',
  '-z',
  '-a',
  '-b',
  '-c',
  '-d',
  '-e',
  '-f',
  '-g',
  '-h',
  '-k',
  '-p',
  '-r',
  '-s',
  '-t',
  '-u',
  '-w',
  '-x',
  '-G',
  '-L',
  '-N',
  '-O',
  '-S',
]);
/** Command-based numeric tests parse integers, unlike [[ arithmetic evaluation. */
const INERT_TEST_BINARY = new Set([
  '=',
  '==',
  '!=',
  '<',
  '>',
  '-eq',
  '-ne',
  '-gt',
  '-ge',
  '-lt',
  '-le',
  '-nt',
  '-ot',
  '-ef',
]);
/** Names accepted for an ordinary array, excluding arbitrary parameter syntax. */
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/u;

/** These variables hold interpreter state or a trace prefix whose expansions can change that state. */
function interpreterVariable(name: string | undefined): boolean {
  return (
    name !== undefined &&
    (name.startsWith('BASH_') || name === 'PS4' || hasSpecialBashIntegerSetter(name))
  );
}

/** Redirections can fail before an assignment/builtin; background work need not finish. */
function sequential(stmt: ShellNodeOf<'Stmt'>): boolean {
  return (
    !stmt.background && !stmt.coprocess && !stmt.disown && !stmt.negated && stmt.redirs.length === 0
  );
}

/** A subscript that cannot evaluate arithmetic, indirection or another command. */
function wholeArrayIndex(index: ShellNode | undefined): boolean {
  return (
    index?.type === 'Word' &&
    index.parts.length === 1 &&
    index.parts[0].type === 'Lit' &&
    ['@', '*'].includes(index.parts[0].value)
  );
}

/** Words eligible for a proof cannot mutate state while their arguments expand. */
function inert(node: ShellNode): boolean {
  switch (node.type) {
    case 'Word':
      return node.parts.every(inert);
    case 'DblQuoted':
      return !node.dollar && node.parts.every(inert);
    case 'Lit':
    case 'SglQuoted':
      return true;
    case 'ParamExp':
      return (
        node.exp === undefined &&
        node.slice === undefined &&
        node.repl === undefined &&
        !node.excl &&
        !node.width &&
        !node.isset &&
        node.modifiers.length === 0 &&
        (node.index === undefined || wholeArrayIndex(node.index))
      );
    default:
      return false;
  }
}

/**
 * Binds a proof query to one parsed file. The rule retains responsibility for
 * selecting expansions and version gating; this helper only answers safety.
 * @internal
 */
export function createArraySafetyProof(
  source: ShellSourceCode,
): (node: ShellNodeOf<'ParamExp'>, name: string) => ArraySafety {
  let dynamicEnvironment = false;
  let variableAttributes = false;
  /** One snapshot per statement; the first lookup fills the entire sibling list. */
  // eslint-disable-next-line @api-extractor-tools/forgotten-export -- Cached entry facts are closure-private and are not exposed by the exported query.
  const before = new WeakMap<ShellNodeOf<'Stmt'>, IArrayFacts>();

  walkShell(source.ast, (node) => {
    if (
      node.type === 'FuncDecl' &&
      (!IDENTIFIER.test(node.name?.value ?? '') || PROOF_BUILTINS.has(node.name?.value ?? ''))
    ) {
      dynamicEnvironment = true;
    }
    if (node.type === 'CallExpr' && node.args.length > 0) {
      const args = node.args.map((word) => resolveWordTextAtPosition(source, word));
      let index = 0;
      // Wrappers do not make dynamic code or attribute writes transparent.
      while (args[index] === 'builtin' || args[index] === 'command') {
        index += 1;
        while (args[index]?.startsWith('-')) {
          const option = args[index];
          if (option !== '--' && option !== '-p') {
            dynamicEnvironment = true;
          }
          index += 1;
          if (option === '--') {
            break;
          }
        }
      }
      const name = args.at(index);
      if (name === null || name === undefined || DYNAMIC_ENVIRONMENT.has(name)) {
        dynamicEnvironment = true;
      }
      if ((name === '[' || name === 'test') && !inertTest(name, node.args.slice(index + 1))) {
        dynamicEnvironment = true;
      }
      if (name === 'printf' && !inertPrintf(args.slice(index + 1))) {
        dynamicEnvironment = true;
      }
      if (
        name !== null &&
        name !== undefined &&
        ['declare', 'local', 'typeset', 'readonly', 'nameref', 'export'].includes(name)
      ) {
        variableAttributes = true;
      }
    }
    // for/select bind their variable without an Assign node; special setters still run.
    if (
      node.type === 'WordIter' &&
      (node.name === undefined ||
        !IDENTIFIER.test(node.name.value) ||
        interpreterVariable(node.name.value))
    ) {
      dynamicEnvironment = true;
    }
    // Special Bash arrays can install aliases or other interpreter state.
    if (node.type === 'Assign' && interpreterVariable(node.name?.value)) {
      dynamicEnvironment = true;
    }
    if (
      node.type === 'ParamExp' &&
      interpreterVariable(node.param?.value) &&
      (node.exp?.op === AssignUnset || node.exp?.op === AssignUnsetOrNull)
    ) {
      dynamicEnvironment = true;
    }
    if (node.type === 'DeclClause') {
      const attributes = node.variant?.value !== 'export';
      variableAttributes ||=
        ['readonly', 'nameref'].includes(node.variant?.value ?? '') ||
        node.args.some((arg) => {
          if (!arg.naked) {
            return false;
          }
          if (arg.name !== undefined) {
            return !IDENTIFIER.test(arg.name.value);
          }
          const text =
            arg.value === undefined ? null : resolveWordTextAtPosition(source, arg.value);
          // A naked declaration word can introduce options or an assignment at runtime.
          return (
            text === null ||
            (text !== '--' && !/^[-+][A-Za-z]+$/u.test(text)) ||
            (attributes && /^-[^-]*[rniA]/u.test(text))
          );
        });
    }
    // Arithmetic operands can recursively evaluate variable text and write interpreter arrays.
    if ((node.type === 'ArithmCmd' || node.type === 'ArithmExp') && !simpleArithmetic(node.x)) {
      dynamicEnvironment = true;
    }
    if (
      node.type === 'BinaryArithm' ||
      node.type === 'UnaryArithm' ||
      node.type === 'LetClause' ||
      node.type === 'CStyleLoop' ||
      node.type === 'CoprocClause'
    ) {
      dynamicEnvironment = true;
    }
    if (
      (node.type === 'Assign' || node.type === 'ArrayElem') &&
      node.index !== undefined &&
      !simpleArithmetic(node.index)
    ) {
      dynamicEnvironment = true;
    }
    if (
      node.type === 'ParamExp' &&
      (node.excl ||
        node.slice !== undefined ||
        (node.index !== undefined && !wholeArrayIndex(node.index) && !simpleArithmetic(node.index)))
    ) {
      dynamicEnvironment = true;
    }
    if (
      node.type === 'BinaryTest' &&
      NUMERIC_TESTS.has(node.op) &&
      (!simpleArithmetic(node.x) || !simpleArithmetic(node.y))
    ) {
      dynamicEnvironment = true;
    }
    // Translated text is expanded by the shell, beyond the syntax visible here.
    if (node.type === 'DblQuoted' && node.dollar) {
      dynamicEnvironment = true;
    }
    if (node.type === 'UnaryTest' && node.op === TsVarSet) {
      dynamicEnvironment = true;
    }
  });

  /** The named array's length as a single quoted or unquoted word. */
  function lengthName(word: ShellNode | undefined, quotedOnly = false): string | undefined {
    if (word?.type !== 'Word' || word.parts.length !== 1) {
      return undefined;
    }
    const part = word.parts[0];
    if (quotedOnly && (part.type !== 'DblQuoted' || part.dollar)) {
      return undefined;
    }
    const exp = part.type === 'DblQuoted' && part.parts.length === 1 ? part.parts[0] : part;
    if (exp.type !== 'ParamExp' || !exp.length || !inert(exp) || !wholeArrayIndex(exp.index)) {
      return undefined;
    }
    const name = exp.param?.value;
    return name !== undefined && IDENTIFIER.test(name) ? name : undefined;
  }

  /** Literal integers and direct array lengths cannot recursively evaluate variable text. */
  function simpleArithmetic(node: ShellNode | undefined): boolean {
    return (
      lengthName(node) !== undefined ||
      (node?.type === 'Word' && /^\d+$/u.test(resolveWordTextAtPosition(source, node) ?? ''))
    );
  }

  /** Only ordinary destinations and known string formats rule out persistent printf writes. */
  function inertPrintf(args: readonly (string | null)[]): boolean {
    let index = 0;
    if (args[0] === '-v') {
      const destination = args.at(1);
      if (
        destination === null ||
        destination === undefined ||
        !IDENTIFIER.test(destination) ||
        interpreterVariable(destination) ||
        destination === 'FUNCNAME'
      ) {
        return false;
      }
      index = 2;
    }
    const ended = args[index] === '--';
    if (ended) {
      index += 1;
    }
    const format = args.at(index);
    return (
      format !== null &&
      format !== undefined &&
      (ended || !format.startsWith('-')) &&
      INERT_PRINTF_FORMAT.test(format)
    );
  }

  /** A quoted scalar is one test operand; array/positional @ expansions can inject operators. */
  function singleTestArgument(word: ShellNodeOf<'Word'>): boolean {
    if (resolveWordTextAtPosition(source, word) !== null) {
      return true;
    }
    if (word.parts.length !== 1 || word.parts[0].type !== 'DblQuoted' || word.parts[0].dollar) {
      return false;
    }
    let single = true;
    walkShell(word.parts[0], (part) => {
      if (
        part.type === 'ParamExp' &&
        !part.length &&
        (part.param?.value === '@' ||
          (part.index !== undefined &&
            wholeArrayIndex(part.index) &&
            source.getText(part.index) === '@'))
      ) {
        single = false;
      }
    });
    return single;
  }

  /** Fixed test operators plus one-word operands exclude hidden -v/-R variable-name evaluation. */
  function inertTest(name: string, words: readonly ShellNodeOf<'Word'>[]): boolean {
    const args = [...words];
    if (name === '[') {
      const close = args.at(-1);
      if (close === undefined || resolveWordTextAtPosition(source, close) !== ']') {
        return false;
      }
      args.pop();
    }
    if (!args.every(singleTestArgument)) {
      return false;
    }
    if (args.length < 2) {
      return true;
    }
    if (args.length === 2) {
      return INERT_TEST_UNARY.has(resolveWordTextAtPosition(source, args[0]) ?? '');
    }
    return (
      args.length === 3 && INERT_TEST_BINARY.has(resolveWordTextAtPosition(source, args[1]) ?? '')
    );
  }

  /** Exact zero/nonzero length predicates, with no other commands or arithmetic. */
  function testedArray(stmt: ShellNodeOf<'Stmt'>, empty: boolean): string | undefined {
    if (!sequential(stmt)) {
      return undefined;
    }
    const cmd = stmt.cmd;
    if (cmd?.type === 'CallExpr' && cmd.assigns.length === 0) {
      const name = source.getCommandName(cmd);
      const args = cmd.args.slice(1);
      if (
        name === '[' &&
        args.length > 0 &&
        resolveWordTextAtPosition(source, args[args.length - 1]) === ']'
      ) {
        args.pop();
      } else if (name !== 'test') {
        return undefined;
      }
      if (args.length !== 3 || resolveWordTextAtPosition(source, args[2]) !== '0') {
        return undefined;
      }
      const op = resolveWordTextAtPosition(source, args[1]);
      if (empty ? op !== '-eq' : op !== '-gt' && op !== '-ne') {
        return undefined;
      }
      return lengthName(args[0], true);
    }
    if (cmd?.type === 'TestClause' && cmd.x?.type === 'BinaryTest') {
      const { op, x, y } = cmd.x;
      if (y?.type !== 'Word' || resolveWordTextAtPosition(source, y) !== '0') {
        return undefined;
      }
      if (empty ? op !== TsEql : op !== TsGtr && op !== TsNeq) {
        return undefined;
      }
      return lengthName(x);
    }
    if (!empty && cmd?.type === 'ArithmCmd') {
      return lengthName(cmd.x);
    }
    return undefined;
  }

  /** A return exits only a function here; a standalone file might not be sourced. */
  function exits(stmt: ShellNodeOf<'Stmt'>): boolean {
    if (!sequential(stmt) || stmt.cmd?.type !== 'CallExpr' || stmt.cmd.assigns.length > 0) {
      return false;
    }
    const cmd = stmt.cmd;
    const name = source.getCommandName(cmd);
    if (name !== 'exit' && name !== 'return') {
      return false;
    }
    if (cmd.args.length > 2) {
      return false;
    }
    if (
      cmd.args.length === 2 &&
      !/^\d{1,3}$/u.test(resolveWordTextAtPosition(source, cmd.args[1]) ?? '')
    ) {
      return false;
    }
    if (name === 'exit') {
      return true;
    }
    for (let up = source.getParent(stmt); up !== undefined; up = source.getParent(up)) {
      if (up.type === 'FuncDecl') {
        return true;
      }
    }
    return false;
  }

  /**
   * Literal members cannot disappear through splitting or nullglob. Quoted empty
   * strings count as members; an unquoted pattern or a computed word does not.
   */
  function arrayMemberEvidence(assign: ShellNodeOf<'Assign'>): ArraySafety {
    if (
      variableAttributes ||
      assign.name?.value === 'FUNCNAME' ||
      assign.append ||
      assign.index !== undefined ||
      assign.array === undefined ||
      assign.array.elems.length === 0
    ) {
      return 'unproven';
    }
    let safety: ArraySafety = 'safe';
    for (const elem of assign.array.elems) {
      if (elem.index !== undefined || elem.value === undefined) return 'unproven';
      const resolution = resolveWordAtPosition(source, elem.value);
      if (resolution.static) continue;
      if (!hasLocaleOrTildeUncertainty(resolution)) return 'unproven';
      safety = 'unresolved-word';
    }
    return safety;
  }

  /** Ordinary assignments preserve other names only when no expansion can write indirectly. */
  function inertAssignment(assign: ShellNodeOf<'Assign'>): boolean {
    return (
      assign.index === undefined &&
      !assign.naked &&
      (assign.value === undefined || inert(assign.value)) &&
      (assign.array === undefined ||
        assign.array.elems.every(
          (elem) => elem.index === undefined && elem.value !== undefined && inert(elem.value),
        ))
    );
  }

  /** Transfer only the few operations whose successful effect is known locally. */
  function after(stmt: ShellNodeOf<'Stmt'>, facts: IArrayFacts): IArrayFacts {
    if (!sequential(stmt)) {
      return UNKNOWN;
    }
    const cmd = stmt.cmd;
    if (
      cmd?.type === 'BinaryCmd' &&
      cmd.op === AndStmt &&
      cmd.x !== undefined &&
      cmd.y !== undefined &&
      exits(cmd.y)
    ) {
      const name = testedArray(cmd.x, true);
      if (name !== undefined && !variableAttributes) {
        return {
          nounsetOff: facts.nounsetOff,
          nonEmpty: new Map(facts.nonEmpty).set(name, 'safe'),
        };
      }
    }
    if (cmd?.type !== 'CallExpr') {
      return UNKNOWN;
    }
    if (cmd.args.length === 0 && cmd.assigns.every(inertAssignment)) {
      const nonEmpty = new Map(facts.nonEmpty);
      for (const assign of cmd.assigns) {
        const name = assign.name?.value;
        if (name === undefined) {
          return UNKNOWN;
        }
        const evidence = arrayMemberEvidence(assign);
        if (evidence === 'unproven') nonEmpty.delete(name);
        else nonEmpty.set(name, evidence);
      }
      return { nounsetOff: facts.nounsetOff, nonEmpty };
    }
    if (source.getCommandName(cmd) === 'set' && cmd.assigns.length === 0) {
      const args = cmd.args.slice(1).map((arg) => resolveWordAtPosition(source, arg));
      const parsed = parseSetArguments(args.map((arg) => (arg.static ? arg.text : null)));
      if (parsed.stoppedBy === 'malformed') return UNKNOWN;
      let nounsetOff = facts.nounsetOff;
      for (const change of parsed.changes) {
        if (change.option === 'nounset') {
          nounsetOff = change.enable ? 'unproven' : 'safe';
        }
      }
      if (parsed.stoppedBy === 'unknown') {
        const unresolved = args.find((arg) => !arg.static);
        if (unresolved === undefined || !hasLocaleOrTildeUncertainty(unresolved)) return UNKNOWN;
        // The unresolved word can be the first positional operand. Keep the
        // evidence from the recognized prefix for edit eligibility only.
        return {
          nounsetOff: nounsetOff === 'unproven' ? 'unproven' : 'unresolved-word',
          nonEmpty: new Map([...facts.nonEmpty.keys()].map((name) => [name, 'unresolved-word'])),
        };
      }
      return { nounsetOff, nonEmpty: facts.nonEmpty };
    }
    return UNKNOWN;
  }

  /** A list is a proof boundary, rather than evidence that neighboring lists ran. */
  function siblings(stmt: ShellNodeOf<'Stmt'>): readonly ShellNodeOf<'Stmt'>[] {
    const parent = source.getParent(stmt);
    switch (parent?.type) {
      case 'File':
      case 'Block':
      case 'Subshell':
      case 'CaseItem':
        return parent.stmts;
      case 'IfClause':
        return parent.then.includes(stmt) ? parent.then : parent.cond;
      case 'ForClause':
        return parent.do;
      case 'WhileClause':
        return parent.do.includes(stmt) ? parent.do : parent.cond;
      default:
        return [];
    }
  }

  /** Entry facts never cross functions or loops; an if condition can prove its then arm. */
  function entry(first: ShellNodeOf<'Stmt'>): IArrayFacts {
    // The left side of &&/|| runs first and no evidence flows to their right
    // side, so a statement on the left spine of a list has the list's entry facts.
    let stmt = first;
    let parent: ShellNode | undefined;
    for (;;) {
      const cached = before.get(stmt);
      if (cached !== undefined) {
        return cached;
      }
      parent = source.getParent(stmt);
      if (parent?.type !== 'BinaryCmd' || parent.x !== stmt) break;
      const outer = source.getParent(parent);
      if (outer?.type !== 'Stmt') return UNKNOWN;
      stmt = outer;
    }
    let facts = UNKNOWN;
    if (
      !variableAttributes &&
      parent?.type === 'IfClause' &&
      parent.then.includes(stmt) &&
      parent.cond.length === 1
    ) {
      const name = testedArray(parent.cond[0], false);
      if (name !== undefined) {
        facts = { nounsetOff: 'unproven', nonEmpty: new Map([[name, 'safe']]) };
      }
    }
    for (const sibling of siblings(stmt)) {
      before.set(sibling, facts);
      facts = after(sibling, facts);
    }
    return before.get(stmt) ?? UNKNOWN;
  }

  return (node, name) => {
    if (dynamicEnvironment || variableAttributes) {
      return 'unproven';
    }
    let stmt: ShellNode | undefined = source.getParent(node);
    while (stmt !== undefined && stmt.type !== 'Stmt') {
      stmt = source.getParent(stmt);
    }
    if (stmt?.type !== 'Stmt' || !sequential(stmt)) {
      return 'unproven';
    }
    const cmd = stmt.cmd;
    if (cmd?.type === 'CallExpr') {
      if (cmd.assigns.length > 0 || !cmd.args.every(inert)) {
        return 'unproven';
      }
    } else if (cmd?.type === 'ForClause' && cmd.loop?.type === 'WordIter') {
      if (
        !cmd.loop.items.every(inert) ||
        !cmd.loop.items.some(
          (word) => word.range[0] <= node.range[0] && word.range[1] >= node.range[1],
        )
      ) {
        return 'unproven';
      }
    } else {
      return 'unproven';
    }
    const facts = entry(stmt);
    const member = facts.nonEmpty.get(name);
    if (facts.nounsetOff === 'safe' || member === 'safe') return 'safe';
    return member ?? facts.nounsetOff;
  };
}
