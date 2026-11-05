/**
 * Disposable release projects exercise the installed Changesets CLI against local Git and npm
 * services. They never use the developer's credentials or accept registry writes. Each project
 * owns its history, home directory, and network listeners, which are removed by the test context.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

/** Resolves the same CLI and supporting libraries used by the workflow's installed dependency. */
const require = createRequire(import.meta.url);
const cli = require.resolve('@changesets/cli/bin.js');
const fromCli = createRequire(require.resolve('@changesets/cli/package.json'));
const execute = promisify(execFile);

/** Returns failed child results as data so negative controls can assert their actual diagnostics. */
async function command(file, args, cwd, env) {
  try {
    return { status: 0, ...(await execute(file, args, { cwd, env, timeout: 30_000 })) };
  } catch (error) {
    if (typeof error.code !== 'number') throw error;
    return { status: error.code, stdout: error.stdout, stderr: error.stderr };
  }
}

/** Makes a local repository with pending public releases and a private, versioned workspace package. */
export async function releaseFixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'eslint-sh-release-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, 'source');
  const home = join(root, 'home');
  await mkdir(home);
  await mkdir(join(source, '.changeset'), { recursive: true });
  /** An isolated home and allowlisted environment prevent real Git/npm credentials from being read. */
  const env = {
    PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH}`,
    HOME: home,
    XDG_CONFIG_HOME: home,
    CI: 'true',
    GIT_CONFIG_GLOBAL: join(home, 'gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
  };
  await writeFile(env.GIT_CONFIG_GLOBAL, '');
  /** Git fixture setup must succeed before a release failure can be interpreted. */
  async function git(args, cwd = source) {
    const result = await command('git', args, cwd, env);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  }
  /** Creates commits under the required identity, without machine signing settings or hooks. */
  async function commit(message) {
    await git(['add', '.']);
    await git([
      '-c',
      'user.name=Mike North',
      '-c',
      'user.email=michael.l.north@gmail.com',
      'commit',
      '--author',
      'Mike North <michael.l.north@gmail.com>',
      '-m',
      message,
    ]);
  }
  await writeFile(
    join(source, 'package.json'),
    JSON.stringify({
      name: 'release-fixture',
      private: true,
      packageManager: 'pnpm@11.12.0',
    }),
  );
  await writeFile(join(source, 'pnpm-workspace.yaml'), 'packages:\n  - packages/*\n');
  await writeFile(
    join(source, '.changeset/config.json'),
    JSON.stringify({
      changelog: ['./changelog.cjs', null],
      commit: false,
      format: false,
      access: 'public',
      baseBranch: 'main',
      privatePackages: { version: true, tag: false },
    }),
  );
  // A local changelog generator retains Changesets' real commit lookup without GitHub metadata calls.
  await writeFile(
    join(source, '.changeset/changelog.cjs'),
    `
exports.getReleaseLine = (change) => '- ' + change.summary + ' (' + change.commit + ')';
exports.getDependencyReleaseLine = () => '';
`,
  );
  for (const [directory, name, isPrivate] of [
    ['plugin', '@eslint-sh/eslint-plugin', false],
    ['facade', 'eslint-sh', false],
    ['private', '@eslint-sh/ast-services', true],
  ]) {
    await mkdir(join(source, 'packages', directory), { recursive: true });
    await writeFile(
      join(source, 'packages', directory, 'package.json'),
      JSON.stringify({
        name,
        version: '1.0.0',
        private: isPrivate,
        publishConfig: { access: 'public' },
      }),
    );
    await writeFile(
      join(source, 'packages', directory, 'index.js'),
      'export const fixture = true;\n',
    );
  }
  await git(['init', '--initial-branch=main']);
  await commit('Create release fixture');
  await writeFile(
    join(source, '.changeset/pending.md'),
    `---
'@eslint-sh/eslint-plugin': patch
'eslint-sh': patch
'@eslint-sh/ast-services': patch
---

