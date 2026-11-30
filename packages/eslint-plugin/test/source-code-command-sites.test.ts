/**
 * `ShellSourceCode#getCommandInventory` (issue #108): every command invocation in
 * a file as an `sh-analysis` `CommandSite` re-expressed in lint-view
 * terms. Every case runs through a real ESLint `Linter` with an in-test rule
 * that reads `context.sourceCode`, so the sites are checked against the very
 * `CallExpr` nodes ESLint hands to rule visitors.
 *
 * Expected contexts and word texts are derived by hand from
 * `CommandContext`'s documented frames (outermost first) and the shell
 * quoting rules, never captured from output:
 *
 * - A function body adds `{ kind: 'function', names }`, in declaration order; `$(…)` adds
 *   `{ kind: 'cmdSubst' }`; `<(…)` adds `{ kind: 'procSubst' }`; each `|`
 *   stage adds `{ kind: 'pipeline', stage }` counted from 0; a `case` arm
 *   adds `{ kind: 'case' }`; a `for` body adds `{ kind: 'loop', role: 'body' }`.
 * - An assignment-only `CallExpr` (`FOO=1`) runs no program and has no site.
 * - Single and double quotes are removed and adjacent parts concatenate
 *   (Bash §3.1.2).
 *
 * @see https://github.com/mike-north/eslint-sh/issues/108
 * @see https://www.gnu.org/software/bash/manual/html_node/Quoting.html
 */
import type { Rule } from 'eslint';
import { DEFAULT_TRANSPARENT_WRAPPERS } from 'sh-analysis';
import type * as Analyze from 'sh-analysis';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type {
  Argv0Resolution,
  CommandContext,
  ResolveArgv0Options,
  ShellCommandSite,
  ShellNode,
  ShellNodeOf,
  ShellSourceCode,
  WordResolution,
} from '../src/index.js';
import { verifyShell } from './helpers.js';

/** What one lint of a file shows a rule: every `CallExpr` it visited, and the file's sites. */
interface ILintObservation {
  /** `CallExpr` nodes in the order ESLint's traversal passed them to the visitor. */
  readonly visited: ShellNode[];
  /** `getCommandInventory().commands` read once the whole file has been visited. */
  readonly sites: readonly ShellCommandSite[];
  /** The file's `ShellSourceCode`, for comparing against the per-node helpers. */
  readonly sourceCode: ShellSourceCode;
}

/** Lints `code` with a rule that records every `CallExpr` visit and then reads the file's command sites. */
function lintObservingSites(code: string): ILintObservation {
  const visited: ShellNode[] = [];
  let sites: readonly ShellCommandSite[] | undefined;
  let observedSourceCode: ShellSourceCode | undefined;
  const probe: Rule.RuleModule = {
    meta: { type: 'problem', schema: [] },
    create(context) {
      const sourceCode = context.sourceCode as unknown as ShellSourceCode;
      observedSourceCode = sourceCode;
      return {
        CallExpr(node: Rule.Node) {
          visited.push(node as unknown as ShellNode);
        },
        'File:exit'() {
          sites = sourceCode.getCommandInventory().commands;
        },
      };
    },
  };
  const messages = verifyShell(code, {
    plugins: { probe: { rules: { probe } } },
    rules: { 'probe/probe': 'error' },
  });
  expect(messages).toEqual([]);
  if (sites === undefined || observedSourceCode === undefined) {
    throw new Error('the probe rule never ran');
  }
  return { visited, sites, sourceCode: observedSourceCode };
}

/** The static text of each resolution, or `null` for a dynamic word. */
function texts(resolutions: readonly WordResolution[]): (string | null)[] {
  return resolutions.map((resolution) => (resolution.static ? resolution.text : null));
}

/** The source text a view node's `range` covers. */
function sliceOf(code: string, node: ShellNode): string {
  return code.slice(node.range[0], node.range[1]);
}

