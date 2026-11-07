/**
 * The pack's wrapper-factory rule: network fetchers must be run through the pack's own retry
 * wrapper. Which commands and which wrapper are the pack's policy, so they are bound here, through
 * the plugin's public `createWrapperRule`, and nowhere in the plugin.
 */
import { createWrapperRule } from '@eslint-sh/eslint-plugin';

/** Reports `curl`/`wget` not run through `with-retry`, which takes `--attempts <n>`. @public */
export const requireRetry = createWrapperRule({
  commands: ['curl', 'wget'],
  wrapper: { names: ['with-retry'], argFlags: ['--attempts'] },
  docs: {
    url: 'https://example.invalid/shell-rule-pack/require-retry',
    description: 'Require `curl` and `wget` to be run through `with-retry`',
  },
});
