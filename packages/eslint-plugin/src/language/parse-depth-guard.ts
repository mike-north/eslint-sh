/**
 * A pre-parse check that refuses shell text the WASM parser could recurse
 * through deeply enough to exhaust the call stack.
 *
 * `sh-ast` runs its own depth estimate before parsing, but in 0.7.0 that
 * estimate misses several forms (https://github.com/mike-north/eslint-sh/issues/220):
 *
 * - `#` after `{` (as in `${#x}`) is read as a comment start, so the rest of
 *   the line is never counted.
 * - `${…}` nesting inside double quotes or an unquoted heredoc body is not
 *   counted, and neither are `$[…]` or array subscripts.
 * - Arithmetic operators the parser recurses on without any bracket are not
 *   counted: right-associative `**`, chained assignment `a=a=…`, and chained
 *   ternaries `a?1:a?1:…`, including in a `${x:offset}` slice.
 * - A run of consecutive comment lines makes the parser recurse once per
 *   line, with no nesting at all.
 * - `let` arguments are arithmetic too, so `let a=a=…` chains the same way.
 *   Only a `let` in command position counts, so `docker run --name let …`
 *   does not.
 *
 * {@link findParseDepthViolation} is a port of that estimate (sh-ast 0.7.0,
 * `dist/parse-depth-guard.js`, MIT, same author) with those gaps closed. It
 * runs before `sh-ast`'s own check, which still runs after it. Like the
 * original it may over-estimate and must never under-estimate: a closer
 * only closes the region kind it belongs to, so stray closers cannot hide
 * real nesting.
 *
 * Remove this module once `sh-ast` closes the same gaps in its own guard
 * (https://github.com/mike-north/sh-ast/issues/68).
 *
 * @see https://github.com/mike-north/eslint-sh/issues/220
 */

/**
 * The largest estimated nesting depth accepted. The same value `sh-ast` 0.7.0
 * uses. Measured through `ESLint#lintText` on Node 22, `$(` nesting (the
 * cheapest construct per level) first overflows at about 256 levels from a
 * fresh stack and about 216 with 1,000 unrelated frames already on it, so
 * 150 keeps a margin. Every other counted construct overflows later than
 * `$(` per level (a `?:` chain at about 670, an `a[` subscript at about 550,
 * `**` and `=` chains above 1,000), so counting each as one level is
 * conservative.
 *
 * @internal
 */
export const MAX_PARSE_NESTING_DEPTH = 150;

/**
 * The largest run of consecutive comment lines (blank lines between them do
 * not break a run) accepted. The parser recurses once per comment line in a
 * run. Measured as above, a run first overflows at about 21,000 lines from a
 * fresh stack and about 20,000 with 1,000 extra frames, so 10,000 keeps a
 * margin at least as wide as {@link MAX_PARSE_NESTING_DEPTH}'s.
 *
 * @internal
 */
export const MAX_COMMENT_LINE_RUN = 10_000;

/**
 * Why and where {@link findParseDepthViolation} refused a text.
 *
 * @internal
 */
export interface ParseDepthViolation {
  /** `nesting` for the depth estimate, `comment-run` for consecutive comment lines. */
  readonly kind: 'nesting' | 'comment-run';
  /** The limit exceeded: {@link MAX_PARSE_NESTING_DEPTH} or {@link MAX_COMMENT_LINE_RUN}. */
  readonly limit: number;
  /** The UTF-16 index at which the limit was first exceeded. */
  readonly index: number;
}

/**
 * A pending heredoc: the delimiter line that ends it, whether `<<-` strips
 * leading tabs, and whether the delimiter was quoted, which makes the body
 * literal text with no expansions.
 */
interface HeredocInfo {
  readonly delimiter: string;
  readonly stripLeadingTabs: boolean;
  readonly quoted: boolean;
}

/**
 * What an open region is, which decides how its contents are scanned and
 * which closer ends it:
 *
 * - `other`: `(`, `$(`, `{`, or an `if`/`for`/`while`/`until`/`select`
 *   keyword. Closed by `)`, `}`, `fi` or `done`, as in `sh-ast`.
 * - `case`: closed only by `esac`; a bare `)` in it ends a pattern.
 * - `backtick`: closed by the next unescaped backtick.
 * - `dquote`: a double-quoted string; only expansions inside it nest.
 * - `heredoc`: a heredoc body; only expansions inside it nest, and none do
 *   when the delimiter was quoted.
 * - `param`: `${…}`, closed by `}`. A default, replacement or pattern in it
 *   is a word, not arithmetic.
 * - `param-slice`: a `param` region once `${name:` turns out to start a
 *   slice (`${x:1:2}`), whose offset and length are arithmetic.
 * - `arith`: a paren inside `$((…))`/`((…))`, or `$[…]`, or a subscript
 *   `[…]` inside arithmetic. Closed by `)` or `]`.
 * - `subscript`: `name[…]` in ordinary code. Closed by `]`, or dropped at an
 *   unquoted newline, since a literal `x[` cannot span one.
 */