describe('criterion 1: one view-aware entry per command site', () => {
  const code = 'sudo -u x rm -rf "$dir"\necho "a"\'b\' $v\n';

  it('returns one entry per command, in source order, with analysis argv0 and argv', () => {
    const { sites } = lintObservingSites(code);
    expect(sites).toHaveLength(2);
    expect(sites[0]?.argv0).toEqual({ static: true, text: 'sudo' });
    expect(texts(sites[0]?.argv ?? [])).toEqual(['sudo', '-u', 'x', 'rm', '-rf', null]);
    expect(sites[0]?.argv[5]).toEqual({ static: false, reason: 'expansion' });
    expect(sites[1]?.argv0).toEqual({ static: true, text: 'echo' });
    expect(texts(sites[1]?.argv ?? [])).toEqual(['echo', 'ab', null]);
  });

  it("gives each entry the CallExpr view node ESLint's visitor receives (===)", () => {
    const { visited, sites } = lintObservingSites(code);
    expect(sites[0]?.node).toBe(visited[0]);
    expect(sites[1]?.node).toBe(visited[1]);
    expect(sites[0]?.node.type).toBe('CallExpr');
    expect(sliceOf(code, sites[1]?.node)).toBe('echo "a"\'b\' $v');
  });

  it('resolveInvokedCommand follows wrappers like the per-node helper does', () => {
    const { sites, sourceCode } = lintObservingSites(code);
    const sudo = sites[0];
    const res = sudo.resolveInvokedCommand();
    expect(res.effective).toEqual({ static: true, text: 'rm' });
    expect(res.chain.map((word) => (word.static ? word.text : null))).toEqual(['sudo', 'rm']);
    expect(res).toEqual(sourceCode.resolveInvokedCommand(sudo.node));
  });

  it('forwards resolveInvokedCommand options to resolveArgv0', () => {
    const { sites, sourceCode } = lintObservingSites(code);
    const sudo = sites[0];
    // Without `sudo` in the wrapper table, `sudo` is itself the effective command.
    const options: ResolveArgv0Options = {
      transparentWrappers: DEFAULT_TRANSPARENT_WRAPPERS.filter(
        (spec) => !spec.names.includes('sudo'),
      ),
    };
    expect(sudo.resolveInvokedCommand(options).effective).toEqual({ static: true, text: 'sudo' });
    expect(sudo.resolveInvokedCommand(options)).toEqual(
      sourceCode.resolveInvokedCommand(sudo.node, options),
    );
  });

  it.each(['bash -c "echo x"', 'sh -c "echo x"', 'sudo bash -c "echo x"'])(
    'keeps the interpreter in the chain while exposing embedded code: %s',
    (code) => {
      const { sites, sourceCode } = lintObservingSites(code);
      const site = sites[0];
      const resolution = site.resolveInvokedCommand();
      expect(resolution.effective).toEqual({ static: false, reason: 'embedded-command' });
      expect(resolution.chain.at(-2)).toEqual({
        static: true,
        text: code.startsWith('sh ') ? 'sh' : 'bash',
      });
      expect(site.node.args[resolution.chainIndices.at(-1) ?? 0]?.range).toEqual([
        code.indexOf('-c'),
        code.indexOf('-c') + 2,
      ]);
      expect(sourceCode.resolveInvokedCommand(site.node)).toEqual(resolution);
    },
  );

  it('returns an empty array for a file with no commands', () => {
    expect(lintObservingSites('# only a comment\n').sites).toEqual([]);
  });
});

