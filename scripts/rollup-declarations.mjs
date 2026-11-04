/**
 * Writes a package's api-extractor declaration rollups as part of its `build`.
 *
 * A package's `types` and `exports` `types` conditions point at these rollups, and workspace
 * dependents compile against them. They therefore belong to `build`: a dependent's build runs
 * after its dependencies' builds (`^build`), so anything written by a later task would be
 * missing or left over from an earlier checkout when the dependent compiles.
 *
 * Each `api-extractor.json` keeps `dtsRollup` disabled so `check:api-report` (and `prepack`)
 * only compare the API report and never write into `dist`. This script loads the same config,
 * turns the rollup on, and turns the report and doc model off, so drift detection stays the
 * job of `check:api-report` and the two tasks never write the same files.
 *
 * Usage: `node rollup-declarations.mjs <api-extractor.json>...`, with paths relative to the
 * current directory (the package being built).
 *
 * @see https://api-extractor.com/pages/setup/invoking/#invoking-from-a-build-script
 */
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Extractor, ExtractorConfig, ExtractorLogLevel } from '@microsoft/api-extractor';

/**
 * Finds the package.json api-extractor would associate with a config file: the nearest one at
 * or above the config's folder. The CLI does the same lookup, which is how the `syntax/`
 * subpath configs get their own package identity.
 */
function nearestPackageJson(fromDir) {
  for (let dir = fromDir; ; dir = dirname(dir)) {
    const candidate = join(dir, 'package.json');
    if (existsSync(candidate)) return candidate;
    if (dirname(dir) === dir) throw new Error(`No package.json at or above ${fromDir}`);
  }
}

const configPaths = process.argv.slice(2);
if (configPaths.length === 0) {
  throw new Error('rollup-declarations: pass at least one api-extractor.json path');
}

for (const configPath of configPaths) {
  const configObjectFullPath = resolve(configPath);
  const configObject = ExtractorConfig.loadFile(configObjectFullPath);
  configObject.apiReport = { ...configObject.apiReport, enabled: false };
  configObject.docModel = { ...configObject.docModel, enabled: false };
  configObject.dtsRollup = { ...configObject.dtsRollup, enabled: true };
  configObject.tsdocMetadata = { ...configObject.tsdocMetadata, enabled: false };

  const extractorConfig = ExtractorConfig.prepare({
    configObject,
    configObjectFullPath,
    packageJsonFullPath: nearestPackageJson(dirname(configObjectFullPath)),
  });

  const result = Extractor.invoke(extractorConfig, {
    localBuild: true,
    // Warnings about the public API are reported, and gated, by `check:api-report`; repeating
    // them here would only add noise to every build. Errors still print and fail the build.
    messageCallback(message) {
      if (message.logLevel === ExtractorLogLevel.Warning) {
        message.logLevel = ExtractorLogLevel.None;
      }
    },
  });

  if (!result.succeeded) {
    console.error(`rollup-declarations: ${configPath} failed with ${result.errorCount} error(s)`);
    process.exitCode = 1;
  }
}
