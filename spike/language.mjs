// eslint-sh spike: ShellLanguage + ShellSourceCode
import { parseSync } from './bridge.mjs';
import { TextSourceCodeBase, VisitNodeStep } from '@eslint/plugin-kit';

// Spike subset of visitor keys (real project: generated from mvdan/sh structs).
export const visitorKeys = {
  File: ['stmts', 'last'],
  Stmt: ['comments', 'cmd', 'redirs'],
  CallExpr: ['assigns', 'args'],
  BinaryCmd: ['x', 'y'],
  Block: ['stmts', 'last'],
  Subshell: ['stmts', 'last'],
  IfClause: ['cond', 'condlast', 'then', 'thenlast', 'else'],
  WhileClause: ['cond', 'condlast', 'do', 'dolast'],
  ForClause: ['do', 'dolast'],
  CaseClause: ['word', 'items', 'last'],
  CaseItem: ['comments', 'patterns', 'stmts', 'last'],
  FuncDecl: ['name', 'body'],
  Word: ['parts'],
  Assign: ['name', 'value', 'array'],
  Redirect: ['n', 'word', 'hdoc'],
  DblQuoted: ['parts'],
  SglQuoted: [],
  ParamExp: ['param'],
  CmdSubst: ['stmts', 'last'],
  ArrayExpr: ['elems', 'last'],
  ArrayElem: ['comments', 'value'],
  DeclClause: ['args'],
  TimeClause: ['stmt'],
  Comment: [],
  Lit: [],
};

export class ShellSourceCode extends TextSourceCodeBase {
  constructor({ text, ast }) {
    super({ text, ast });
  }
  get lines() { return this.text.split(/\r?\n/); }

  // plugin-kit's base traverse uses this.visitorKeys if present
  get visitorKeys() { return visitorKeys; }

  traverse() {
    const steps = [];
    const visit = (node, parent) => {
      steps.push(new VisitNodeStep({ target: node, phase: 1, args: [node, parent] }));
      for (const key of visitorKeys[node.type] ?? []) {
        const child = node[key];
        if (Array.isArray(child)) child.forEach(c => c && typeof c === 'object' && visit(c, node));
        else if (child && typeof child === 'object') visit(child, node);
      }
      steps.push(new VisitNodeStep({ target: node, phase: 2, args: [node, parent] }));
    };
    visit(this.ast, null);
    return steps;
  }

  getDisableDirectives() {
    // Recognize: # eslint-disable-next-line rule-a, rule-b -- reason
    const directives = [];
    const visit = (node) => {
      if (node.type === 'Comment') {
        const m = /^\s*(eslint-disable-next-line|eslint-disable-line)\s+(\S[^]*?)(?:\s+--\s+([^]*))?$/.exec(node.text ?? '');
        if (m) {
          directives.push({
            type: m[1] === 'eslint-disable-next-line' ? 'disable-next-line' : 'disable-line',
            node,
            value: m[2].trim(),
            justification: (m[3] ?? '').trim(),
          });
        }
      }
      for (const key of visitorKeys[node.type] ?? []) {
        const child = node[key];
        if (Array.isArray(child)) child.forEach(c => c && visit(c));
        else if (child) visit(child);
      }
    };
    visit(this.ast);
    return { directives, problems: [] };
  }
}

export const ShellLanguage = {
  fileType: 'text',
  lineStart: 1,
  columnStart: 1,
  nodeTypeKey: 'type',
  visitorKeys,

  validateLanguageOptions(languageOptions = {}) {
    const { dialect } = languageOptions;
    if (dialect !== undefined && !['bash', 'posix', 'mksh', 'bats', 'zsh'].includes(dialect)) {
      throw new TypeError(`Invalid dialect: ${dialect}`);
    }
  },

  parse(file, context) {
    const dialect = context?.languageOptions?.dialect ?? 'bash';
    try {
      const ast = parseSync(file.body, { variant: dialect, filename: file.path });
      return { ok: true, ast };
    } catch (err) {
      return {
        ok: false,
        errors: [{ message: err.message, line: 1, column: 1 }],
      };
    }
  },

  createSourceCode(file, parseResult) {
    return new ShellSourceCode({ text: file.body, ast: parseResult.ast });
  },

  matchesSelectorClass(className, node) {
    if (className === 'command') return node.type === 'CallExpr';
    return false;
  },
};

// Trivial fixable rule: prefer printf over echo.
export const preferPrintfRule = {
  meta: {
    type: 'suggestion',
    fixable: 'code',
    messages: { noEcho: 'Prefer printf over echo.' },
  },
  create(context) {
    return {
      CallExpr(node) {
        const first = node.args?.[0]?.parts?.[0];
        if (first?.type === 'Lit' && first.value === 'echo') {
          context.report({
            node: first,
            messageId: 'noEcho',
            fix: (fixer) => fixer.replaceTextRange(first.range, "printf '%s\\n'"),
          });
        }
      },
    };
  },
};

export const plugin = {
  meta: { name: 'eslint-sh-spike', version: '0.0.0' },
  languages: { sh: ShellLanguage },
  rules: { 'prefer-printf': preferPrintfRule },
};
