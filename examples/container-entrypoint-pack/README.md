# example-container-entrypoint-pack

A private, unpublished rule pack for **container entrypoint scripts**, written from the
documentation of `@eslint-sh/eslint-plugin` alone to pressure-test its extension points. The
friction it ran into is recorded in
[`work-records/2026-11-04-container-entrypoint-pack-friction-log.md`](../../work-records/2026-11-04-container-entrypoint-pack-friction-log.md).

The boundary it tests: nothing about containers, `exec`, or an `entrypoint.commands` file exists in
eslint-sh. The pack imports only the plugin's documented entry points (`.`, `./syntax/analyze`) and
`eslint` for config types.

| Piece                             | What it does                                                                                                                                                                                                                                                                                              | Extension point used                                         |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `entrypoint/require-exec-handoff` | The script's last top-level command must hand off with `exec <command>`: directly (also `command exec`), through an `if`/`elif`/`else` or a `case` with a `*)` arm whose branches all hand off, or by calling a function of the file that does. Offers a suggestion (not an autofix) that inserts `exec`. | `defineShellRule`, `sourceCode.ast`, suggestions             |
| `entrypoint/no-root-commands`     | Flags commands that need root: a configurable list, subcommand-restricted commands (`apt-get install`), and privilege wrappers.                                                                                                                                                                           | `defineShellRule` with options, `getCommandSites()`          |
| `sidecarCommands(path)`           | A `DeclarationConvention` whose declarations come from a sidecar file (`entrypoint.commands`) read when the config loads.                                                                                                                                                                                 | `DeclarationConvention`, `settings.sh.declarationConvention` |
| `entrypointConfig(options)`       | One flat-config entry per image: the pack's rules plus `sh/no-undeclared-commands` and `sh/no-unused-declarations` on the sidecar.                                                                                                                                                                        | Flat config, `language: 'sh/sh'`                             |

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

The sidecar is read once, when the config loads, and applies to every script the entry's `files`
match. Bind one entry per image directory. Declaration reports are anchored on the script's first
line and carry no autofix, because a fix can only edit the script being linted, not the sidecar.

## Tests

`test/public-api-only.test.ts` fails on any import outside the documented entry points.
`test/tarball.test.ts` runs `npm pack` on the plugin and on this pack, installs both tarballs into a
temporary project, compiles the pack's sources against the packed declarations, checks that each
imported plugin name appears in the packed documentation, and lints the fixtures in `test/fixtures`
with that project's own ESLint CLI. Expected values are written by hand from the fixtures.