type RegionKind =
  | 'other'
  | 'case'
  | 'backtick'
  | 'dquote'
  | 'heredoc'
  | 'param'
  | 'param-slice'
  | 'arith-paren'
  | 'arith-bracket'
  | 'subscript';

const WHITESPACE = new Set([' ', '\t', '\n', '\r']);

/**
 * Characters that end a bare word in the keyword scan. Broader than shell
 * tokenization needs: the goal is never to merge two words, which could hide
 * a keyword.
 */
const WORD_DELIMITERS = new Set([
  ';',
  '|',
  '&',
  '(',
  ')',
  '{',
  '}',
  '[',
  ']',
  '<',
  '>',
  '`',
  '"',
  "'",
  '#',
  '\\',
  '$',
  '=',
  '?',
  '*',
  ',',
  ':',
  ' ',
  '\t',
  '\n',
  '\r',
]);

/**
 * The characters after which a `#` starts a comment: shell metacharacters.
 * `sh-ast` 0.7.0 also accepted `{`, `}`, quotes and backticks here, which made
 * `${#x}` start a comment and hid the rest of the line.
 */
const COMMENT_PRECEDERS = new Set([' ', '\t', '\n', '\r', ';', '&', '|', '(', ')', '<', '>']);

const STRUCTURAL_OPENER_KEYWORDS = new Set(['if', 'for', 'while', 'until', 'select']);
const STRUCTURAL_CLOSER_KEYWORDS = new Set(['fi', 'done']);

const IDENTIFIER_CHAR = /[A-Za-z0-9_]/u;

function isWordChar(ch: string | undefined): boolean {
  return ch !== undefined && !WORD_DELIMITERS.has(ch);
}

/**
 * Characters that end an unquoted heredoc delimiter word: sh-ast's original
 * word delimiters, minus `\\`, which escapes the next character instead.
 */
const HEREDOC_DELIMITER_ENDS = new Set([
  ';',
  '|',
  '&',
  '(',
  ')',
  '{',
  '}',
  '<',
  '>',
  '`',
  '"',
  "'",
  '#',
  ' ',
  '\t',
  '\n',
  '\r',
]);

function isDelimiterChar(ch: string | undefined): boolean {
  return ch !== undefined && !HEREDOC_DELIMITER_ENDS.has(ch);
}

/** Region kinds whose contents are arithmetic, where `**`, `?` and `=` chain. */
function isArithmetic(kind: RegionKind | undefined): boolean {
  return (
    kind === 'arith-paren' ||
    kind === 'arith-bracket' ||
    kind === 'subscript' ||
    kind === 'param-slice'
  );
}

/** The text between `${` and a `:` when that `:` directly follows the parameter name, with an optional subscript. */
const PARAMETER_NAME = /^[#!]?(?:[A-Za-z_][A-Za-z0-9_]*|[0-9]+|[@*#?$!-])(?:\[.*\])?$/su;

/** Characters after `${name:` that make it a default, assignment, error or alternative, not a slice. */
const NON_SLICE_AFTER_COLON = new Set(['-', '=', '?', '+']);

/**
 * Words after which the next word is still in command position: keywords
 * that introduce a command list, and `!` and `time`, which prefix a pipeline.
 */
const COMMAND_PREFIX_WORDS = new Set([
  'if',
  'then',
  'else',
  'elif',
  'do',
  'while',
  'until',
  '!',
  'time',
]);

/**
 * A token that leaves the next word in command position: an assignment
 * prefix (`X=1 let …`) or a builtin that runs its argument as a command.
 */
const COMMAND_PASSTHROUGH_TOKEN =
  /^(?:[A-Za-z_][A-Za-z0-9_]*(?:\[[^\]]*\])?\+?=\S*|builtin|command)$/u;

/**
 * Returns the first limit `text` exceeds, or `undefined` when it is within
 * both. Stops scanning at the first violation, so the cost stays linear in
 * the text even for adversarial input.
 *
 * @internal
 */
