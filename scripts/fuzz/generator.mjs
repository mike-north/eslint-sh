/**
 * A grammar-based generator of valid, harmless shell programs, for fuzzing
 * eslint-sh (see `README.md` in this folder).
 *
 * `generateProgram(seed)` returns one program that is a pure function of the
 * seed. The grammar deliberately over-weights what real scripts rarely
 * combine: multibyte text (accented, combining-mark, CJK, right-to-left,
 * astral-plane and ZWJ-sequence characters, and the Unicode line separators),
 * CRLF and mixed line endings, here-documents (quoted, unquoted, tab-stripped,
 * several per line, inside command substitutions and function bodies), nested
 * command substitutions, every quoting style, arrays, and functions.
 *
 * Every generated program is also **well-behaved**, so that a fix's effect on
 * behaviour can be measured by running the program before and after it:
 *
 * - it uses only shell builtins plus `cat`, writes no files, touches nothing
 *   outside its working directory, and terminates (every loop is bounded);
 * - no command fails outside a condition, no pipeline stage fails, and no
 *   variable is read before it is assigned, so turning on `errexit`,
 *   `nounset` and `pipefail` (the `require-strict-mode` fix) cannot change
 *   what it does;
 * - every variable name is unique to the program, a function reads only its
 *   own variables, its arguments and the constants assigned before any
 *   function, and nothing outside a function reads what it assigns, so
 *   declaring a function's variables `local` (the `prefer-local` fix) cannot
 *   change what it does either;
 * - it exits with a status the generator knows (`expectedStatus`).
 *
 * These invariants are checked by `generator.test.mjs`, which runs generated
 * programs in real shells with and without a strict prologue.
 */
import { Rng } from './rng.mjs';

/**
 * Text fragments that literals are assembled from. Each group stresses a
 * different way a UTF-16 index, a UTF-8 byte offset and a user-perceived
 * character disagree.
 */
const TEXT = {
  ascii: ['a', 'b', 'x', 'hello', 'value', 'item', 'Z9', 'path/to', 'k=v', 'v1.2'],
  latin: ['héllo', 'wörld', 'ñandú', 'façade', 'ß', 'İstanbul', 'ǅ', 'ﬀ'],
  // Base letters followed by one or more combining marks.
  combining: ['e\u0301', 'n\u0303o', 'a\u0308\u0323', 'Z\u0351\u0352\u0353', 'o\u0338'],
  cjk: ['日本語', '漢字', '한국어', '中文字', 'ｶﾀｶﾅ'],
  rtl: ['שלום', 'مرحبا', 'abc\u200fdef'],
  // Characters outside the Basic Multilingual Plane: surrogate pairs in JavaScript.
  astral: ['😀', '🎉', '𝔘𝔫𝔦', '𠀋', '🧪', '𓀀', '🂡'],
  // Multi-code-point graphemes: ZWJ sequences, flags, skin tones, variation selectors.
  sequences: [
    '👨\u200d👩\u200d👧\u200d👦',
    '🇯🇵',
    '🏳\ufe0f\u200d🌈',
    '👍🏽',
    '☃\ufe0f',
    '1\ufe0f\u20e3',
  ],
  // Invisible and separator characters that are not shell syntax.
  invisible: ['\u00a0', '\u200b', '\u200d', '\u2060', '\u00ad'],
  // Characters some line counters treat as line breaks; the shell does not.
  separators: ['\u2028', '\u2029', '\u0085', '\u000b', '\u000c'],
};

/** ASCII characters with meaning to the shell, which literals must quote correctly. */
const SPECIAL = [' ', '$', "'", '"', '\\', '*', '?', '[', ']', '#', ';', '&', '|', '(', ')'];
const SPECIAL_MORE = ['<', '>', '{', '}', '~', '`', '!', '%', '=', ',', '-', ':', '@', '^', '\t'];

/** Words safe to write bare (no quoting) in every word context. */
const BARE_SAFE = /^[A-Za-z0-9_.,:@%+/=-]+$/u;
/** Text safe to write bare inside `${v#…}`-style patterns and case patterns. */
const PATTERN_SAFE = /^[A-Za-z0-9_À-˿Ͱ-῿\u3000-鿿가-힣]+$/u;
/** Non-ASCII text a shell treats as ordinary word characters (letters, CJK, emoji). */
const BARE_MULTIBYTE_GROUPS = ['latin', 'combining', 'cjk', 'astral', 'sequences'];

/** The sandbox's directories (see `sandbox.mjs`), which `cd` may enter. */
export const SANDBOX_DIRS = ['a', 'a/b', 'dír ü', '日本'];

/**
 * The text a program's standard input carries, for unguarded `read`s and
 * `select`s: more lines than any program can consume, so a plain `read` of
 * standard input never reaches end of file and never fails.
 */
export const STDIN_TEXT = Array.from(
  { length: 4000 },
  (_, i) => `${['stdin line', 'zweite Zeile é', '三行目', 'ligne 😀'][i % 4]} ${i}\n`,
).join('');

/** Base names for variables; a program-wide counter makes each one unique. */
const VAR_BASES = ['name', 'msg', 'item', 'dir', 'tmp', 'result', 'line', 'word', 'val', 'out'];
const CONST_BASES = ['GREETING', 'LABEL', 'PREFIX', 'SUFFIX', 'MODE', 'TITLE'];

/**
 * Bounds on calls a function body, and the whole program, may execute,
 * counting each call as its callee's own cost and multiplying by the
 * iterations of every enclosing loop.
 */
const FUNCTION_CALL_BUDGET = 12;
const PROGRAM_CALL_BUDGET = 60;
/** The most times any generated loop iterates. */
const MAX_ITERATIONS = 3;

/**
 * Lexical scope as the generator tracks it: which variables are certainly
 * assigned at this point, and of what kind (`str`, `num`, `arr`, `assoc`).
 * A child scope sees its parent's variables; what it assigns is forgotten
 * when it closes, which is exact for subshells and command substitutions and
 * conservative for branches and loop bodies. A function scope sees only the
 * program's constants beyond itself.
 */
class Scope {
  constructor(parent, { functionBoundary = false, constants = null } = {}) {
    this.parent = parent;
    this.functionBoundary = functionBoundary;
    this.constants = constants;
    this.vars = new Map();
  }

  define(name, kind) {
    this.vars.set(name, kind);
  }

  /** Every visible variable of `kind`, nearest scope first. */
  visible(kind) {
    const names = [];
    for (let s = this; s !== null; s = s.parent) {
      for (const [name, k] of s.vars) if (k === kind) names.push(name);
      if (s.functionBoundary) {
        for (const [name, k] of s.constants) if (k === kind) names.push(name);
        break;
      }
    }
    return names;
  }
}

/**
 * Program text under construction. A here-document's body cannot be written
 * where its operator is: it starts after the next newline. `heredoc` queues a
 * body and `nl` writes the newline and then every queued body, which is how
 * the shell reads them, so a statement can open a here-document in the
 * middle of a line (`cat <<A; cat <<B`) or inside a compound command written
 * on one line.
 */
class Out {
  constructor() {
    this.text = '';
    this.pending = [];
  }

  w(s) {
    this.text += s;
  }

  nl() {
    this.text += '\n';
    for (const body of this.pending) this.text += body;
    this.pending = [];
  }

  heredoc(body) {
    this.pending.push(body);
  }

  get hasPending() {
    return this.pending.length > 0;
  }
}

/**
 * Encodes `value` as one shell word part in single quotes. A `'` inside is
 * written `'\\''`, or `'"'"'` with `noBackslash`.
 */
function singleQuoted(value, { noBackslash = false } = {}) {
  return `'${value.replaceAll("'", noBackslash ? `'"'"'` : `'\\''`)}'`;
}

/** Encodes `value` in double quotes, escaping the four characters special there. */
function doubleQuoted(value) {
  return `"${value.replace(/[\\"$`]/gu, '\\$&')}"`;
}

/** Encodes `value` with a backslash before every character the shell would otherwise read. */
function backslashed(value) {
  let out = '';
  for (const ch of value) {
    out += /[A-Za-z0-9_./,:@%+=-]/u.test(ch) || ch.codePointAt(0) > 0x7f ? ch : `\\${ch}`;
  }
  return out;
}

/**
 * `left` followed by `right` in one word. An unquoted `$name` followed by
 * name characters would read as a longer name, so it is braced first. A
 * non-ASCII character counts: Bash on macOS in a UTF-8 locale reads its lead
 * byte as part of the name, so `$Xé` is an unset variable there and not on Linux.
 */
function joinParts(left, right) {
  if (/\$[A-Za-z_][A-Za-z0-9_]*$/u.test(left) && /^(?:[A-Za-z0-9_]|[^\p{ASCII}])/u.test(right)) {
    return left.replace(/\$([A-Za-z_][A-Za-z0-9_]*)$/u, '$${$1}') + right;
  }
  return left + right;
}

