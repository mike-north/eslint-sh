/**
 * Produce the installed Changesets version planner's snapshot plan as JSON. Release-series
 * policy needs the real dependency/fixed/linked/prerelease calculation, independently of
 * `status`'s Git-history and changed-package eligibility checks. No versioning or publication
 * is performed, and missing inputs or planner failures must propagate to the caller.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Resolve the same library instances as the installed CLI, rather than parallel versions. */
const fromCli = createRequire(
  createRequire(import.meta.url).resolve('@changesets/cli/package.json'),
);
const load = (name) => import(pathToFileURL(fromCli.resolve(name)).href);
const root = process.cwd();

// The checked snapshot must carry its own config, independently of workspace discovery.
readFileSync(join(root, '.changeset/config.json'), 'utf8');
const { getPackages } = await load('@manypkg/get-packages');
const { readConfig } = await load('@changesets/config');
const { readChangesets } = await load('@changesets/read');
const { readPreState } = await load('@changesets/pre');
const { assembleReleasePlan } = await load('@changesets/assemble-release-plan');
const packages = await getPackages(root);
const { config, errors, warnings } = await readConfig(root, packages);
if (errors != null) throw new Error(`Invalid Changesets config: ${errors.join('\n')}`);
for (const warning of warnings ?? []) console.error(warning);
const changesets = await readChangesets(root);
const preState = await readPreState(root);
const plan = assembleReleasePlan(changesets, packages, config, preState);
process.stdout.write(JSON.stringify(plan));
