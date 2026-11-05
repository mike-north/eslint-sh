/**
 * A rule pack that requires infrastructure CLIs to be run through its
 * `audit-run` wrapper. From `../wrapper-rules.md`, and run in CI.
 */
import { createWrapperRule } from '@eslint-sh/eslint-plugin';

const requireAudit = createWrapperRule({
  commands: ['kubectl', 'terraform'],
  wrapper: { names: ['audit-run'], argFlags: ['--ticket'] },
  subcommands: {
    terraform: { names: ['apply', 'destroy'], noArgFlags: ['-no-color'] },
  },
});

export default { rules: { 'require-audit': requireAudit } };