/** The generator proper: one instance builds one program from one `Rng`. */
class Generator {
  constructor(rng) {
    this.rng = rng;
    this.dialect = rng.chance(0.62) ? 'bash' : 'posix';
    this.bash = this.dialect === 'bash';
    this.indentUnit = rng.pick(['  ', '    ', '\t', '', '  ']);
    this.counter = 0;
    this.constants = new Map();
    this.top = new Scope(null);
    /** Functions callable from top-level code, in definition order. */
    this.funcs = [];
    /** Variables declared read-only, which must never be assigned again. */
    this.readonly = new Set();
    /** Call cost of top-level code; see `funcsFor`. */
    this.main = { cost: 0 };
    this.usesEval = false;
    // Per-program emphasis, so that some programs are dense in one feature.
    this.weightHeredoc = rng.pick([1, 1, 3, 6]);
    this.weightMultibyte = rng.pick([0.3, 0.6, 0.9]);
    this.weightSubst = rng.pick([0.5, 1, 2]);
    this.weightArrays = this.bash ? rng.pick([0, 1, 3]) : 0;
    this.weightDirectives = rng.pick([0, 0, 1, 3]);
    // Most programs are small: parsing dominates the fuzzer's cost and grows
    // with program size, and a small program minimizes well. A small program
    // still draws on every feature; it just combines fewer of them.
    this.small = rng.chance(0.75);
    /** How deeply compound commands nest. */
    this.maxDepth = this.small ? 2 : rng.pick([2, 3]);
  }

  /** A fresh, program-unique number for a name. */
  fresh() {
    this.counter += 1;
    return this.counter;
  }

  /** A fresh variable name: lower case (a `prefer-local` candidate) or, sometimes, UPPER case. */
  freshVar(upper = false) {
    const base = this.rng.pick(VAR_BASES);
    const n = this.fresh();
    return upper ? `${base.toUpperCase()}_${n}` : `${base}${n}`;
  }

  // ---------------------------------------------------------------- text

  /** One fragment of literal text, multibyte with the program's emphasis. */
  fragment() {
    const { rng } = this;
    if (!rng.chance(this.weightMultibyte)) {
      return rng.chance(0.15)
        ? rng.pick(rng.chance(0.6) ? SPECIAL : SPECIAL_MORE)
        : rng.pick(TEXT.ascii);
    }
    const group = rng.weighted([
      [3, 'latin'],
      [3, 'combining'],
      [3, 'cjk'],
      [1, 'rtl'],
      [4, 'astral'],
      [3, 'sequences'],
      [1, 'invisible'],
      [1, 'separators'],
    ]);
    return rng.pick(TEXT[group]);
  }

  /** A literal string value: one to four fragments, optionally with a newline inside. */
  literalValue({ multiline = false } = {}) {
    const { rng } = this;
    let value = '';
    const count = rng.range(1, 3);
    for (let i = 0; i < count; i++) {
      if (i > 0 && rng.chance(0.3)) value += ' ';
      value += this.fragment();
      if (multiline && rng.chance(0.08)) value += '\n';
    }
    return value;
  }

  /** A value that may be written bare: ASCII-safe or plain multibyte letters. */
  bareValue() {
    const { rng } = this;
    if (rng.chance(0.5)) return rng.pick(TEXT.ascii.filter((t) => BARE_SAFE.test(t)));
    return rng.pick(TEXT[rng.pick(BARE_MULTIBYTE_GROUPS)]);
  }