describe('shared sites are immutable, so one rule cannot change what another reads', () => {
  // `sudo` and `date` share one `function` frame object; `sudo` has a wrapper to follow.
  const code = 'f() { sudo rm "$(date)"; }\n';

  /** What the second rule read, after the first rule tried to corrupt the shared data. */
  interface IObserved {
    readonly attempts: Record<string, boolean>;
    readonly sites: readonly ShellCommandSite[];
    readonly invoked: (string | null)[];
    readonly names: (string | null)[];
  }

  /**
   * Lints `code` with two rules: `corrupt` tries every write a rule could make
   * through `getCommandInventory().commands` and `resolveInvokedCommand()`, recording
   * whether each one took effect, before `observe` reads the same file's data.
   * `Reflect.set`/`Reflect.deleteProperty` report a refused write as `false`
   * rather than throwing, so every attempt runs.
   */
  function lintWithCorruptingRule(): IObserved {
    const attempts: Record<string, boolean> = {};
    let observed: Omit<IObserved, 'attempts'> | undefined;
    const corrupt: Rule.RuleModule = {
      meta: { type: 'problem', schema: [] },
      create(context) {
        const sourceCode = context.sourceCode as unknown as ShellSourceCode;
        return {
          File() {
            expect(sourceCode.getCommandInventory().commands).toHaveLength(2);
            const [sudo, date] = sourceCode.getCommandInventory().commands;
            const sites: unknown[] = sourceCode.getCommandInventory().commands as unknown[];
            attempts['sites array: push'] = Reflect.set(sites, sites.length, sudo);
            attempts['site.argv0: replace'] = Reflect.set(sudo, 'argv0', {});
            attempts['argv0.text: rewrite'] = Reflect.set(sudo.argv0, 'text', 'evil');
            attempts['argv: replace an entry'] = Reflect.set(sudo.argv, 1, sudo.argv[0]);
            attempts['argv: truncate'] = Reflect.set(sudo.argv, 'length', 0);
            attempts['argv[1].text: rewrite'] = Reflect.set(sudo.argv[1] ?? {}, 'text', 'evil');
            attempts['context: truncate'] = Reflect.set(date.context, 'length', 0);
            const frame = date.context[0];
            if (frame.kind !== 'function') throw new Error('expected a function frame');
            attempts['function frame: replace names'] = Reflect.set(frame, 'names', ['g']);
            attempts['function names: rename'] = Reflect.set(frame.names, 0, 'g');
            attempts['frame: delete kind'] = Reflect.deleteProperty(date.context[0] ?? {}, 'kind');
            const chain = sudo.resolveInvokedCommand().chain;
            attempts['chain word: rewrite'] = Reflect.set(chain[0] ?? {}, 'text', 'evil');
          },
        };
      },
    };
    const observe: Rule.RuleModule = {
      meta: { type: 'problem', schema: [] },
      create(context) {
        const sourceCode = context.sourceCode as unknown as ShellSourceCode;
        const invoked: (string | null)[] = [];
        const names: (string | null)[] = [];
        return {
          CallExpr(node: Rule.Node) {
            const call = node as unknown as ShellNode;
            const res = sourceCode.resolveInvokedCommand(call);
            invoked.push(res?.effective.static ? res.effective.text : null);
            names.push(sourceCode.getCommandName(call));
          },
          'File:exit'() {
            observed = { sites: sourceCode.getCommandInventory().commands, invoked, names };
          },
        };
      },
    };
    const messages = verifyShell(code, {
      plugins: { probe: { rules: { corrupt, observe } } },
      rules: { 'probe/corrupt': 'error', 'probe/observe': 'error' },
    });
    expect(messages).toEqual([]);
    if (observed === undefined) throw new Error('the observing rule never ran');
    return { attempts, ...observed };
  }

  it('refuses every write the first rule attempts', () => {
    const { attempts } = lintWithCorruptingRule();
    expect(attempts).toEqual({
      'sites array: push': false,
      'site.argv0: replace': false,
      'argv0.text: rewrite': false,
      'argv: replace an entry': false,
      'argv: truncate': false,
      'argv[1].text: rewrite': false,
      'context: truncate': false,
      'function frame: replace names': false,
      'function names: rename': false,
      'frame: delete kind': false,
      'chain word: rewrite': false,
    });
  });

  it('shows the second rule the original sites and helper answers', () => {
    const { sites, invoked, names } = lintWithCorruptingRule();
    expect(sites).toHaveLength(2);
    expect(sites[0]?.argv0).toEqual({ static: true, text: 'sudo' });
    expect(texts(sites[0]?.argv ?? [])).toEqual(['sudo', 'rm', null]);
    expect(sites[1]?.context).toEqual([{ kind: 'function', names: ['f'] }, { kind: 'cmdSubst' }]);
    expect(sites[0]?.context).toEqual([{ kind: 'function', names: ['f'] }]);
    // Visitor order: the `sudo` CallExpr, then the nested `date`.
    expect(names).toEqual(['sudo', 'date']);
    expect(invoked).toEqual(['rm', 'date']);
  });

  it('throws on a write from strict-mode rule code', () => {
    const { sites } = lintObservingSites(code);
    const sudo = sites[0];
    expect(() => {
      (sudo.argv as WordResolution[]).push(sudo.argv0);
    }).toThrow(TypeError);
    expect(() => {
      (sudo.context as CommandContext[]).pop();
    }).toThrow(TypeError);
  });

  it('deep-freezes every entry, its context frames, and its word resolutions', () => {
    const { sites } = lintObservingSites(code);
    expect(Object.isFrozen(sites)).toBe(true);
    for (const site of sites) {
      expect(Object.isFrozen(site)).toBe(true);
      expect(Object.isFrozen(site.context)).toBe(true);
      expect(site.context.every((frame) => Object.isFrozen(frame))).toBe(true);
      expect(Object.isFrozen(site.argv)).toBe(true);
      expect(site.argv.every((word) => Object.isFrozen(word))).toBe(true);
      expect(Object.isFrozen(site.argv0)).toBe(true);
      expect(Object.isFrozen(site.argvFacts)).toBe(true);
      for (const [index, facts] of site.argvFacts.entries()) {
        expect(facts.resolution).toBe(site.argv[index]);
        for (const part of [facts, facts.fields, facts.features, facts.basename]) {
          expect(Object.isFrozen(part)).toBe(true);
        }
      }
    }
  });
});