export function findParseDepthViolation(text: string): ParseDepthViolation | undefined {
  let bracketDepth = 0;
  let chainLen = 0;
  let violationAt: number | undefined;
  const contextStack: RegionKind[] = [];
  // Where each open region starts, parallel to `contextStack`.
  const regionStartStack: number[] = [];
  const chainLenStack: number[] = [];
  const heredocInfoStack: HeredocInfo[] = [];
  const pendingHeredocs: HeredocInfo[] = [];
  let pendingHeredocCursor = 0;
  // See sh-ast: `true` while the innermost `case`'s current arm is in pattern
  // position, where `|` is alternation, not a pipeline.
  const casePatternStack: boolean[] = [];
  const n = text.length;
  let i = 0;

  // Consecutive comment lines: how many so far, and whether the current line
  // has had anything other than whitespace before the scan position.
  let commentRun = 0;
  // Inside a `let` command's arguments, which the parser reads as arithmetic,
  // until the statement ends.
  let inLet = false;
  // Whether the next word in code mode is in command position.
  let commandStart = true;
  let lineHasContent = false;

  const top = (): RegionKind | undefined => contextStack.at(-1);

  function noteDepth(): void {
    if (violationAt === undefined && bracketDepth + chainLen > MAX_PARSE_NESTING_DEPTH) {
      violationAt = i;
    }
  }
  function pushRegion(kind: RegionKind): void {
    contextStack.push(kind);
    regionStartStack.push(i);
    chainLenStack.push(chainLen);
    chainLen = 0;
    bracketDepth++;
    noteDepth();
  }
  /** Pushes a region that does not count as a level (a quoted string). */
  function pushQuote(kind: 'dquote' | 'heredoc'): void {
    contextStack.push(kind);
    regionStartStack.push(i);
    chainLenStack.push(chainLen);
    chainLen = 0;
  }
  /** Pops the top region only if it is one of `kinds`; returns whether it did. */
  function popRegion(...kinds: readonly RegionKind[]): boolean {
    const kind = top();
    if (kind === undefined || !kinds.includes(kind)) return false;
    contextStack.pop();
    regionStartStack.pop();
    chainLen = chainLenStack.pop() ?? 0;
    if (kind !== 'dquote' && kind !== 'heredoc' && bracketDepth > 0) bracketDepth--;
    return true;
  }
  function toggleBacktick(): void {
    if (!popRegion('backtick')) pushRegion('backtick');
  }
  function chainLink(): void {
    chainLen++;
    noteDepth();
  }
  function resetChain(): void {
    // Inside arithmetic a newline, `;` or `&` does not end the expression.
    if (!isArithmetic(top())) chainLen = 0;
  }
  function inCasePatternPosition(): boolean {
    return top() === 'case' && casePatternStack.at(-1) === true;
  }
  function startNextHeredocIfAny(): void {
    if (pendingHeredocCursor < pendingHeredocs.length) {
      const next = pendingHeredocs[pendingHeredocCursor];
      pendingHeredocCursor++;
      pushQuote('heredoc');
      heredocInfoStack.push(next);
    }
  }
  /**
   * Handles a `$` expansion opener at `i` in any mode. Returns the number of
   * characters consumed, or 0 if `text[i]` does not start one.
   */
  function dollarOpener(): number {
    if (text[i] !== '$') return 0;
    const next = text[i + 1];
    if (next === '(' && text[i + 2] === '(') {
      // `$((`: both parens count, as in sh-ast, and the inside is arithmetic.
      pushRegion('arith-paren');
      pushRegion('arith-paren');
      return 3;
    }
    if (next === '(') {
      pushRegion('other');
      commandStart = true;
      return 2;
    }
    if (next === '{') {
      pushRegion('param');
      return 2;
    }
    if (next === '[') {
      pushRegion('arith-bracket');
      return 2;
    }
    return 0;
  }
  /** Whether the token before `index` leaves the word at `index` in command position. */
  function followsCommandPassthrough(index: number): boolean {
    let end = index;
    while (end > 0 && (text[end - 1] === ' ' || text[end - 1] === '\t')) end--;
    let start = end;
    while (start > 0 && !WHITESPACE.has(text[start - 1]) && text[start - 1] !== ';') {
      start--;
    }
    return start < end && COMMAND_PASSTHROUGH_TOKEN.test(text.slice(start, end));
  }
  /** Counts an arithmetic chain operator at `i`; returns the characters consumed, or 0. */
  function arithmeticChainOperator(): number {
    const ch = text[i];
    const prev = i > 0 ? text[i - 1] : undefined;
    const next = text[i + 1];
    if (ch === '*' && next === '*' && prev !== '*' && text[i + 2] !== '*') {
      chainLink();
      return 2;
    }
    if (ch === '?' && prev !== '?' && next !== '?') {
      chainLink();
      return 1;
    }
    if (ch === '=' && next !== '=' && next !== '~') {
      // An assignment, plain or compound (`+=`, `<<=`), not `==`, `!=`, `<=`, `>=`.
      const isComparison =
        prev === '=' || prev === '!' || ((prev === '<' || prev === '>') && text[i - 2] !== prev);
      if (!isComparison) {
        chainLink();
        return 1;
      }
    }
    return 0;
  }

  while (i < n) {
    if (violationAt !== undefined) break;
    const kind = top();
    const ch = text[i];

    // Consecutive comment lines. Anything but whitespace or a line-leading
    // comment, in any mode, ends the run.
    if (ch === '\n') {
      lineHasContent = false;
    } else if (!WHITESPACE.has(ch)) {
      const startsLineComment =
        ch === '#' &&
        !lineHasContent &&
        kind !== 'dquote' &&
        kind !== 'heredoc' &&
        (i === 0 || COMMENT_PRECEDERS.has(text[i - 1] ?? ''));
      if (startsLineComment) {
        commentRun++;
        if (commentRun > MAX_COMMENT_LINE_RUN) {
          return { kind: 'comment-run', limit: MAX_COMMENT_LINE_RUN, index: i };
        }
      } else {
        commentRun = 0;
      }
      lineHasContent = true;
    }

    if (kind === 'heredoc') {
      const atLineStart = i === 0 || text[i - 1] === '\n';
      const info = heredocInfoStack.at(-1);
      if (atLineStart && info !== undefined) {
        let lineEnd = i;
        while (lineEnd < n && text[lineEnd] !== '\n') lineEnd++;
        const lineRaw = text.slice(i, lineEnd);
        const compareLine = info.stripLeadingTabs ? lineRaw.replace(/^\t+/u, '') : lineRaw;
        if (compareLine === info.delimiter) {
          popRegion('heredoc');
          heredocInfoStack.pop();
          i = lineEnd < n ? lineEnd + 1 : lineEnd;
          lineHasContent = false;
          startNextHeredocIfAny();
          continue;
        }
      }
    }

    if (kind === 'heredoc' && heredocInfoStack.at(-1)?.quoted === true) {
      // A quoted delimiter makes the body literal: nothing in it nests.
      i++;
      continue;
    }

    if (kind === 'heredoc' || kind === 'dquote') {
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (kind === 'dquote' && ch === '"') {
        popRegion('dquote');
        i++;
        continue;
      }
      const consumed = dollarOpener();
      if (consumed > 0) {
        i += consumed;
        continue;
      }
      if (ch === '`') {
        toggleBacktick();
        i++;
        continue;
      }
      i++;
      continue;
    }

    // Code mode: top level, or inside any other region.
    if (ch === '\\') {
      commandStart = false;
      i += 2;
      continue;
    }
    if (ch === '#') {
      const prev = i > 0 ? text[i - 1] : undefined;
      if (prev === undefined || COMMENT_PRECEDERS.has(prev)) {
        while (i < n && text[i] !== '\n') i++;
        continue;
      }
      i++;
      continue;
    }
    if (ch === "'") {
      commandStart = false;
      i++;
      while (i < n && text[i] !== "'") i++;
      if (i < n) i++;
      continue;
    }
    if (ch === '$' && text[i + 1] === "'") {
      commandStart = false;
      i += 2;
      while (i < n && text[i] !== "'") {
        i += text[i] === '\\' ? 2 : 1;
      }
      if (i < n) i++;
      continue;
    }
    if (ch === '"') {
      commandStart = false;
      pushQuote('dquote');
      i++;
      continue;
    }
    if (ch === '`') {
      toggleBacktick();
      commandStart = top() === 'backtick';
      i++;
      continue;
    }
    if (ch === '$') commandStart = false;
    const consumedDollar = dollarOpener();
    if (consumedDollar > 0) {
      i += consumedDollar;
      continue;
    }
    if (ch === '(') {
      if (inCasePatternPosition()) {
        // `case x in (a) …`: the optional `(` before a pattern opens nothing.
        i++;
      } else if (isArithmetic(kind)) {
        pushRegion('arith-paren');
        i++;
      } else if (text[i + 1] === '(') {
        // `((` starts an arithmetic command; both parens count.
        pushRegion('arith-paren');
        pushRegion('arith-paren');
        i += 2;
      } else {
        pushRegion('other');
        commandStart = true;
        i++;
      }
      continue;
    }
    if (ch === '{') {
      pushRegion('other');
      commandStart = true;
      i++;
      continue;
    }
    if (ch === '[') {
      const prev = i > 0 ? text[i - 1] : '';
      if (isArithmetic(kind)) {
        pushRegion('arith-bracket');
      } else if (IDENTIFIER_CHAR.test(prev)) {
        pushRegion('subscript');
      }
      i++;
      continue;
    }
    if (ch === ']') {
      popRegion('arith-bracket', 'subscript');
      i++;
      continue;
    }
    if (ch === ')') {
      if (kind === 'case') {
        // A pattern terminator: the arm's action list starts.
        if (casePatternStack.length > 0) casePatternStack[casePatternStack.length - 1] = false;
        i++;
        continue;
      }
      popRegion('other', 'arith-paren');
      i++;
      continue;
    }
    if (ch === '}') {
      popRegion('other', 'param', 'param-slice');
      i++;
      continue;
    }
    if (ch === ':' && kind === 'param' && !NON_SLICE_AFTER_COLON.has(text[i + 1] ?? '')) {
      // `${name:offset}`: from here to `}` is arithmetic.
      const start = regionStartStack.at(-1) ?? i;
      if (PARAMETER_NAME.test(text.slice(start + 2, i))) {
        contextStack[contextStack.length - 1] = 'param-slice';
      }
      i++;
      continue;
    }
    if (isArithmetic(kind) || inLet) {
      const consumed = arithmeticChainOperator();
      if (consumed > 0) {
        i += consumed;
        continue;
      }
    }
    if (ch === '<' && text[i + 1] === '<' && text[i + 2] !== '<' && !isArithmetic(kind)) {
      // A `<<`/`<<-` heredoc: queue its delimiter; the body starts at the next newline.
      let j = i + 2;
      let stripLeadingTabs = false;
      if (text[j] === '-') {
        stripLeadingTabs = true;
        j++;
      }
      while (j < n && (text[j] === ' ' || text[j] === '\t')) j++;
      let delimiter = '';
      let quoted = false;
      const quote = text[j];
      if (quote === "'" || quote === '"') {
        quoted = true;
        j++;
        while (j < n && text[j] !== quote) {
          delimiter += text[j] ?? '';
          j++;
        }
        if (j < n) j++;
      } else {
        while (j < n && isDelimiterChar(text[j])) {
          if (text[j] === '\\') {
            // `<<\EOF` quotes the delimiter; the backslash is not part of it.
            quoted = true;
            j++;
            if (j < n) delimiter += text[j] ?? '';
            j++;
            continue;
          }
          delimiter += text[j] ?? '';
          j++;
        }
      }
      pendingHeredocs.push({ delimiter, stripLeadingTabs, quoted });
      i = j;
      continue;
    }
    if (ch === ';') {
      if (
        kind === 'case' &&
        casePatternStack.at(-1) === false &&
        (text[i + 1] === ';' || text[i + 1] === '&')
      ) {
        casePatternStack[casePatternStack.length - 1] = true;
      }
      inLet = false;
      commandStart = true;
      resetChain();
      i++;
      continue;
    }
    if (ch === '\n') {
      if (kind === 'subscript') popRegion('subscript');
      inLet = false;
      commandStart = true;
      resetChain();
      i++;
      startNextHeredocIfAny();
      continue;
    }
    if ((ch === '&' || ch === '|') && (text[i + 1] === '&' || text[i + 1] === '|')) {
      inLet = false;
      commandStart = true;
      if (!inCasePatternPosition()) chainLink();
      i += 2;
      continue;
    }
    if (ch === '|') {
      inLet = false;
      commandStart = true;
      if (!inCasePatternPosition()) chainLink();
      i++;
      continue;
    }
    if (ch === '&') {
      inLet = false;
      commandStart = true;
      resetChain();
      i++;
      continue;
    }
    if (isWordChar(ch)) {
      let j = i + 1;
      while (j < n && isWordChar(text[j])) j++;
      const word = text.slice(i, j);
      const inCommandPosition = commandStart || followsCommandPassthrough(i);
      commandStart = COMMAND_PREFIX_WORDS.has(word);
      if (!isArithmetic(kind) && kind !== 'param') {
        if (STRUCTURAL_OPENER_KEYWORDS.has(word)) {
          pushRegion('other');
        } else if (STRUCTURAL_CLOSER_KEYWORDS.has(word)) {
          popRegion('other');
        } else if (word === 'case') {
          pushRegion('case');
          casePatternStack.push(true);
        } else if (word === 'esac' && popRegion('case')) {
          casePatternStack.pop();
        } else if (word === 'let' && inCommandPosition) {
          inLet = true;
        }
      }
      i = j;
      continue;
    }
    i++;
  }

  return violationAt === undefined
    ? undefined
    : { kind: 'nesting', limit: MAX_PARSE_NESTING_DEPTH, index: violationAt };
}
