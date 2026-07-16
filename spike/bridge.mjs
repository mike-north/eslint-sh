// eslint-sh spike: synchronous mvdan/sh bridge with typedjson normalization.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import './shim/wasm_exec.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const wasmBytes = fs.readFileSync(path.join(here, 'shim/eslint-sh.wasm'));
const wasmModule = new WebAssembly.Module(wasmBytes);

let goInstance = null;
function ensureInstance() {
  if (!goInstance) {
    const go = new Go();
    goInstance = new WebAssembly.Instance(wasmModule, go.importObject);
    void go.run(goInstance);
  }
}

// --- Static child-type schema for struct-typed (non-interface) children.
// typedjson only emits "Type" for interface-typed fields; these are known statically.
// (In the real project this table is generated from mvdan/sh's Go structs.)
const STATIC_CHILD_TYPES = {
  File:      { Stmts: 'Stmt', Last: 'Comment' },
  Stmt:      { Comments: 'Comment', Redirs: 'Redirect' },
  CallExpr:  { Assigns: 'Assign', Args: 'Word' },
  BinaryCmd: { X: 'Stmt', Y: 'Stmt' },
  Block:     { Stmts: 'Stmt', Last: 'Comment' },
  Subshell:  { Stmts: 'Stmt', Last: 'Comment' },
  IfClause:  { Cond: 'Stmt', CondLast: 'Comment', Then: 'Stmt', ThenLast: 'Comment', Else: 'IfClause' },
  WhileClause: { Cond: 'Stmt', CondLast: 'Comment', Do: 'Stmt', DoLast: 'Comment' },
  ForClause: { Do: 'Stmt', DoLast: 'Comment' },
  CaseClause: { Word: 'Word', Items: 'CaseItem', Last: 'Comment' },
  CaseItem:  { Patterns: 'Word', Stmts: 'Stmt', Last: 'Comment', Comments: 'Comment' },
  FuncDecl:  { Name: 'Lit', Body: 'Stmt' },
  Word:      {},           // Parts are interface-typed (WordPart) -> carry Type
  Assign:    { Name: 'Lit', Value: 'Word', Index: null, Array: 'ArrayExpr' },
  Redirect:  { N: 'Lit', Word: 'Word', Hdoc: 'Word' },
  DblQuoted: {},           // Parts interface-typed
  SglQuoted: {},
  ParamExp:  { Param: 'Lit', Index: null, Repl: null, Exp: null, Slice: null },
  CmdSubst:  { Stmts: 'Stmt', Last: 'Comment' },
  ArithmExp: {},           // X interface-typed (ArithmExpr)
  ArithmCmd: {},
  ProcSubst: { Stmts: 'Stmt', Last: 'Comment' },
  ArrayExpr: { Elems: 'ArrayElem', Last: 'Comment' },
  ArrayElem: { Index: null, Value: 'Word', Comments: 'Comment' },
  DeclClause: { Variant: 'Lit', Args: 'Assign' },
  LetClause: {},
  TestClause: {},
  TimeClause: { Stmt: 'Stmt' },
  CoprocClause: { Name: 'Word', Stmt: 'Stmt' },
  ExtGlob:   { Pattern: 'Lit' },
  BraceExp:  { Elems: 'Word' },
  Comment:   {}, Lit: {},
};

// Fields that are positions/scalars, never nodes.
const POS_KEYS = new Set(['Pos','End','Position','Semicolon','OpPos','ValuePos','ValueEnd','Hash',
  'Left','Right','Do','DonePos','Rparen','Lparen','Select','InPos','Dollar','Esac','Case','Fi',
  'ThenPos','FiPos','WhilePos','DoPos','Until','Unsigned','TorF']);

function isPos(v) {
  return v && typeof v === 'object' && !Array.isArray(v)
    && typeof v.Offset === 'number' && typeof v.Line === 'number' && typeof v.Col === 'number'
    && Object.keys(v).length === 3;
}
function isNode(v) {
  return v && typeof v === 'object' && !Array.isArray(v) && isPos(v.Pos) && isPos(v.End);
}

// Build byte-offset -> UTF-16 index map for the source text.
export function makeByteToUtf16(text) {
  const map = new Map();
  let byte = 0;
  map.set(0, 0);
  for (let i = 0; i < text.length; ) {
    const cp = text.codePointAt(i);
    const units = cp > 0xffff ? 2 : 1;
    const bytes = cp <= 0x7f ? 1 : cp <= 0x7ff ? 2 : cp <= 0xffff ? 3 : 4;
    byte += bytes; i += units;
    map.set(byte, i);
  }
  return (b) => {
    const v = map.get(b);
    if (v === undefined) throw new Error(`byte offset ${b} is not a code point boundary`);
    return v;
  };
}

// Normalize typedjson tree into ESLint-friendly nodes:
//  { type, range: [u16start, u16end], loc: {start:{line,column},end:{...}}, ...fields }
export function normalize(root, text) {
  const toU16 = makeByteToUtf16(text);
  const lineStarts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') lineStarts.push(i + 1);
  const toLoc = (pos) => {
    const idx = toU16(pos.Offset);
    // pos.Line is 1-based and reliable; derive UTF-16 column from line start.
    const column = idx - lineStarts[pos.Line - 1] + 1; // 1-based, matches Language.columnStart=1
    return { line: pos.Line, column, index: idx };
  };

  function walk(node, staticType) {
    const type = node.Type ?? staticType;
    if (!type) throw new Error('node without resolvable type: ' + JSON.stringify(node).slice(0, 120));
    const start = toLoc(node.Pos), end = toLoc(node.End);
    const out = {
      type,
      range: [start.index, end.index],
      loc: { start: { line: start.line, column: start.column }, end: { line: end.line, column: end.column } },
    };
    const schema = STATIC_CHILD_TYPES[type] ?? {};
    for (const [key, value] of Object.entries(node)) {
      if (key === 'Type' || POS_KEYS.has(key)) continue;
      if (Array.isArray(value)) {
        out[key.toLowerCase()] = value.map(v => isNode(v) ? walk(v, schema[key]) : v);
      } else if (isNode(value)) {
        out[key.toLowerCase()] = walk(value, schema[key]);
      } else if (!isPos(value)) {
        out[key.toLowerCase()] = value;
      }
    }
    return out;
  }
  return walk(root, 'File');
}

export function parseSync(text, { variant = 'bash', filename = 'input.sh' } = {}) {
  ensureInstance();
  const raw = globalThis.__eslint_sh_parse(text, variant, filename);
  const { file, parseError } = JSON.parse(raw);
  if (parseError) { const e = new Error(parseError.message); e.isParseError = true; throw e; }
  return normalize(file, text);
}
