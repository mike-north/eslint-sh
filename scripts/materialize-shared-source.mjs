/**
 * Materialize canonical shared TypeScript as package-local compiler inputs.
 * Consumers ship compiled local modules, not a dependency on an unpublished
 * workspace package. Each build writes only its own package; Nx records both
 * the canonical inputs and these generated outputs for correct cache restores.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Only these runtime packages consume project language/diagnostic vocabulary. */
const consumers = ['packages/ast-services', 'packages/eslint-plugin'].map((path) =>
  fileURLToPath(new URL(`../${path}`, import.meta.url)),
);
if (!consumers.includes(process.cwd())) {
  throw new Error('Shared source can only be materialized in a declared consumer package');
}
/** Source responsibilities remain separate; the build step only transports their exact bytes. */
for (const name of ['shell-dialect.ts', 'configuration-message.ts']) {
  const canonical = readFileSync(new URL(`../shared/${name}`, import.meta.url), 'utf8');
  writeFileSync(
    resolve('src', name),
    `// Generated from shared/${name}; edit the canonical source.\n${canonical}`,
  );
}