  /** Encodes a literal `value` as a word part in a randomly chosen quoting style. */
  quote(value, { allowBare = true, allowBackslash = true } = {}) {
    const { rng } = this;
    const styles = [
      [4, 'single'],
      [4, 'double'],
      [this.bash && (allowBackslash || !/['\\]/u.test(value)) ? 2 : 0, 'ansi'],
      [this.bash ? 0.5 : 0, 'locale'],
      [allowBackslash && !value.includes('\n') ? 1.5 : 0, 'backslash'],
      [allowBare && (BARE_SAFE.test(value) || PATTERN_SAFE.test(value)) ? 3 : 0, 'bare'],
      [[...value].length > 1 && !value.includes('\n') ? 1.5 : 0, 'mixed'],
    ];
    switch (rng.weighted(styles)) {
      case 'single':
        return singleQuoted(value, { noBackslash: !allowBackslash });
      case 'double':
        return doubleQuoted(value);
      case 'ansi':
        return this.ansiQuoted(value);
      case 'locale':
        return `$${doubleQuoted(value)}`;
      case 'backslash':
        return backslashed(value);
      case 'bare':
        return value;
      default: {
        // Split at a code point boundary and quote each half differently.
        const chars = [...value];
        const cut = rng.range(1, chars.length - 1);
        const left = chars.slice(0, cut).join('');
        const right = chars.slice(cut).join('');
        const enc = (v) =>
          rng.weighted([
            [1, (t) => singleQuoted(t, { noBackslash: !allowBackslash })],
            [1, doubleQuoted],
            [this.bash && (allowBackslash || !/['\\]/u.test(v)) ? 1 : 0, (t) => this.ansiQuoted(t)],
            [allowBackslash ? 1 : 0, backslashed],
          ])(v);
        return enc(left) + enc(right);
      }
    }
  }

  /**
   * Encodes `value` as a Bash ANSI-C string (`$'…'`), spelling some
   * characters as escapes (`é`, `\U0001F600`, `\x41`, `\101`) so that
   * the source text and the value differ in length.
   */
  ansiQuoted(value) {
    const { rng } = this;
    let out = "$'";
    for (const ch of value) {
      const cp = ch.codePointAt(0);
      if (ch === '\\') out += '\\\\';
      else if (ch === "'") out += "\\'";
      else if (ch === '\n') out += '\\n';
      else if (ch === '\t') out += '\\t';
      else if (cp > 0xffff && rng.chance(0.5)) out += `\\U${cp.toString(16).padStart(8, '0')}`;
      else if (cp > 0x7f && cp <= 0xffff && rng.chance(0.4))
        out += `\\u${cp.toString(16).padStart(4, '0')}`;
      else if (cp >= 0x41 && cp <= 0x5a && rng.chance(0.2)) out += `\\x${cp.toString(16)}`;
      else if (cp >= 0x61 && cp <= 0x7a && rng.chance(0.1))
        out += `\\${cp.toString(8).padStart(3, '0')}`;
      else out += ch;
    }
    return `${out}'`;
  }

  /** A case or `${v#…}` pattern: a literal, possibly with `*` and `?` around it. */
  pattern() {
    const { rng } = this;
    const core = rng.pick(TEXT[rng.pick(['ascii', 'latin', 'cjk', 'astral', 'combining'])]);
    const lit = PATTERN_SAFE.test(core) && rng.chance(0.5) ? core : singleQuoted(core);
    return rng.pick(['', '*', '?']) + lit + rng.pick(['', '*', '*', '?']);
  }

  // ---------------------------------------------------------------- words

  /**
   * One shell word in an argument position: one to three parts, each a
   * quoted literal, a variable expansion, a command substitution, an
   * arithmetic expansion or a positional parameter. `oneLine` forbids parts
   * that span lines, which a word must not when a here-document is pending.
   */
  word(ctx, { oneLine = false, inArray = false } = {}) {
    const { rng } = this;
    const count = rng.weighted([
      [6, 1],
      [3, 2],
      [1, 3],
    ]);
    let out = '';
    for (let i = 0; i < count; i++) out = joinParts(out, this.wordPart(ctx, { oneLine, inArray }));
    return out;
  }

  /** One part of a word; see `word`. */
  wordPart(ctx, { oneLine, inArray }) {
    const { rng } = this;
    const strs = ctx.scope.visible('str');
    const nums = ctx.scope.visible('num');
    const arrs = ctx.scope.visible('arr');
    const assocs = ctx.scope.visible('assoc');
    const arity = ctx.func?.arity ?? 0;
    const kind = rng.weighted([
      [5, 'literal'],
      [strs.length > 0 ? 4 : 0, 'str'],
      [nums.length > 0 ? 1 : 0, 'num'],
      [arrs.length > 0 ? 1.5 : 0, 'arr'],
      [assocs.length > 0 ? 0.7 : 0, 'assoc'],
      [ctx.depth < this.maxDepth ? this.weightSubst : 0, 'subst'],
      [0.6, 'arith'],
      [arity > 0 ? 1.5 : 0, 'positional'],
    ]);
    switch (kind) {
      case 'literal':
        // Bash 5.2 rejects an unquoted backslash escape (`\&`, `'\''`) in an
        // array literal inside `$( )`, though the shell grammar allows it.
        return this.quote(this.literalValue({ multiline: !oneLine }), { allowBackslash: !inArray });
      case 'str':
        return this.strExpansion(rng.pick(strs));
      case 'num': {
        const n = rng.pick(nums);
        return rng.pick([`"$${n}"`, `$${n}`, `$((${n} + ${rng.range(0, 9)}))`, `"\${#${n}}"`]);
      }
      case 'arr':
        return this.arrExpansion(rng.pick(arrs));
      case 'assoc': {
        const m = rng.pick(assocs);
        return rng.pick([`"\${${m}[k1]}"`, `"\${#${m}[@]}"`, `\${${m}[k2]}`]);
      }
      case 'subst':
        return this.commandSubstitution(ctx, { oneLine });
      case 'arith':
        return this.arithmetic(ctx);
      default: {
        const p = rng.range(1, arity);
        return rng.pick([`"$${p}"`, `"\${${p}}"`, `$${p}`, '"$@"', '"$#"', '"$*"']);
      }
    }
  }

  /**
   * A word that is always exactly one field: every part is quoted (or a
   * literal with nothing to split or glob), so a `for` list built from these
   * iterates once per word, which keeps loops bounded.
   */
  fieldWord(ctx) {
    const { rng } = this;
    const strs = ctx.scope.visible('str');
    let out = '';
    for (let i = rng.range(1, 2); i > 0; i--) {
      out = joinParts(
        out,
        rng.weighted([
          [3, () => this.quote(this.literalValue())],
          [strs.length > 0 ? 2 : 0, () => `"$${rng.pick(strs)}"`],
          [strs.length > 0 ? 1 : 0, () => `"\${${rng.pick(strs)}%${this.pattern()}}"`],
          [
            ctx.depth < this.maxDepth ? 1 : 0,
            () => `"$(printf '%s' ${this.word(ctx, { oneLine: true })})"`,
          ],
        ])(),
      );
    }
    return out;
  }

  /** An expansion of string variable `v` in one of the forms the dialect supports. */
  strExpansion(v) {
    const { rng } = this;
    const pat = () => this.pattern();
    const forms = [
      [5, () => `"$${v}"`],
      [3, () => `"\${${v}}"`],
      [3, () => `$${v}`],
      [1, () => `\${${v}}`],
      [1, () => `"\${${v}:-${this.bareValue()}}"`],
      [1, () => `"\${${v}:+${this.bareValue()}}"`],
      [1, () => `"\${${v}#${pat()}}"`],
      [1, () => `"\${${v}##${pat()}}"`],
      [1, () => `"\${${v}%${pat()}}"`],
      [1, () => `\${${v}%%${pat()}}`],
      [1, () => `"\${#${v}}"`],
    ];
    if (this.bash) {
      forms.push(
        [1, () => `"\${${v}/${pat()}/${this.bareValue()}}"`],
        [1, () => `"\${${v}//${pat()}}"`],
        [1, () => `"\${${v}:${rng.range(0, 3)}:${rng.range(0, 3)}}"`],
        [0.7, () => `"\${${v}^^}"`],
        [0.7, () => `"\${${v},}"`],
        [0.5, () => `"\${${v}@Q}"`],
      );
    }
    return rng.weighted(forms)();
  }

  /** An expansion of indexed array `a`. */
  arrExpansion(a) {
    return this.rng.pick([
      `"\${${a}[@]}"`,
      `\${${a}[*]}`,
      `"\${${a}[0]}"`,
      `"\${#${a}[@]}"`,
      `"\${${a}[-1]}"`,
      `\${${a}[-1]}`,
      `"\${${a}[@]:1}"`,
      `"\${!${a}[@]}"`,
      `"\${${a}[1]:-x}"`,
    ]);
  }

  /** `$((…))` over numeric variables and literals: only `+`, `-` and `*`, so it never fails. */
  arithmetic(ctx) {
    const { rng } = this;
    const nums = ctx.scope.visible('num');
    const operand = () =>
      nums.length > 0 && rng.chance(0.6)
        ? rng.pick([nums[rng.int(nums.length)], `$${rng.pick(nums)}`])
        : String(rng.range(0, 99));
    let expr = operand();
    for (let i = rng.range(0, 2); i > 0; i--) expr += ` ${rng.pick(['+', '-', '*'])} ${operand()}`;
    if (rng.chance(0.2)) expr = `(${expr})`;
    if (ctx.depth < this.maxDepth && rng.chance(0.1))
      expr += ` + $(printf '%s' ${rng.range(0, 9)})`;
    return rng.chance(0.3) ? `"$((${expr}))"` : `$((${expr}))`;
  }

  /**
   * A command substitution: `$(…)` (quoted or not, on one line or several,
   * possibly holding a here-document, a `case`, a subshell or a nested
   * substitution) or a single-level backquote form.
   */
  commandSubstitution(ctx, { oneLine }) {
    const { rng } = this;
    const inner = {
      ...ctx,
      scope: new Scope(ctx.scope),
      depth: ctx.depth + 1,
      inLoop: null,
      straight: false,
    };
    if (rng.chance(0.12)) {
      // Backquotes: their contents are re-read with backslash escapes, so keep them plain.
      const value = this.literalValue().replace(/[\\`$\n']/gu, '');
      const body = `printf '%s' ${singleQuoted(value || 'bq')}`;
      return rng.chance(0.5) ? `"\`${body}\`"` : `\`${body}\``;
    }
    const sub = new Out();
    const form = rng.weighted([
      [6, 'stmts'],
      [1, 'case'],
      [1, 'subshell'],
      [this.funcsFor(ctx).length > 0 ? 2 : 0, 'call'],
    ]);
    const multiline = !oneLine && rng.chance(0.3);
    if (form === 'case') {
      // A `case` inside `$( )`: its `)` must not close the substitution.
      const subject = this.word(inner, { oneLine: true });
      sub.w(
        `case ${subject} in ${this.pattern()}) printf '%s' ${this.word(inner, { oneLine: true })};; `,
      );
      sub.w(`*) printf '%s' ${this.quote(this.literalValue())};; esac`);
    } else if (form === 'subshell') {
      // `$( (` needs the space, or it would read as `$((` arithmetic.
      sub.w(` (printf '%s' ${this.word(inner, { oneLine: true })})`);
    } else if (form === 'call') {
      const f = rng.pick(this.funcsFor(ctx));
      sub.w(this.callText(inner, f, { oneLine: true }));
    } else if (multiline) {
      // A here-document only in the last command: Bash 5.2 misreads commands that
      // follow a here-document inside `$( )` (it printed `n` for `printf '%s\n' "$d"`).
      sub.nl();
      const plain = { ...inner, noHeredoc: true };
      this.block(plain, sub, rng.range(0, 1), 'lines');
      if (rng.chance(0.4)) {
        sub.w(plain.indent);
        this.heredocStmt(plain, sub);
        sub.nl();
      } else {
        this.block(plain, sub, 1, 'lines');
      }
    } else {
      // On one line, a here-document's body would have nowhere to go before `)`.
      this.block({ ...inner, noHeredoc: true }, sub, rng.range(1, 2), 'inline', { oneLine: true });
    }
    if (sub.hasPending) sub.nl();
    // `$((` would open an arithmetic expansion instead.
    const text = sub.text.startsWith('(') ? `$( ${sub.text})` : `$(${sub.text})`;
    return rng.chance(0.6) ? `"${text}"` : text;
  }

  // ---------------------------------------------------------------- statements

  /** Functions `ctx` may call: those defined before the current one, plus nested ones in scope. */
  funcsFor(ctx) {
    // Inside a `cd`, a call could run a function's own `cd` from a directory the sandbox lacks.
    if (ctx.inCd) return [];
    // A budget on calls executed, so that functions calling functions inside
    // loops cannot make a program run for exponentially long.
    const owner = ctx.func ?? this.main;
    const limit = ctx.func ? FUNCTION_CALL_BUDGET : PROGRAM_CALL_BUDGET;
    const mult = ctx.mult ?? 1;
    // Where standard input is a read loop's input, no function that reads it.
    return (ctx.func ? ctx.func.callable : this.funcs).filter(
      (f) => owner.cost + f.cost * mult <= limit && !(ctx.stdinRedirected && f.readsStdin),
    );
  }

  /** The text of a call to function `f`, with exactly as many arguments as it reads. */
  callText(ctx, f, { oneLine = false } = {}) {
    (ctx.func ?? this.main).cost += f.cost * (ctx.mult ?? 1);
    if (f.readsStdin && ctx.func) ctx.func.readsStdin = true;
    let text = f.name;
    // An empty quoted part makes each argument at least one field, however its
    // expansions split, so the callee always receives every parameter it reads.
    for (let i = 0; i < f.arity; i++)
      text += ` ${this.word(ctx, { oneLine })}${this.rng.pick(["''", '""'])}`;
    return text;
  }

  /**
   * Writes `count` statements into `out`, either one per line (`lines`,
   * indented, with comments and directive comments between them) or joined
   * on the current line (`inline`, separated by `;`). The caller writes what
   * surrounds the block. A block written `lines` ends having written its
   * final newline.
   */
  block(ctx, out, count, style, opts = {}) {
    const { rng } = this;
    for (let i = 0; i < count; i++) {
      if (style === 'lines') {
        if (rng.chance(0.06)) (out.w(rng.pick(['', ' ', '\t'])), out.nl());
        if (rng.chance(0.08)) this.commentLine(ctx, out);
        if (rng.chance(0.04 * this.weightDirectives)) this.directiveLine(ctx, out);
        out.w(ctx.indent);
        this.statement(ctx, out, opts);
        if (!out.hasPending && rng.chance(0.06)) out.w(` ${this.trailingComment()}`);
        else if (rng.chance(0.03 * this.weightDirectives)) {
          out.w(
            ` # eslint-disable-line ${rng.pick(['sh/quote-expansions', 'sh/no-eval', 'sh/prefer-local'])}`,
          );
        }
        if (rng.chance(0.03)) out.w(rng.pick([' ', '\t', '  ']));
        out.nl();
      } else {
        if (i > 0) out.w(rng.pick(['; ', ';', ' ; ']));
        this.statement(ctx, out, { ...opts, oneLine: true });
      }
    }
  }

  /** A full-line comment, multibyte. */
  commentLine(ctx, out) {
    out.w(
      `${ctx.indent}#${this.rng.pick([' ', '', '  '])}${this.literalValue().replace(/\n/gu, ' ')}`,
    );
    out.nl();
  }

  /** A trailing comment for the end of a statement line. */
  trailingComment() {
    return `# ${this.literalValue().replace(/\n/gu, ' ')}`;
  }

  /**
   * An ESLint directive comment line: a `disable-next-line` (used or not,
   * which exercises the unused-directive fix), or a block disable / enable
   * pair half, with a multibyte justification.
   */
  directiveLine(ctx, out) {
    const { rng } = this;
    const rule = rng.pick([
      'sh/quote-expansions',
      'sh/no-unchecked-cd',
      'sh/require-tty-guard',
      'sh/prefer-local',
      'sh/no-eval',
      'sh/quote-expansions, sh/no-eval',
    ]);
    const kind = rng.weighted([
      [5, 'disable-next-line'],
      [1, 'disable'],
      [1, 'enable'],
    ]);
    const why = rng.chance(0.5) ? ` -- ${this.literalValue().replace(/\n/gu, ' ')}` : '';
    out.w(`${ctx.indent}# eslint-${kind} ${rule}${why}`);
    out.nl();
  }

  /**
   * One statement, written into `out` with no terminator. `opts.oneLine`
   * means the statement shares its line with others, so it must not span
   * lines; `opts.noHeredoc` forbids here-documents.
   */
  statement(ctx, out, opts = {}) {
    const { rng } = this;
    if (ctx.noHeredoc) opts = { ...opts, noHeredoc: true };
    const oneLine = opts.oneLine || out.hasPending;
    const nested = ctx.depth < this.maxDepth;
    const funcs = this.funcsFor(ctx);
    const kind = rng.weighted([
      [10, 'print'],
      [8, 'assign'],
      [nested ? 4 : 0, 'if'],
      [nested ? 2 : 0, 'case'],
      [nested ? 3 : 0, 'for'],
      [nested ? 1.5 : 0, 'whileCounter'],
      [nested ? 2 : 0, 'whileRead'],
      [opts.noHeredoc ? 0 : 3 * this.weightHeredoc, 'heredoc'],
      [nested ? 2 : 0, 'group'],
      [funcs.length > 0 ? 6 : 0, 'call'],
      [nested && !ctx.inCd ? 1 : 0, 'cd'],
      [1, 'readStdin'],
      // A plain read of standard input, which `require-tty-guard` offers to wrap.
      // Never where standard input is a read loop's input, which runs out.
      [ctx.stdinRedirected ? 0 : 1, 'readStdinPlain'],
      [opts.noHeredoc ? 1 : 2, 'readInput'],
      [2 * this.weightArrays, 'array'],
      [this.bash ? 1 : 0, 'mapfile'],
      [1, 'list'],
      [1, 'pipeline'],
      [0.3, 'eval'],
      [0.4, 'background'],
      // Only straight-line in a function body, so the definition has certainly run before a call.
      [ctx.func && ctx.straight && nested ? 0.6 : 0, 'nestedFunction'],
      [ctx.func ? 0.6 : 0, 'globalDecl'],
      [0.5, 'noop'],
    ]);
    switch (kind) {
      case 'print':
        return this.printStmt(ctx, out, oneLine);
      case 'assign':
        return this.assignStmt(ctx, out, oneLine);
      case 'if':
        return this.ifStmt(ctx, out, oneLine);
      case 'case':
        return this.caseStmt(ctx, out, oneLine);
      case 'for':
        return this.forStmt(ctx, out, oneLine);
      case 'whileCounter':
        return this.whileCounterStmt(ctx, out, oneLine);
      case 'whileRead':
        return this.whileReadStmt(ctx, out, oneLine, opts);
      case 'heredoc':
        return this.heredocStmt(ctx, out);
      case 'group':
        return this.groupStmt(ctx, out, oneLine);
      case 'call':
        return out.w(this.callText(ctx, rng.pick(funcs), { oneLine }));
      case 'cd':
        return this.cdStmt(ctx, out, oneLine);
      case 'readStdin':
        return this.readStdinStmt(ctx, out);
      case 'readStdinPlain':
        return this.readStdinPlainStmt(ctx, out, oneLine);
      case 'readInput':
        return this.readInputStmt(ctx, out, opts);
      case 'array':
        return this.arrayStmt(ctx, out, oneLine);
      case 'mapfile':
        return this.mapfileStmt(ctx, out, opts);
      case 'list':
        return this.listStmt(ctx, out, oneLine);
      case 'pipeline':
        return this.pipelineStmt(ctx, out, oneLine);
      case 'eval':
        return this.evalStmt(ctx, out);
      case 'background':
        return out.w(`printf '%s\\n' ${this.word(ctx, { oneLine: true })} >/dev/null & wait`);
      case 'nestedFunction':
        return this.functionDef(ctx, out, { nested: true });
      case 'globalDecl':
        return this.globalDeclStmt(ctx, out, oneLine);
      default:
        return out.w(rng.pick([':', 'true', ': noop']));
    }
  }

  printStmt(ctx, out, oneLine) {
    const { rng } = this;
    const words = [];
    for (let i = rng.range(1, 3); i > 0; i--) words.push(this.word(ctx, { oneLine }));
    if (this.bash && rng.chance(0.05)) {
      // Brace expansion: one word that becomes several. Only as an argument
      // here: in an assignment-like word (`readonly x={a,b}`) it would assign twice.
      words.push(`{${[this.bareValue(), this.bareValue()].join(',')}}`);
    }
    let args = words.join(' ');
    // A line continuation inside a long command, when nothing is pending.
    if (!oneLine && words.length > 1 && rng.chance(0.15)) {
      args = words.join(` \\\n${ctx.indent}${this.indentUnit}`);
    }
    if (rng.chance(0.75)) {
      // A format led by a letter, never by `-`, which `printf` would read as an option.
      const fmt = rng.pick([
        "'%s\\n'",
        '"%s\\n"',
        "'[%s]\\n'",
        "'%s|'",
        "'%b\\n'",
        `'f${this.literalValue().replace(/[%\\'\n]/gu, '')} %s\\n'`,
      ]);
      out.w(`printf ${fmt} ${args}`);
    } else {
      out.w(`echo ${singleQuoted(rng.pick(TEXT.ascii))} ${args}`);
    }
    if (rng.chance(0.08)) out.w(rng.pick([' >/dev/null', ' 2>&1', ' 1>/dev/null']));
  }

  assignStmt(ctx, out, oneLine) {
    const { rng } = this;
    const inFunc = ctx.func !== null;
    // `+=` reads the variable, so only a variable this scope assigned may be appended to.
    const own = [...ctx.scope.vars]
      .filter(([v, k]) => k === 'str' && !this.constants.has(v) && !this.readonly.has(v))
      .map(([v]) => v);
    const kind = rng.weighted([
      [6, 'str'],
      [2, 'num'],
      [this.bash && own.length > 0 ? 1 : 0, 'append'],
      [inFunc && this.bash ? 3 : 0, 'local'],
      [this.bash ? 0.7 : 0, 'printfV'],
      [1, 'readHere'],
    ]);
    const name = this.freshVar(inFunc && rng.chance(0.15));
    switch (kind) {
      case 'str':
        out.w(`${name}=${this.word(ctx, { oneLine })}`);
        return ctx.scope.define(name, 'str');
      case 'num':
        out.w(`${name}=${this.arithmetic(ctx)}`);
        return ctx.scope.define(name, 'num');
      case 'append':
        return out.w(`${rng.pick(own)}+=${this.word(ctx, { oneLine })}`);
      case 'local': {
        const form = rng.weighted([
          [3, () => `local ${name}=${this.word(ctx, { oneLine })}`],
          [1, () => `local ${name}; ${name}=${this.word(ctx, { oneLine: true })}`],
          [1, () => `declare ${name}=${this.word(ctx, { oneLine })}`],
          [0.5, () => `typeset ${name}=${this.word(ctx, { oneLine })}`],
          // Not in a loop: a second `local -r` of the same name in one call fails.
          [
            (ctx.mult ?? 1) === 1 ? 0.5 : 0,
            () => {
              this.readonly.add(name);
              return `local -r ${name}=${this.word(ctx, { oneLine })}`;
            },
          ],
        ]);
        out.w(form());
        return ctx.scope.define(name, 'str');
      }
      case 'printfV':
        out.w(`printf -v ${name} '%s' ${this.word(ctx, { oneLine })}`);
        return ctx.scope.define(name, 'str');
      default: {
        // `read` from a here-string (Bash) or a pipe-free here-document.
        const second = this.freshVar();
        const value = this.literalValue().replace(/\n/gu, ' ');
        if (this.bash && (oneLine || rng.chance(0.5))) {
          out.w(`IFS= read -r ${name} ${second} <<< ${this.quote(value)}`);
        } else if (!oneLine) {
          out.w(`read -r ${name} ${second} <<'RD'`);
          out.heredoc(`${value}\nRD\n`);
        } else {
          out.w(`${name}=${this.quote(value)}; ${second}=x`);
        }
        ctx.scope.define(name, 'str');
        return ctx.scope.define(second, 'str');
      }
    }
  }

  /** A condition for `if`/`elif`: a test, a `[[ ]]` or `(( ))`, a call, or a combination. */
  condition(ctx) {
    const { rng } = this;
    const strs = ctx.scope.visible('str');
    const nums = ctx.scope.visible('num');
    const one = () => {
      const s = strs.length > 0 ? rng.pick(strs) : null;
      return rng.weighted([
        [
          s ? 3 : 0,
          () =>
            `[ "$${s}" ${rng.pick(['=', '!='])} ${this.quote(this.literalValue({ multiline: false }), { allowBare: false })} ]`,
        ],
        [s ? 2 : 0, () => `[ ${rng.pick(['-n', '-z'])} "$${s}" ]`],
        [s ? 1 : 0, () => `test "$${s}" = "$${s}"`],
        [
          nums.length > 0 ? 2 : 0,
          () =>
            `[ "$${rng.pick(nums)}" ${rng.pick(['-gt', '-lt', '-eq', '-ne'])} ${rng.range(0, 50)} ]`,
        ],
        [1, () => `[ -d ${singleQuoted(rng.pick(SANDBOX_DIRS))} ]`],
        [1, () => '[ -t 0 ]'],
        [1, () => rng.pick(['true', 'false', '! false', ':'])],
        [this.bash && s ? 2 : 0, () => `[[ $${s} == ${this.pattern()} ]]`],
        [this.bash && s ? 1 : 0, () => `[[ -n $${s} && $${s} != ${this.bareValue()} ]]`],
        [
          this.bash && s ? 0.5 : 0,
          () => `[[ $${s} =~ ^${rng.pick(['h', '😀', 'é', '[a-z]+', '日'])} ]]`,
        ],
        [
          this.bash && nums.length > 0 ? 1 : 0,
          () => `(( ${rng.pick(nums)} > ${rng.range(0, 20)} ))`,
        ],
        [
          this.funcsFor(ctx).length > 0 ? 1 : 0,
          () => this.callText(ctx, rng.pick(this.funcsFor(ctx)), { oneLine: true }),
        ],
      ])();
    };
    let cond = one();
    if (rng.chance(0.2)) cond += ` ${rng.pick(['&&', '||'])} ${one()}`;
    return cond;
  }

  /** A nested context for a compound command's body. */
  child(ctx, extra = {}) {
    return {
      ...ctx,
      scope: new Scope(ctx.scope),
      depth: ctx.depth + 1,
      indent: ctx.indent + this.indentUnit,
      straight: false,
      ...extra,
    };
  }

  /** Writes a compound command's body: on following lines, or inline after `sep`. */
  body(ctx, out, oneLine, count) {
    if (oneLine || this.rng.chance(0.2)) {
      out.w(' ');
      this.block(ctx, out, count, 'inline', { oneLine: true });
      out.w('; ');
      return;
    }
    out.nl();
    this.block(ctx, out, count, 'lines');
    out.w(ctx.indent.slice(this.indentUnit.length));
  }

  ifStmt(ctx, out, oneLine) {
    const { rng } = this;
    out.w(`if ${this.condition(ctx)}; then`);
    this.body(this.child(ctx), out, oneLine, rng.range(1, 3));
    for (
      let i = rng.weighted([
        [5, 0],
        [2, 1],
        [1, 2],
      ]);
      i > 0;
      i--
    ) {
      out.w(`elif ${this.condition(ctx)}; then`);
      this.body(this.child(ctx), out, oneLine, rng.range(1, 2));
    }
    if (rng.chance(0.5)) {
      out.w('else');
      this.body(this.child(ctx), out, oneLine, rng.range(1, 2));
    }
    out.w('fi');
  }

  caseStmt(ctx, out, oneLine) {
    const { rng } = this;
    const strs = ctx.scope.visible('str');
    const subject =
      strs.length > 0 && rng.chance(0.7)
        ? `"$${rng.pick(strs)}"`
        : this.word(ctx, { oneLine: true });
    out.w(`case ${subject} in`);
    const arms = rng.range(1, 3);
    for (let i = 0; i <= arms; i++) {
      const last = i === arms;
      let pat = last ? '*' : this.pattern();
      if (!last && rng.chance(0.3)) pat += `|${this.pattern()}`;
      if (rng.chance(0.2)) pat = `(${pat}`;
      const arm = this.child(ctx);
      const terminator = this.bash && !last ? rng.pick([';;', ';;', ';;', ';&', ';;&']) : ';;';
      if (oneLine || rng.chance(0.3)) {
        out.w(` ${pat}) `);
        this.block(arm, out, rng.range(1, 2), 'inline', { oneLine: true });
        out.w(` ${terminator}`);
      } else {
        out.nl();
        out.w(`${arm.indent}${pat})`);
        out.nl();
        this.block(this.child(arm), out, rng.range(1, 2), 'lines');
        out.w(`${arm.indent}${terminator}`);
      }
    }
    if (oneLine) out.w(' esac');
    else {
      out.nl();
      out.w(`${ctx.indent}esac`);
    }
  }

  forStmt(ctx, out, oneLine) {
    const { rng } = this;
    const v = this.freshVar();
    const loop = this.child(ctx, { inLoop: 'for', mult: (ctx.mult ?? 1) * MAX_ITERATIONS });
    if (this.bash && rng.chance(0.2)) {
      out.w(`for ((${v} = 0; ${v} < ${rng.range(1, 3)}; ${v}++)); do`);
      loop.scope.define(v, 'num');
    } else {
      const words = [];
      for (let i = rng.range(1, MAX_ITERATIONS); i > 0; i--) words.push(this.fieldWord(ctx));
      out.w(`for ${v} in ${words.join(' ')}; do`);
      loop.scope.define(v, 'str');
    }
    this.loopBody(loop, out, oneLine);
    out.w('done');
  }

  /** A loop body; in a `for` or read loop it may end with `continue`/`break` under a condition. */
  loopBody(loop, out, oneLine) {
    const { rng } = this;
    const count = rng.range(1, 3);
    if (oneLine || rng.chance(0.2)) {
      out.w(' ');
      this.block(loop, out, count, 'inline', { oneLine: true });
      if (rng.chance(0.15))
        out.w(`; if ${this.condition(loop)}; then ${rng.pick(['break', 'continue'])}; fi`);
      out.w('; ');
      return;
    }
    out.nl();
    this.block(loop, out, count, 'lines');
    if (rng.chance(0.15)) {
      out.w(
        `${loop.indent}if ${this.condition(loop)}; then ${rng.pick(['break', 'continue'])}; fi`,
      );
      out.nl();
    }
    out.w(loop.indent.slice(this.indentUnit.length));
  }

  whileCounterStmt(ctx, out, oneLine) {
    const { rng } = this;
    const c = this.freshVar();
    const limit = rng.range(1, 3);
    out.w(`${c}=0${oneLine ? '; ' : ''}`);
    if (!oneLine) {
      out.nl();
      out.w(ctx.indent);
    }
    ctx.scope.define(c, 'num');
    const cond = rng.chance(0.5)
      ? `while [ "$${c}" -lt ${limit} ]`
      : `until [ "$${c}" -ge ${limit} ]`;
    out.w(`${cond}; do`);
    // The counter is incremented last, and nothing else in the body assigns it,
    // so the loop runs exactly `limit` times. No `continue`: it would skip the increment.
    const loop = this.child(ctx, { inLoop: 'while', mult: (ctx.mult ?? 1) * MAX_ITERATIONS });
    if (oneLine || rng.chance(0.3)) {
      out.w(' ');
      this.block(loop, out, rng.range(1, 2), 'inline', { oneLine: true });
      out.w(`; ${c}=$((${c} + 1)); done`);
      return;
    }
    out.nl();
    this.block(loop, out, rng.range(1, 2), 'lines');
    out.w(`${loop.indent}${c}=$((${c} + 1))`);
    out.nl();
    out.w(`${ctx.indent}done`);
  }

  whileReadStmt(ctx, out, oneLine, opts) {
    const { rng } = this;
    const v = this.freshVar();
    const lines = [];
    for (let i = rng.range(1, 3); i > 0; i--) lines.push(this.literalValue().replace(/\n/gu, ' '));
    const source = rng.weighted([
      [3, 'pipe'],
      [!opts.noHeredoc && !oneLine ? 3 : 0, 'heredoc'],
      [this.bash ? 2 : 0, 'procsubst'],
      [this.bash ? 1 : 0, 'herestring'],
    ]);
    const feed = `printf '%s\\n' ${lines.map((l) => this.quote(l)).join(' ')}`;
    if (source === 'pipe') out.w(`${feed} | `);
    out.w(`while ${rng.chance(0.6) ? 'IFS= ' : ''}read -r ${v}; do`);
    const loop = this.child(ctx, {
      inLoop: 'read',
      mult: (ctx.mult ?? 1) * MAX_ITERATIONS,
      stdinRedirected: true,
    });
    loop.scope.define(v, 'str');
    this.loopBody(loop, out, oneLine);
    out.w('done');
    if (source === 'heredoc') {
      const delim = rng.pick(['EOF', 'LINES', 'END_日本']);
      // Quoted, or unquoted with `\`, `$` and backquotes escaped: either way the
      // lines arrive as written, never expanding a name that is not assigned.
      const quoted = rng.chance(0.5);
      out.w(quoted ? ` <<'${delim}'` : ` <<${delim}`);
      const body = quoted ? lines : lines.map((l) => l.replace(/[\\$`]/gu, '\\$&'));
      out.heredoc(`${body.join('\n')}\n${delim}\n`);
    } else if (source === 'procsubst') {
      out.w(` < <(${feed})`);
    } else if (source === 'herestring') {
      out.w(` <<< ${this.quote(lines.join(' '))}`);
    }
  }

  /**
   * A here-document: unquoted (expanding variables and substitutions),
   * quoted (verbatim), or tab-stripped; sometimes several on one line, or
   * piped onward. Delimiters include multibyte ones, and bodies include lines
   * that only look like the delimiter.
   */
  heredocStmt(ctx, out) {
    const { rng } = this;
    const count = rng.weighted([
      [6, 1],
      [1, 2],
    ]);
    const cmds = [];
    for (let i = 0; i < count; i++) {
      // A delimiter that starts with a non-ASCII letter is rare here: sh-ast
      // cannot close one (see README.md), so it only makes the program unparseable.
      const delim = rng.weighted([
        [3, 'EOF'],
        [1, 'END'],
        [1, '_x'],
        [1, 'DONE😀'],
        [1, 'E_O_F'],
        [1, 'eof'],
        [1, 'END_日本'],
        [0.05, 'ЕОФ'],
      ]);
      const quoted = rng.weighted([
        [3, ''],
        [2, "'"],
        [1, '"'],
        [0.5, '\\'],
      ]);
      const dash = rng.chance(0.25);
      const op = dash ? '<<-' : '<<';
      const delimText = quoted === '\\' ? `\\${delim}` : `${quoted}${delim}${quoted}`;
      const bodyLines = [];
      for (let n = rng.range(0, 4); n > 0; n--) {
        bodyLines.push(
          (dash && rng.chance(0.5) ? '\t' : '') + this.heredocLine(ctx, quoted === ''),
        );
      }
      // Lines that resemble the delimiter but do not end the document.
      if (rng.chance(0.2)) {
        bodyLines.push(
          rng.pick([
            `${delim} `,
            `x${delim}`,
            `${delim}x`,
            ` ${delim}`,
            ...(dash ? [] : [`\t${delim}`]),
          ]),
        );
      }
      const terminator = dash && rng.chance(0.5) ? `\t${delim}` : delim;
      out.heredoc(bodyLines.map((l) => `${l}\n`).join('') + `${terminator}\n`);
      cmds.push(`cat ${op}${rng.chance(0.2) ? ' ' : ''}${delimText}`);
    }
    const tail = rng.weighted([
      [5, ''],
      [1, ` | while IFS= read -r ${this.freshVar()}; do :; done`],
      [1, ' | cat'],
      [1, ' >/dev/null'],
    ]);
    out.w(cmds.join('; ') + tail);
  }

  /** One line of a here-document body; with `expanding`, it may hold expansions and escapes. */
  heredocLine(ctx, expanding) {
    const { rng } = this;
    let line = '';
    for (let i = rng.range(1, 3); i > 0; i--) {
      const lit = this.literalValue().replace(/\n/gu, ' ');
      if (!expanding) {
        line += rng.chance(0.3) ? `${lit} $notexpanded \`x\` \\ end` : lit;
        continue;
      }
      line = joinParts(
        line,
        rng.weighted([
          [4, () => lit.replace(/[\\$`]/gu, '\\$&')],
          [
            ctx.scope.visible('str').length > 0 ? 3 : 0,
            () => this.strExpansion(rng.pick(ctx.scope.visible('str'))),
          ],
          [
            ctx.depth < this.maxDepth ? 1 : 0,
            () => this.commandSubstitution(ctx, { oneLine: true }),
          ],
          [1, () => this.arithmetic(ctx)],
          [0.5, () => '\\$literal \\` \\\\'],
        ])(),
      );
      line += rng.pick(['', ' ', '\t', ' — ']);
    }
    return line.trimEnd();
  }

  groupStmt(ctx, out, oneLine) {
    const { rng } = this;
    const sub = rng.chance(0.4);
    const inner = this.child(ctx);
    out.w(sub ? '(' : '{');
    if (oneLine || rng.chance(0.4)) {
      out.w(' ');
      this.block(inner, out, rng.range(1, 3), 'inline', { oneLine: true });
      out.w(sub ? ' )' : '; }');
    } else {
      out.nl();
      this.block(inner, out, rng.range(1, 3), 'lines');
      out.w(`${ctx.indent}${sub ? ')' : '}'}`);
    }
    if (rng.chance(0.2)) out.w(rng.pick([' >/dev/null', ' 2>&1', ' | cat']));
  }

  /**
   * A directory change and its matching return, with statements between, so
   * the working directory is the same before and after. An unchecked `cd` is
   * the common case (`no-unchecked-cd` reports it); `cd` in a subshell needs
   * no return.
   */
  cdStmt(ctx, out, oneLine) {
    const { rng } = this;
    const dir = rng.pick(SANDBOX_DIRS);
    const up = dir.includes('/') ? '../..' : '..';
    const quoted =
      /^[a-z/]+$/u.test(dir) && rng.chance(0.5) ? dir : this.quote(dir, { allowBare: false });
    const enter = rng.weighted([
      [4, `cd ${quoted}`],
      [1, `cd -- ${quoted}`],
      [2, `cd ${quoted} || exit`],
      [1, `cd ${quoted} || exit 1`],
      [this.bash ? 1 : 0, `pushd ${quoted} >/dev/null`],
      [this.bash ? 0.5 : 0, `builtin cd ${quoted}`],
      [1, `command cd ${quoted}`],
    ]);
    const leave = enter.startsWith('pushd') ? 'popd >/dev/null' : `cd ${up}`;
    const inner = this.child(ctx, { indent: ctx.indent, inCd: true });
    // In a function, only the subshell form: the function may be called from inside a top-level `cd`.
    if (ctx.func !== null || rng.chance(0.25)) {
      out.w(`( ${enter}; `);
      this.block(inner, out, 1, 'inline', { oneLine: true });
      return out.w(' )');
    }
    out.w(enter);
    if (oneLine) {
      out.w('; ');
      this.block(inner, out, rng.range(1, 2), 'inline', { oneLine: true });
      return out.w(`; ${leave}`);
    }
    out.nl();
    this.block(inner, out, rng.range(1, 2), 'lines');
    out.w(`${ctx.indent}${leave}`);
  }

  /** An unguarded `read` of standard input (which the harness supplies), checked so it never fails. */
  readStdinStmt(ctx, out) {
    const v = this.freshVar();
    out.w(`${v}=init; ${this.rng.chance(0.5) ? 'IFS= ' : ''}read -r ${v} || :`);
    ctx.scope.define(v, 'str');
  }

  /**
   * An unguarded `read` (or Bash `select`) of standard input as a plain
   * statement, the shape `require-tty-guard`'s suggestion wraps. Standard input
   * is never exhausted (see `STDIN_TEXT`), so the read succeeds.
   */
  readStdinPlainStmt(ctx, out, oneLine) {
    const { rng } = this;
    const v = this.freshVar();
    if (ctx.func) ctx.func.readsStdin = true;
    const form = rng.weighted([
      [3, 'read'],
      [1, 'two'],
      [this.bash ? 1 : 0, 'prompt'],
      [this.bash ? 1 : 0, 'select'],
      [oneLine ? 0 : 1, 'otherFd'],
    ]);
    if (form === 'read') out.w(`read -r ${v}`);
    else if (form === 'two') out.w(`IFS= read -r ${v} ${this.freshVar()}`);
    else if (form === 'prompt') out.w(`read -r -p ${singleQuoted(`${this.bareValue()}: `)} ${v}`);
    else if (form === 'select') {
      // The menu and prompt go to stderr, which the program keeps clean.
      const items = [this.quote(this.literalValue()), this.quote(this.literalValue())];
      out.w(
        `select ${v} in ${items.join(' ')}; do printf '%s\n' "\${${v}-}"; break; done 2>/dev/null`,
      );
    } else {
      // A here-document on another descriptor does not feed the `read`.
      out.w(`read -r ${v} 3<<'FD3'`);
      out.heredoc(`${this.literalValue().replace(/\n/gu, ' ')}\nFD3\n`);
    }
    ctx.scope.define(v, 'str');
  }

  /** `read` with its input supplied by a redirection, so it is guarded by construction. */
  readInputStmt(ctx, out, opts) {
    const { rng } = this;
    const v = this.freshVar();
    const value = this.literalValue().replace(/\n/gu, ' ');
    if (this.bash && (opts.noHeredoc || rng.chance(0.5))) {
      out.w(`read -r ${v} <<< ${this.quote(value)}`);
    } else if (!opts.noHeredoc && !opts.oneLine) {
      out.w(`read -r ${v} <<-'IN'`);
      out.heredoc(`\t${value}\n\tIN\n`);
    } else {
      out.w(`${v}=${this.quote(value)}`);
    }
    ctx.scope.define(v, 'str');
  }

  /** Array assignments (Bash): indexed and associative literals, appends, element writes. */
  arrayStmt(ctx, out, oneLine) {
    const { rng } = this;
    // Element writes and appends read the array, so only arrays this scope assigned (never constants).
    const own = [...ctx.scope.vars]
      .filter(([a, k]) => k === 'arr' && !this.constants.has(a))
      .map(([a]) => a);
    const kind = rng.weighted([
      [3, 'literal'],
      [own.length > 0 ? 2 : 0, 'append'],
      [own.length > 0 ? 1 : 0, 'element'],
      [1, 'assoc'],
      [ctx.func ? 1 : 0, 'localArray'],
    ]);
    const elements = () => {
      const items = [];
      for (let i = rng.range(1, 4); i > 0; i--)
        items.push(this.word(ctx, { oneLine, inArray: true }));
      return items.join(' ');
    };
    if (kind === 'append') return out.w(`${rng.pick(own)}+=(${elements()})`);
    if (kind === 'element')
      return out.w(`${rng.pick(own)}[${rng.range(0, 1)}]=${this.word(ctx, { oneLine })}`);
    const name = this.freshVar();
    if (kind === 'assoc') {
      const value = () => this.word(ctx, { oneLine: true, inArray: true });
      out.w(`declare -A ${name}=([k1]=${value()} [k2]=${value()})`);
      return ctx.scope.define(name, 'assoc');
    }
    // `(x)` with at least one element, which never expands to nothing, so the array is never empty.
    const first = this.quote(this.literalValue({ multiline: false }), { allowBackslash: false });
    out.w(`${kind === 'localArray' ? 'local -a ' : ''}${name}=(${first} ${elements()})`);
    ctx.scope.define(name, 'arr');
  }

  /** `mapfile`/`readarray` (Bash 4) from a process substitution, a here-string or a here-document. */
  mapfileStmt(ctx, out, opts) {
    const { rng } = this;
    const name = this.freshVar();
    const cmd = rng.pick(['mapfile', 'readarray', 'mapfile', 'command mapfile']);
    const flags = rng.pick(['-t ', '-t ', '', '-t -n 2 ']);
    const lines = [this.literalValue(), this.literalValue()].map((l) => l.replace(/\n/gu, ' '));
    const source = rng.weighted([
      [2, 'procsubst'],
      [1, 'herestring'],
      [opts.noHeredoc || opts.oneLine ? 0 : 1, 'heredoc'],
    ]);
    if (source === 'procsubst')
      out.w(
        `${cmd} ${flags}${name} < <(printf '%s\\n' ${lines.map((l) => this.quote(l)).join(' ')})`,
      );
    else if (source === 'herestring')
      out.w(`${cmd} ${flags}${name} <<< ${this.quote(lines.join(' '))}`);
    else {
      out.w(`${cmd} ${flags}${name} <<'MF'`);
      out.heredoc(`${lines.join('\n')}\nMF\n`);
    }
    ctx.scope.define(name, 'arr');
  }

  /** An `&&`/`||` list whose status is always zero, so `errexit` never acts on it. */
  listStmt(ctx, out, oneLine) {
    const { rng } = this;
    const print = () => `printf '%s\\n' ${this.word(ctx, { oneLine: true })}`;
    out.w(
      rng.pick([
        `${this.condition(ctx)} && ${print()} || :`,
        `true && ${print()}`,
        `false || ${print()}`,
        `{ ${this.condition(ctx)} || ${print()}; } || true`,
      ]),
    );
    if (!oneLine && rng.chance(0.1)) out.w(' # list');
  }

  /** A pipeline whose every stage succeeds. */
  pipelineStmt(ctx, out, oneLine) {
    const { rng } = this;
    const funcs = this.funcsFor(ctx);
    const left =
      funcs.length > 0 && rng.chance(0.4)
        ? this.callText(ctx, rng.pick(funcs), { oneLine: true })
        : `printf '%s\\n' ${this.word(ctx, { oneLine: true })}`;
    const v = this.freshVar();
    out.w(
      rng.pick([
        `${left} | cat`,
        // The reader drains its input, so the writer never takes SIGPIPE (which `pipefail` would see).
        `${left} | { IFS= read -r ${v} || :; printf '%s\\n' "\${${v}-}"; cat >/dev/null; }`,
        `${left} |& cat`.replace('|&', this.bash ? '|&' : '|'),
        `! ${left} | cat || :`,
      ]),
    );
    if (!oneLine && rng.chance(0.05)) out.w(' # pipe');
  }

  /** `eval` or a dynamic command word, which makes `no-unused-declarations` stand down. */
  evalStmt(ctx, out) {
    const { rng } = this;
    this.usesEval = true;
    const v = this.freshVar();
    out.w(
      rng.pick([
        `eval ${singleQuoted(`printf '%s\\n' ${singleQuoted(this.literalValue().replace(/\n/gu, ' '))}`)}`,
        `${v}=printf; "$${v}" '%s\\n' ${this.word(ctx, { oneLine: true })}`,
        `eval "${v}=1"; printf '%s\\n' "$${v}"`,
      ]),
    );
  }

  /** `export`, `declare -g` or `typeset -g` of a fresh name: an intentional global (Bash). */
  globalDeclStmt(ctx, out, oneLine) {
    const { rng } = this;
    const name = this.freshVar();
    const decl = rng.weighted([
      [2, 'export'],
      [this.bash ? 2 : 0, 'declare -g'],
      [this.bash ? 0.5 : 0, 'typeset -g'],
    ]);
    out.w(`${decl} ${name}=${this.word(ctx, { oneLine })}`);
    ctx.scope.define(name, 'str');
  }

  /**
   * A function definition. Its body sees only its own variables, its
   * arguments, the program's constants and earlier functions. `nested`
   * defines it inside another function's body, where only that body may call
   * it.
   */
  functionDef(ctx, out, { nested = false } = {}) {
    const { rng } = this;
    const n = this.fresh();
    const name = this.bash
      ? rng.weighted([
          [6, `fn_${n}`],
          [1, `do-thing${n}`],
          [1, `ns::f${n}`],
          [1, `ünï${n}`],
          [1, `_f${n}`],
        ])
      : rng.pick([`fn_${n}`, `_f${n}`, `run${n}`]);
    const arity = rng.weighted([
      [4, 0],
      [3, 1],
      [2, 2],
      [1, 3],
    ]);
    const callable = nested ? [...ctx.func.callable] : [...this.funcs];
    const func = { name, arity, callable, cost: 1, readsStdin: false };
    const scope = new Scope(null, { functionBoundary: true, constants: this.constants });
    const inner = {
      scope,
      depth: 1,
      func,
      inLoop: null,
      indent: this.indentUnit,
      straight: true,
      inCd: false,
    };
    const indentBase = nested ? ctx.indent : '';
    inner.indent = indentBase + this.indentUnit;
    inner.depth = nested ? ctx.depth + 1 : 1;

    const header = this.bash
      ? rng.weighted([
          [6, `${name}() `],
          [2, `function ${name} `],
          [1, `function ${name}() `],
          [1, `${name} () `],
        ])
      : rng.pick([`${name}() `, `${name} () `]);
    const shape = rng.weighted([
      [10, 'block'],
      [1, 'subshell'],
      [0.5, 'if'],
    ]);
    const count = rng.range(1, this.small ? 3 : 4);
    // sh-ast rejects `function f ( … )`, which Bash accepts (see known-issues.mjs),
    // so that form is rare and the subshell body mostly follows `f()`.
    if (shape === 'subshell' && (!header.startsWith('function ') || rng.chance(0.1))) {
      out.w(`${header}(`);
      out.nl();
      this.block(inner, out, count, 'lines');
      out.w(`${indentBase})`);
    } else if (shape === 'if' && !header.startsWith('function')) {
      // A compound command other than `{ }` as the body: `prefer-local` reports without a fix.
      out.w(`${header}if true; then`);
      out.nl();
      this.block(inner, out, count, 'lines');
      out.w(`${indentBase}fi`);
    } else if (rng.chance(0.15)) {
      out.w(`${header}{ `);
      this.block(inner, out, Math.min(count, 2), 'inline', { oneLine: true });
      out.w('; }');
    } else {
      out.w(`${header}{`);
      if (rng.chance(0.1)) out.w(` ${this.trailingComment()}`);
      out.nl();
      this.block(inner, out, count, 'lines');
      if (rng.chance(0.2)) {
        out.w(`${inner.indent}return${rng.chance(0.5) ? ' 0' : ''}`);
        out.nl();
      }
      out.w(`${indentBase}}`);
    }
    if (rng.chance(0.05)) out.w(' >/dev/null 2>&1');
    if (nested) ctx.func.callable.push(func);
    return func;
  }

  // ---------------------------------------------------------------- program

  /** The shebang and header: comments, `# uses:` pragmas and blank lines. */
  header(out) {
    const { rng } = this;
    if (rng.chance(0.08)) {
      // Something before the shebang, so it is not a shebang at all.
      out.w(rng.pick(['', '# leading comment 😀']));
      out.nl();
    }
    if (rng.chance(0.82)) {
      const shebang = this.bash
        ? rng.pick(['#!/usr/bin/env bash', '#!/bin/bash', '#!/usr/bin/env bash', '#!/usr/bin/bash'])
        : rng.pick(['#!/bin/sh', '#!/usr/bin/env sh', '#!/bin/dash']);
      out.w(rng.chance(0.03) ? (this.bash ? '#!/bin/sh' : '#!/bin/bash') : shebang);
      out.nl();
    }
    for (let i = rng.range(0, 3); i > 0; i--) {
      const kind = rng.weighted([
        [3, 'pragma'],
        [2, 'comment'],
        [1, 'blank'],
      ]);
      if (kind === 'pragma') {
        const names = [];
        for (let k = rng.range(1, 3); k > 0; k--) {
          names.push(rng.pick(['cat', 'jq', 'curl', 'git', '日本tool', 'tool😀', 'ünzip', 'cat']));
        }
        const remark = rng.chance(0.2) ? ` # ${this.literalValue().replace(/\n/gu, ' ')}` : '';
        out.w(
          `${rng.pick(['', ' ', '\t'])}#${rng.pick([' ', ''])}uses:${rng.pick([' ', '  ', '\t'])}${names.join(rng.pick([' ', '  ', '\t']))}${remark}`,
        );
      } else if (kind === 'comment') {
        out.w(`# ${this.literalValue().replace(/\n/gu, ' ')}`);
      } else {
        out.w(rng.pick(['', ' ', '\t']));
      }
      out.nl();
    }
  }

  /** The strict-mode prologue, in one of several spellings, partial or absent. */
  prologue(out) {
    const { rng } = this;
    const full = this.bash ? 'set -euo pipefail' : 'set -eu';
    const choice = rng.weighted([
      [4, ''],
      [4, full],
      [1, 'set -e'],
      [1, 'set -u'],
      [1, this.bash ? 'set -o errexit -o nounset -o pipefail' : 'set -o errexit -o nounset'],
      [0.5, this.bash ? 'set -e; set -u; set -o pipefail' : 'set -e; set -u'],
      [0.5, `${full}; set +e`],
      [0.5, 'set -eu'],
    ]);
    if (choice === '') return;
    out.w(choice);
    if (rng.chance(0.1)) out.w(` ${this.trailingComment()}`);
    out.nl();
  }

  /** Program-wide constants, assigned before any function so functions may read them. */
  constantsSection(out) {
    const { rng } = this;
    const top = { scope: this.top, depth: 0, func: null, inLoop: null, indent: '' };
    for (let i = rng.range(0, 3); i > 0; i--) {
      const name = `${rng.pick(CONST_BASES)}_${this.fresh()}`;
      if (this.bash && rng.chance(0.25)) {
        out.w(
          `${name}=(${this.quote(this.literalValue(), { allowBackslash: false })} ${this.word(top, { oneLine: true, inArray: true })})`,
        );
        this.constants.set(name, 'arr');
      } else {
        out.w(`${rng.chance(0.2) ? 'readonly ' : ''}${name}=${this.word(top, { oneLine: true })}`);
        this.constants.set(name, 'str');
      }
      this.top.define(name, this.constants.get(name));
      out.nl();
    }
  }

  /** Builds the whole program. */
  program() {
    const { rng } = this;
    const out = new Out();
    this.header(out);
    this.prologue(out);
    this.constantsSection(out);
    const top = { scope: this.top, depth: 0, func: null, inLoop: null, indent: '' };
    if (rng.chance(0.1)) {
      out.w(`trap ${singleQuoted(`printf '%s\\n' ${singleQuoted('bye 👋')}`)} EXIT`);
      out.nl();
    }
    const functionCounts = this.small
      ? [
          [2, 0],
          [4, 1],
          [2, 2],
        ]
      : [
          [1, 1],
          [3, 2],
          [2, 3],
          [0.5, 5],
        ];
    for (let i = rng.weighted(functionCounts); i > 0; i--) {
      if (rng.chance(0.2)) out.nl();
      if (rng.chance(0.1)) this.commentLine(top, out);
      this.funcs.push(this.functionDef(top, out));
      out.nl();
    }
    const mainCount = this.small ? rng.range(1, 4) : rng.range(3, 8);
    for (let i = 0; i < mainCount; i++) {
      // Calls of every function at least once, interleaved with other statements.
      if (i < this.funcs.length && rng.chance(0.7)) {
        out.w(this.callText(top, this.funcs[i]));
        out.nl();
      }
      this.block(top, out, 1, 'lines');
      if (rng.chance(0.1)) {
        this.funcs.push(this.functionDef(top, out));
        out.nl();
      }
    }
    let expectedStatus = 0;
    if (rng.chance(0.25)) {
      expectedStatus = rng.pick([0, 0, 1, 3]);
      out.w(`exit ${expectedStatus}`);
      out.nl();
    }
    let text = out.text;
    const ending = rng.weighted([
      [8, 'newline'],
      [1, 'none'],
      [1, 'blank'],
    ]);
    if (ending === 'none') text = text.replace(/\n$/u, '');
    else if (ending === 'blank') text += rng.pick(['\n', ' \n', '\n\n']);
    const lineEnding = rng.weighted([
      [7, 'lf'],
      [2.5, 'crlf'],
      [0.5, 'mixed'],
    ]);
    if (lineEnding === 'crlf') text = text.replace(/\n/gu, '\r\n');
    else if (lineEnding === 'mixed')
      text = text.replace(/\n/gu, () => (rng.chance(0.5) ? '\r\n' : '\n'));
    const minBashVersion = this.bash
      ? rng.weighted([
          [5, undefined],
          [3, '3.2'],
          [1, '4.2'],
        ])
      : undefined;
    return {
      dialect: this.dialect,
      minBashVersion,
      lineEnding,
      text,
      expectedStatus,
      usesEval: this.usesEval,
    };
  }
}

/**
 * The program for `seed`: `{ seed, dialect, minBashVersion, lineEnding, text,
 * expectedStatus }`. `dialect` is `bash` or `posix`; `minBashVersion` is the
 * minimum Bash version the program must support (which activates the
 * `compat/*` rules), or undefined. `text` may use CRLF line endings; with
 * every `\r\n` written `\n` it is the program a shell runs.
 */
export function generateProgram(seed) {
  return { seed, ...new Generator(new Rng(seed)).program() };
}

/** `text` as a shell runs it: the generator emits `\r` only as part of a `\r\n` line break. */
export function runnableText(text) {
  return text.replace(/\r\n/gu, '\n');
}
