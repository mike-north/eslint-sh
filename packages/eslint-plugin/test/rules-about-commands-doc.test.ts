import { readFileSync } from 'node:fs';
import { Linter } from 'eslint';
import type { Linter as LinterNS } from 'eslint';
import { describe, expect, it } from 'vitest';
import { defineShellRule } from '../src/index.js';
import { verifyShell } from './helpers.js';

function readDoc(path: string): string {
  return readFileSync(new URL(`../docs/${path}`, import.meta.url), 'utf8').trimEnd();
}

describe('the first command-rule example', () => {
  it('shows the shipped command rule and minimal flat config verbatim', () => {
    const guide = readDoc('rules-about-commands.md');
    const tutorial = readDoc('custom-rule-tutorial.md');
    const rule = readDoc('examples/no-sample-command-rule.mjs');
    const config = readDoc('examples/eslint.config.js');
    expect(guide).toContain(`\`\`\`mjs\n${rule}\n\`\`\``);
    expect(tutorial.split('## 2.')[0]).toContain(`\`\`\`js\n${config}\n\`\`\``);
  });

  // Bash quote removal and command search, GNU env and timeout invocation, and
  // sudo's command operand determine the effective words. Columns count UTF-16 units.
  it.each([
    ['sample-tool arg', 1, 12],
    ['"sample-tool" arg', 1, 14],
    ["'sample-tool' arg", 1, 14],
    [String.raw`\sample-tool arg`, 1, 13],
    ['/usr/bin/sample-tool arg', 1, 21],
    ['"$dir"/sample-tool arg', 1, 19],
    ['env MODE=test sample-tool arg', 15, 26],
    ['env sample-tool\r\n', 5, 16],
    ['sudo sample-tool arg', 6, 17],
    ['command sample-tool arg', 9, 20],
    ['timeout 5 sample-tool arg', 11, 22],
    ['echo "🧪漢"; timeout 5 env "/usr/bin/sample-tool" arg\r\n', 27, 49],
  ])('reports exactly the effective command word in %s', async (code, column, endColumn) => {
    const messages = await verify(code);
    expect(
      messages.map((message) => [message.ruleId, message.line, message.column, message.endColumn]),
    ).toEqual([['local/no-sample-command', 1, column, endColumn]]);
  });

  it.each([
    ['command sample-tool', 20],
    ['command /usr/bin/sample-tool', 29],
  ])('matches the static command text in Zsh for %s', async (code, endColumn) => {
    expect(await verify(code, 'zsh')).toMatchObject([
      { ruleId: 'local/no-sample-command', column: 9, endColumn },
    ]);
  });

  it.each([
    'echo sample-tool',
    'command -v sample-tool',
    '"$tool" arg',
    '$dir/sample-tool arg',
    'bash -c "sample-tool arg"',
  ])('skips %s without a known matching invocation', async (code) => {
    expect(await verify(code)).toEqual([]);
  });

  it.each(['env "A=$v"/sample-tool printf OK', 'env "$dir"/sample-tool arg'])(
    'leaves the role of a dynamic wrapper operand unresolved in %s',
    async (code) => {
      expect(await verify(code)).toEqual([]);
    },
  );

  it.each([
    {
      code: 'echo "${items[(r)$(sample-tool)]}"',
      dialect: 'zsh',
      effective: { static: true, text: 'echo' },
      uncertainties: ['opaque-zsh-subscript'],
    },
    {
      code: 'bash -c "sample-tool arg"',
      dialect: 'bash',
      effective: { static: false, reason: 'embedded-command' },
      uncertainties: [],
    },
  ])(
    'documents where uncertainty appears for $code',
    ({ code, dialect, effective, uncertainties }) => {
      expect(readDoc('rules-about-commands.md')).toContain(`\`${code}\``);

      const probe = defineShellRule({
        meta: { schema: [], messages: {} },
        create(context) {
          return {
            File() {
              const inventory = context.sourceCode.getCommandInventory();
              expect(inventory.uncertainties.map(({ reason }) => reason)).toEqual(uncertainties);
              expect(
                inventory.commands.map((site) => site.resolveInvokedCommand().effective),
              ).toEqual([effective]);
            },
          };
        },
      });
      expect(
        verifyShell(code, {
          languageOptions: { dialect },
          plugins: { docs: { rules: { probe } } },
          rules: { 'docs/probe': 'error' },
        }),
      ).toEqual([]);
    },
  );
});

async function verify(code: string, dialect?: 'zsh'): Promise<LinterNS.LintMessage[]> {
  const config = (await import('../docs/examples/eslint.config.js')) as {
    default: LinterNS.Config[];
  };
  const entries = dialect ? [...config.default, { languageOptions: { dialect } }] : config.default;
  return new Linter().verify(code, entries, {
    filename: 'script.sh',
  });
}
