/**
 * Hand-built sh-ast records for very long flat chains.
 *
 * sh-ast's parser refuses a chain this long with a typed nesting-limit error, so
 * a parse cannot produce these trees today. They stand in for what a parser that
 * accepts long chains will return, with exactly the shape sh-ast gives a flat
 * `a && a && … && a` list or a flat `1 + 1 + … + 1` arithmetic expression: one
 * `BinaryCmd` or `BinaryArithm` level per link, nested to the left.
 *
 * Every record is a fresh shallow copy of a template taken from a real parse of a
 * two-term input, so field sets and enum values come from the parser rather than
 * from this file. Every node gets the same whole-source position pair; the tests
 * that use these trees care about traversal and copying, not about positions.
 *
 * The module is plain JavaScript so a child process can import it without a
 * TypeScript loader.
 */
import { parseWithPositionsSync } from 'sh-ast';

/** A valid, in-source position record at byte offset `offset` of a one-line source. */
function position(offset) {
  return {
    Offset: offset,
    Line: 1,
    Col: offset + 1,
    IsValid: true,
    IsRecovered: false,
    OffsetOverflow: false,
  };
}

/** The first record of `type` under `root`, searching the small template tree. */
function findFirst(root, type) {
  const pending = [root];
  while (pending.length > 0) {
    const current = pending.pop();
    if (current === null || typeof current !== 'object') continue;
    if (current.Type === type) return current;
    for (const value of Object.values(current)) pending.push(value);
  }
  throw new Error(`template parse has no ${type}`);
}

/**
 * A position snapshot that answers every node with the whole source, which is
 * all `adaptSyntaxFile` asks of one.
 */
function wholeSourceSnapshot(source) {
  const observation = { Pos: position(0), End: position(source.length) };
  return { get: () => observation };
}

/**
 * `a && a && … && a` with `links` operators, as one left-nested `BinaryCmd` per
 * link inside a single statement.
 */
export function buildAndChain(links) {
  const template = parseWithPositionsSync('a && a\n').File;
  const statement = template.Stmts[0];
  const leaf = statement.Cmd.X;
  let nested = structuredClone(leaf);
  for (let link = 0; link < links; link++) {
    nested = { ...statement, Cmd: { ...statement.Cmd, X: nested, Y: structuredClone(leaf) } };
  }
  const source = `${'a && '.repeat(links)}a\n`;
  return {
    source,
    file: { ...template, Stmts: [nested] },
    positions: wholeSourceSnapshot(source),
  };
}

/**
 * `echo $((1 + 1 + … + 1))` with `links` operators, as one left-nested
 * `BinaryArithm` per link inside an arithmetic expansion.
 */
export function buildArithmeticChain(links) {
  const template = parseWithPositionsSync('echo $((1 + 1))\n').File;
  const expansion = findFirst(template, 'ArithmExp');
  const binary = expansion.X;
  const leaf = binary.X;
  let nested = structuredClone(leaf);
  for (let link = 0; link < links; link++) {
    nested = { ...binary, X: nested, Y: structuredClone(leaf) };
  }
  expansion.X = nested;
  const source = `echo $(( ${'1 + '.repeat(links)}1 ))\n`;
  return { source, file: template, positions: wholeSourceSnapshot(source) };
}

/**
 * `v=$(a && a && … && a)` with `links` operators: the same left-nested chain as
 * {@link buildAndChain}, one construct deeper, in a variable assignment value.
 */
export function buildAndChainInSubstitution(links) {
  const template = parseWithPositionsSync('v=$(a && a)\n').File;
  const substitution = findFirst(template, 'CmdSubst');
  const statement = substitution.Stmts[0];
  const leaf = statement.Cmd.X;
  let nested = structuredClone(leaf);
  for (let link = 0; link < links; link++) {
    nested = { ...statement, Cmd: { ...statement.Cmd, X: nested, Y: structuredClone(leaf) } };
  }
  substitution.Stmts = [nested];
  const source = `v=$(${'a && '.repeat(links)}a)\n`;
  return { source, file: template, positions: wholeSourceSnapshot(source) };
}

/**
 * `local v=$(a && a && … && a)` with `links` operators: the chain inside a
 * declaration's command substitution, the shape `sh/no-masked-exit-status`
 * inspects.
 */
export function buildAndChainInDeclaration(links) {
  return chainInTemplate('local v=$(a && a)\n', `local v=$(${'a && '.repeat(links)}a)\n`, links);
}