describe('criterion 2: enumeration is shared and computed once', () => {
  it('returns the identical array on every call', () => {
    const { sourceCode } = lintObservingSites('ls\n');
    expect(sourceCode.getCommandInventory().commands).toBe(
      sourceCode.getCommandInventory().commands,
    );
  });
});

describe('criterion 3: nodes map back to visitor nodes, with hand-derived context', () => {
  const code = [
    'f() { echo "$(date)"; }',
    'ls | grep x',
    'diff <(sort a) b',
    'case $1 in a) printf hi ;; esac',
    'for i in 1 2; do touch "$i"; done',
    '',
  ].join('\n');

  const expected: { readonly text: string; readonly context: CommandContext[] }[] = [
    { text: 'echo', context: [{ kind: 'function', names: ['f'] }] },
    { text: 'date', context: [{ kind: 'function', names: ['f'] }, { kind: 'cmdSubst' }] },
    { text: 'ls', context: [{ kind: 'pipeline', stage: 0 }] },
    { text: 'grep', context: [{ kind: 'pipeline', stage: 1 }] },
    { text: 'diff', context: [] },
    { text: 'sort', context: [{ kind: 'procSubst' }] },
    { text: 'printf', context: [{ kind: 'case' }] },
    { text: 'touch', context: [{ kind: 'loop', role: 'body' }] },
  ];

  it('reports every command, nested ones included, in source order with its context frames', () => {
    const { sites } = lintObservingSites(code);
    expect(
      sites.map((site) => ({
        text: site.argv0.static ? site.argv0.text : null,
        context: site.context,
      })),
    ).toEqual(expected);
  });

  it('maps every entry to a node the CallExpr visitor received, each exactly once', () => {
    const { visited, sites } = lintObservingSites(code);
    // Every CallExpr in this file runs a command, so the two sets coincide.
    expect(visited).toHaveLength(expected.length);
    for (const site of sites) {
      expect(visited.filter((node) => node === site.node)).toHaveLength(1);
    }
    expect(new Set(sites.map((site) => site.node)).size).toBe(sites.length);
  });

  it("slices each entry's node range to exactly its command text", () => {
    const { sites } = lintObservingSites(code);
    expect(sites.map((site) => sliceOf(code, site.node))).toEqual([
      'echo "$(date)"',
      'date',
      'ls',
      'grep x',
      'diff <(sort a) b',
      'sort a',
      'printf hi',
      'touch "$i"',
    ]);
  });
});

describe('criterion 4: assignment-only commands have no entry', () => {
  it('omits FOO=1, which the CallExpr visitor still receives', () => {
    const { visited, sites } = lintObservingSites('FOO=1\necho hi\n');
    expect(visited).toHaveLength(2);
    expect(sites).toHaveLength(1);
    expect(sites[0]?.node).toBe(visited[1]);
  });

  it('keeps a command substitution inside an assignment value', () => {
    const { visited, sites } = lintObservingSites('FOO=$(date)\n');
    // The assignment and `date` are both CallExprs; only `date` runs a program.
    expect(visited).toHaveLength(2);
    expect(sites).toHaveLength(1);
    expect(sites[0]?.argv0).toEqual({ static: true, text: 'date' });
    expect(sites[0]?.context).toEqual([{ kind: 'cmdSubst' }]);
  });
});