Preserve release history.
`,
  );
  await commit('Add a pending release');
  const changesetCommit = await git(['rev-parse', 'HEAD']);
  await writeFile(join(source, 'later.txt'), 'The changeset predates the checkout boundary.\n');
  await commit('Move beyond the changeset commit');
  const requests = [];
  /** Registry state may advance while a workflow waits; later plan reads must observe the new version. */
  let publishedVersion = '1.0.0';
  /** A private Git endpoint always challenges; a public one uses Git's actual smart HTTP backend. */
  const server = createServer(async (request, response) => {
    requests.push(`${request.method} ${request.url}`);
    try {
      const url = new URL(request.url, 'http://localhost');
      if (url.pathname.startsWith('/private.git')) {
        response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="fixture"' });
        response.end();
      } else if (url.pathname.startsWith('/public.git')) {
        const child = execFile(
          'git',
          ['http-backend'],
          {
            encoding: 'buffer',
            env: {
              ...env,
              GIT_PROJECT_ROOT: root,
              GIT_HTTP_EXPORT_ALL: '1',
              REQUEST_METHOD: request.method,
              PATH_INFO: url.pathname,
              QUERY_STRING: url.search.slice(1),
              CONTENT_TYPE: request.headers['content-type'] ?? '',
            },
          },
          (error, stdout, stderr) => {
            if (error) {
              response.writeHead(500);
              response.end(stderr);
              return;
            }
            const boundary = stdout.indexOf('\r\n\r\n');
            const headers = stdout.subarray(0, boundary).toString('utf8');
            let status = 200;
            const parsed = {};
            for (const line of headers.split('\r\n')) {
              const separator = line.indexOf(':');
              const name = line.slice(0, separator);
              const value = line.slice(separator + 1).trim();
              if (name.toLowerCase() === 'status') status = Number.parseInt(value);
              else parsed[name] = value;
            }
            response.writeHead(status, parsed);
            response.end(stdout.subarray(boundary + 4));
          },
        );
        // Forward the Git request body without interpreting its binary pack format.
        request.pipe(child.stdin);
      } else {
        const name = decodeURIComponent(url.pathname).slice(1);
        if (!['@eslint-sh/eslint-plugin', 'eslint-sh'].includes(name)) {
          response.writeHead(404);
          response.end('{"error":"not_found"}');
          return;
        }
        if (request.method !== 'GET') {
          response.writeHead(405);
          response.end();
          return;
        }
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(
          JSON.stringify({
            name,
            'dist-tags': { latest: publishedVersion },
            versions: { [publishedVersion]: { name, version: publishedVersion } },
          }),
        );
      }
    } catch (error) {
      response.writeHead(500);
      response.end(String(error));
    }
  });
  await git(['clone', '--bare', source, join(root, 'public.git')]);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const registry = `http://127.0.0.1:${server.address().port}/`;
  let cloneId = 0;
  return {
    source,
    changesetCommit,
    requests,
    /** Models a prior serialized run finishing publication before the next run selects its mode. */
    published(version) {
      publishedVersion = version;
    },
    /** Executes the workflow's stale-event guard against a real local checkout and trigger SHA. */
    async checkRevision(cwd, script, trigger = undefined) {
      const output = join(cwd, 'revision-output');
      await writeFile(output, '');
      const result = await command(
        'bash',
        ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', script],
        cwd,
        {
          ...env,
          GITHUB_OUTPUT: output,
          TRIGGER_SHA: trigger ?? (await git(['rev-parse', 'HEAD'], cwd)),
        },
      );
      assert.equal(result.status, 0, result.stdout + result.stderr);
      return readFile(output, 'utf8');
    },
    /** Models checkout's depth before its temporary authentication has been removed. */
    async clone(depth, visibility = 'private') {
      const cwd = join(root, `clone-${cloneId++}`);
      await git(['clone', ...(depth ? [`--depth=${depth}`] : []), pathToFileURL(source).href, cwd]);
      await git(['remote', 'set-url', 'origin', `${registry}${visibility}.git`], cwd);
      return cwd;
    },
    /** Runs versioning on fixture files only; this command cannot publish or contact GitHub. */
    version(cwd) {
      return command(process.execPath, [cli, 'version'], cwd, env);
    },
    /** Reads pending changesets with the library used by the pinned select-mode action. */
    async changesets(cwd) {
      const { readChangesets } = await import(pathToFileURL(fromCli.resolve('@changesets/read')));
      return readChangesets(cwd);
    },
    /** Queries unpublished versions through the real CLI, against read-only local registry metadata. */
    async publishPlan(cwd) {
      const output = join(cwd, 'publish-plan.json');
      const result = await command(
        process.execPath,
        [cli, 'publish-plan', '--output', output],
        cwd,
        {
          ...env,
          pnpm_config_registry: registry,
        },
      );
      assert.equal(result.status, 0, result.stdout + result.stderr);
      return JSON.parse(await readFile(output, 'utf8')).plan.flat();
    },
    /** Package-manager dry runs exercise publishable fixtures while the registry refuses all writes. */
    dryRun(cwd, directory) {
      return command(
        'pnpm',
        ['publish', '--dry-run', '--no-git-checks', '--json'],
        join(cwd, 'packages', directory),
        { ...env, pnpm_config_registry: registry },
      );
    },
    /** Exposes versioned package data as outcomes rather than implementation instrumentation. */
    async manifest(cwd, directory) {
      return JSON.parse(await readFile(join(cwd, 'packages', directory, 'package.json'), 'utf8'));
    },
  };
}
