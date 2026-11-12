/**
 * Child-process probe for the long-chain tests. Runs one operation over a
 * hand-built deep tree against the built package and prints a JSON result, so a
 * stack overflow ends this process instead of the test runner.
 *
 * Usage: node deep-chain-probe.mjs <shape> <links> <operation>
 */
import { Linter } from 'eslint';
import { ShellLanguage } from '../dist/language/shell-language.js';
import { ShellSourceCode } from '../dist/language/shell-source-code.js';
import { adaptSyntaxFile, walkShell } from '../dist/language/syntax-view.js';
import {
  buildAndChain,
  buildAndChainInDeclaration,
  buildAndChainInFunction,
  buildAndChainInSubstitution,
  buildArithmeticChain,
} from './deep-chains.mjs';

const builders = {
  and: buildAndChain,
  arithmetic: buildArithmeticChain,
  substitution: buildAndChainInSubstitution,
  declaration: buildAndChainInDeclaration,
  function: buildAndChainInFunction,
};
const [shape, linksText, operation] = process.argv.slice(2);
const built = builders[shape](Number(linksText));
const ast = adaptSyntaxFile(built.file, built.source, built.positions);
const sourceCode = new ShellSourceCode({ text: built.source, ast });
const nested = {
  and: 'BinaryCmd',
  arithmetic: 'BinaryArithm',
  substitution: 'BinaryCmd',
  declaration: 'BinaryCmd',
  function: 'BinaryCmd',
}[shape];

/** Counts nodes of the nested type in the view tree, by explicit stack. */
function countNested(root) {
  let count = 0;
  const pending = [root];
  while (pending.length > 0) {
    const node = pending.pop();
    if (node.type === nested) count++;
    for (const value of Object.values(node)) {
      for (const child of Array.isArray(value) ? value : [value]) {
        if (child !== null && typeof child === 'object' && typeof child.type === 'string') {
          pending.push(child);
        }
      }
    }
  }
  return count;
}

/** The first record of `type` under `root` by explicit stack (record fields only). */
function findFirst(root, type) {
  const pending = [root];
  while (pending.length > 0) {
    const current = pending.pop();
    if (current === null || typeof current !== 'object') continue;
    if (current.Type === type) return current;
    for (const value of Object.values(current)) pending.push(value);
  }
  return undefined;
}

/** Length of the left spine of `type` records from the first one under `record`, by loop. */
function spineDepth(record, type) {
  let depth = 0;
  for (let current = findFirst(record, type); current?.Type === type; current = current.X) {
    depth++;
    if (current.X?.Type === 'Stmt') current = { X: current.X.Cmd };
  }
  return depth;
}

let result;
if (operation === 'view') {
  result = { nested: countNested(ast) };
} else if (operation === 'traverse') {
  let enter = 0;
  let exit = 0;
  let parented = 0;
  for (const step of sourceCode.traverse()) {
    if (step.phase === 1) {
      enter++;
      if (step.args[1] !== undefined) parented++;
    } else {
      exit++;
    }
  }
  result = { enter, exit, parented };
} else if (operation === 'walk') {
  let visited = 0;
  walkShell(ast, () => {
    visited++;
  });
  result = { visited };
} else if (operation === 'clone') {
  const stmt = ast.stmts[0];
  const copy = sourceCode.getEditableSyntax(stmt);
  const original = sourceCode.getSyntax(stmt);
  result = {
    sameObject: copy === original,
    copiedDepth: spineDepth(copy, nested),
    originalDepth: spineDepth(original, nested),
  };
} else if (operation === 'lint') {
  const seen = { nested: 0, parentLinks: 0 };
  class BuiltLanguage extends ShellLanguage {
    parse() {
      return { ok: true, ast };
    }
  }
  const linter = new Linter();
  const messages = linter.verify(
    built.source,
    {
      files: ['**/*.sh'],
      language: 'probe/built',
      plugins: {
        probe: {
          languages: { built: new BuiltLanguage() },
          rules: {
            count: {
              create(context) {
                return {
                  [nested](node) {
                    seen.nested++;
                    if (context.sourceCode.getParent(node) !== undefined) seen.parentLinks++;
                  },
                };
              },
            },
          },
        },
      },
      rules: { 'probe/count': 'error' },
    },
    { filename: 'deep.sh' },
  );
  result = { ...seen, messages: messages.map((m) => m.message) };
} else if (operation === 'rules') {
  class BuiltLanguage extends ShellLanguage {
    parse() {
      return { ok: true, ast };
    }
  }
  const plugin = (await import('../dist/index.js')).default;
  const linter = new Linter();
  const only = process.argv[5];
  const ruleIds = only === undefined ? Object.keys(plugin.rules) : [only];
  const outcomes = {};
  for (const id of ruleIds) {
    try {
      const messages = linter.verify(
        built.source,
        {
          files: ['**/*.sh'],
          language: 'sh/sh',
          plugins: { sh: { ...plugin, languages: { sh: new BuiltLanguage() } } },
          rules: { [`sh/${id}`]: 'error' },
        },
        { filename: 'deep.sh' },
      );
      outcomes[id] = messages.map((m) => (m.fatal ? `fatal: ${m.message.slice(0, 80)}` : m.ruleId));
    } catch (error) {
      outcomes[id] = `threw ${error?.constructor?.name}: ${String(error?.message).slice(0, 80)}`;
    }
  }
  result = outcomes;
} else {
  throw new Error(`unknown operation ${operation}`);
}
console.log(JSON.stringify(result));