describe('native parser depth refusals precede command helpers', () => {
  const deeplyNested = `if a; then b; ${'elif c; then d; '.repeat(600)}fi\n`;

  it.each([{}, { 'sh/no-dynamic-invocation': 'error' }])(
    'returns one fatal diagnostic with or without command analysis: %j',
    (rules) => {
      const messages = verifyShell(deeplyNested, { rules });
      expect(messages).toHaveLength(1);
      expect(messages[0]).toMatchObject({ fatal: true, ruleId: null });
      expect(messages[0]?.message).toContain('128');
      expect(messages[0]?.message).not.toContain('parser runtime failure');
    },
  );
});

describe('criterion 6: multibyte text keeps exact ranges and argv texts', () => {
  const COMBINING_ACUTE = '́';
  const lines = [`echo '🎉' "語" e${COMBINING_ACUTE}`, `printf "👩‍👩‍👧" 你好 && wc "$(cat 文件)"`];
  const code = `${lines.join('\n')}\n`;

  it("slices each entry's node range to exactly its command text", () => {
    const { sites } = lintObservingSites(code);
    expect(sites.map((site) => sliceOf(code, site.node))).toEqual([
      lines[0],
      'printf "👩‍👩‍👧" 你好',
      'wc "$(cat 文件)"',
      'cat 文件',
    ]);
  });

  it('round-trips argv texts with quotes removed', () => {
    const { sites } = lintObservingSites(code);
    expect(sites.map((site) => texts(site.argv))).toEqual([
      ['echo', '🎉', '語', `e${COMBINING_ACUTE}`],
      ['printf', '👩‍👩‍👧', '你好'],
      ['wc', null],
      ['cat', '文件'],
    ]);
  });

  it('reports a site at the line and UTF-16 column its node starts on', () => {
    const { sites } = lintObservingSites(code);
    // `wc` follows `printf "👩‍👩‍👧" 你好 && ` on line 2: the ZWJ family emoji is
    // 8 UTF-16 units, so `wc` starts at UTF-16 column 1 + 'printf "'.length (8)
    // + 8 + '" 你好 && '.length (8) = 25.
    expect(sites[2]?.node.loc.start).toEqual({ line: 2, column: 25 });
  });
});

describe('criterion 8: types are re-exported from the package root', () => {
  it('re-exports the sh-analysis types ShellCommandSite is built from', () => {
    expectTypeOf<CommandContext>().toEqualTypeOf<Analyze.CommandContext>();
    expectTypeOf<WordResolution>().toEqualTypeOf<Analyze.WordResolution>();
    expectTypeOf<Argv0Resolution>().toEqualTypeOf<Analyze.Argv0Resolution>();
    expectTypeOf<ResolveArgv0Options>().toEqualTypeOf<Analyze.ResolveArgv0Options>();
  });

  it('types each ShellCommandSite member from those re-exports', () => {
    expectTypeOf<ShellCommandSite['node']>().toEqualTypeOf<ShellNodeOf<'CallExpr'>>();
    expectTypeOf<ShellCommandSite['context']>().toEqualTypeOf<readonly CommandContext[]>();
    expectTypeOf<ShellCommandSite['argv0']>().toEqualTypeOf<WordResolution>();
    expectTypeOf<ShellCommandSite['argv']>().toEqualTypeOf<readonly WordResolution[]>();
    expectTypeOf<ShellCommandSite['resolveInvokedCommand']>().toEqualTypeOf<
      (options?: ResolveArgv0Options) => Argv0Resolution
    >();
  });
});

it('projects a dynamic basename without the CRLF terminator', () => {
  const { sites } = lintObservingSites('echo "$dir"/工具\r\n');
  expect(sites[0].argvFacts[1]).toMatchObject({
    knownSuffix: '/工具',
    basename: { known: true, text: '工具' },
  });
});