/**
 * `f() { v=$(a && a && … && a); }` with `links` operators: the chain in a
 * function-body assignment, the shape `sh/prefer-local` inspects.
 */
export function buildAndChainInFunction(links) {
  return chainInTemplate(
    'f() { v=$(a && a); }\n',
    `f() { v=$(${'a && '.repeat(links)}a); }\n`,
    links,
  );
}

/** Replaces the `a && a` list in the template's command substitution by a `links`-operator chain. */
function chainInTemplate(templateSource, source, links) {
  const template = parseWithPositionsSync(templateSource).File;
  const substitution = findFirst(template, 'CmdSubst');
  const statement = substitution.Stmts[0];
  const leaf = statement.Cmd.X;
  let nested = structuredClone(leaf);
  for (let link = 0; link < links; link++) {
    nested = { ...statement, Cmd: { ...statement.Cmd, X: nested, Y: structuredClone(leaf) } };
  }
  substitution.Stmts = [nested];
  return { source, file: template, positions: wholeSourceSnapshot(source) };
}

/** Every object reachable from `root` through plain fields, by explicit stack. */
function reachableObjects(root) {
  const seen = new Set();
  const pending = [root];
  while (pending.length > 0) {
    const current = pending.pop();
    if (current === null || typeof current !== 'object' || seen.has(current)) continue;
    seen.add(current);
    for (const value of Object.values(current)) pending.push(value);
  }
  return seen;
}

/**
 * A deep chain embedded in a small real script, with real source positions for
 * everything outside the chain.
 *
 * `templateSource` is a one-line script whose `container` holds a two-term
 * chain, parsed for real. The chain's first statement (or, for an
 * `ArithmExp` container, its binary expression) is replaced by one with `links`
 * left-nested operators built from the template's own leaf and right-hand
 * records. `source` is the matching one-line script with the long chain written
 * out. Every chain node answers with the chain's own span; every other node
 * answers with its template position, shifted by the length the chain added, so
 * rules that compare source positions (what is declared before what) see
 * faithful ones.
 *
 * `container` is the record type holding the chain: `File`, `Block`,
 * `CmdSubst` (a `Stmts` slice), `IfClause` (pass `slice: 'Cond'`) or
 * `ArithmExp` (the expression in `X`). `index` picks the statement of the slice
 * and `side` the nesting direction.
 */
export function buildChainInContext({
  templateSource,
  source,
  links,
  container,
  slice = 'Stmts',
  index = 0,
  side = 'left',
}) {
  const parsed = parseWithPositionsSync(templateSource);
  const file = parsed.File;
  const holder = container === 'File' ? file : findFirst(file, container);
  const arithmetic = container === 'ArithmExp';
  const region = arithmetic ? holder.X : holder[slice][index];
  const regionSpan = parsed.Positions.get(region);
  const chainStart = regionSpan.Pos.Offset;
  const templateChainEnd = regionSpan.End.Offset;
  const delta = source.length - templateSource.length;

  const binary = arithmetic ? region : region.Cmd;
  // Left-nested chains grow on the `X` side (`a && b && c`); right-nested ones on `Y` (`a && (b && c)`).
  const deepSide = side === 'left' ? 'X' : 'Y';
  const flatSide = side === 'left' ? 'Y' : 'X';
  let nested = structuredClone(binary[deepSide]);
  for (let link = 0; link < links; link++) {
    const level = { ...binary, [deepSide]: nested, [flatSide]: structuredClone(binary[flatSide]) };
    nested = arithmetic ? level : { ...region, Cmd: level };
  }
  if (arithmetic) holder.X = nested;
  else holder[slice] = holder[slice].map((item, at) => (at === index ? nested : item));

  const chainNodes = reachableObjects(nested);
  const chainEnd = templateChainEnd + delta;
  const shift = (offset) => (offset >= templateChainEnd ? offset + delta : offset);
  const positions = {
    get(node) {
      if (chainNodes.has(node)) return { Pos: position(chainStart), End: position(chainEnd) };
      const observed = parsed.Positions.get(node);
      if (observed === undefined) return undefined;
      return {
        Pos: position(shift(observed.Pos.Offset)),
        End: position(shift(observed.End.Offset)),
      };
    },
  };
  return { source, file, positions };
}

/** `link`-fold repetition of `unit` for writing out a long chain's source. */
export function repeated(unit, links) {
  return unit.repeat(links);
}
