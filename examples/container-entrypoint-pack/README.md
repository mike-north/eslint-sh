# example-container-entrypoint-pack

A private, unpublished rule pack for **container entrypoint scripts**, written from the
documentation of `@eslint-sh/eslint-plugin` alone to pressure-test its extension points. The
friction it ran into is recorded in
[`work-records/2026-11-04-container-entrypoint-pack-friction-log.md`](../../work-records/2026-11-04-container-entrypoint-pack-friction-log.md).

The boundary it tests: nothing about containers, `exec`, or an `entrypoint.commands` file exists in
eslint-sh. The pack imports only the plugin's documented entry points and the direct `sh-analysis` package and
`eslint` for config types.

| Piece                             | What it does                                                                                                                                                                                                                                                                                              | Extension point used                                             |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `entrypoint/require-exec-handoff` | The script's last top-level command must hand off with `exec <command>`: directly (also `command exec`), through an `if`/`elif`/`else` or a `case` with a `*)` arm whose branches all hand off, or by calling a function of the file that does. Offers a suggestion (not an autofix) that inserts `exec`. | `defineShellRule`, `sourceCode.ast`, suggestions                 |
| `entrypoint/no-root-commands`     | Flags commands that need root: a configurable list, subcommand-restricted commands (`apt-get install`), and privilege wrappers.                                                                                                                                                                           | `defineShellRule` with options, `getCommandInventory().commands` |
| `sidecarCommands(path)`           | A `DeclarationConvention` whose declarations come from one sidecar file (`entrypoint.commands`) read when the config loads.                                                                                                                                                                               | `DeclarationConvention`, file declarations                       |
| `scriptSidecarCommands()`         | A `DeclarationConvention` that reads each script's own sidecar (`entrypoint.sh` → `entrypoint.commands` beside it) while linting.                                                                                                                                                                         | `DeclarationConvention`, `LintedFile`                            |
| `entrypointConfig(options)`       | One flat-config entry: the pack's rules plus `sh/no-undeclared-commands` and `sh/no-unused-declarations` on each script's own sidecar, or on one `commandsFile`.                                                                                                                                          | Flat config, `language: 'sh/sh'`                                 |

## Using it

```js
// eslint.config.js
import { entrypointConfig } from 'example-container-entrypoint-pack';

export default [
  entrypointConfig({
    files: ['docker/web/entrypoint.sh'],
    commandsFile: 'docker/web/entrypoint.commands',
    rootCommands: { commands: ['chown', 'useradd'], privilegeWrappers: ['sudo', 'doas'] },
  }),
];
```

`entrypoint.commands` lists the commands the image provides, one or more per line. A word that
begins with `#` starts a comment that runs to the end of the line; a `#` inside a word does not
(`nginx#x` is one name):

```
# Commands the web image provides.
node
gosu   # drops privileges
```

A relative `commandsFile` resolves against the **working directory** ESLint runs from, not against
the config file, so `eslint entrypoint.sh` from `docker/web/` would look for
`docker/web/docker/web/entrypoint.commands`. A config that must work from any directory builds an
absolute path from its own location:

```js
import { fileURLToPath } from 'node:url';
import { entrypointConfig } from 'example-container-entrypoint-pack';

export default [
  entrypointConfig({
    files: ['docker/web/entrypoint.sh'],
    commandsFile: fileURLToPath(new URL('./docker/web/entrypoint.commands', import.meta.url)),
  }),
];
```

An unreadable file fails the config with the path as given, the absolute path tried, and the
working directory.

With `commandsFile`, the sidecar is read once, when the config loads, and applies to every script
the entry's `files` match. Without it, each script is checked against its own sidecar, the
`.commands` file with the script's name in the script's directory, so one entry covers every image:

```js
export default [entrypointConfig({ files: ['docker/*/entrypoint.sh'] })];
```

A stale declaration is reported with a message that names the sidecar and the line, such as
`'git' is declared in docker/web/entrypoint.commands:8 but this script never uses it.` The report
sits at the start of the script, because ESLint can only report inside the file it lints, and has
no autofix, because a fix can only edit the script, not the sidecar.

**`eslint --cache`.** A `commandsFile` sidecar is kept as data on the convention, which is part of
the config ESLint's cache hashes, so editing it re-lints on the next run. A per-script sidecar is
read while linting, which the cache does not see: after editing only a per-script sidecar, delete
the cache file your cached runs use (the one `--cache-location` names, or `.eslintcache` by
default). A run without `--cache` deletes only `.eslintcache`, so a cache kept elsewhere stays
stale.

## Tests

`test/public-api-only.test.ts` fails on any import outside the documented entry points.
`test/tarball.test.ts` runs `npm pack` on the plugin and on this pack, installs both tarballs into a
temporary project, compiles the pack's sources against the packed declarations, checks that each
imported plugin name appears in the packed documentation, and lints the fixtures in `test/fixtures`
with that project's own ESLint CLI. Expected values are written by hand from the fixtures.

The [generated API reference](../../docs/example-container-entrypoint-pack.md) documents this pack's programmatic exports. Its API report is checked with `pnpm check:api-report`.
