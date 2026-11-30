import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { valid } from 'semver';
import { isScalar, isSeq, LineCounter, parseDocument } from 'yaml';

const workspace = 'pnpm-workspace.yaml';
const defaultMinimumAge = 1440;

function getPins(exclusion) {
  const match = /^((?:@[\w.-]+\/)?[\w.-]+)@(.+)$/su.exec(exclusion);
  if (!match) return;
  const [, name, selector] = match;
  const versions = selector.split('||').map((version) => version.trim());
  if (versions.every((version) => valid(version))) {
    return { name, versions: versions.map((version) => version.replace(/^v/u, '')) };
  }
}

async function getPackageMetadata(name, registry, fetchRegistry) {
  const base = registry.endsWith('/') ? registry : `${registry}/`;
  const url = new URL(encodeURIComponent(name), base);
  const response = await fetchRegistry(url, { signal: AbortSignal.timeout(15_000) });
  if (response.status === 404) return { time: {} };
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const metadata = await response.json();
  const times = metadata?.time;
  if (!times || typeof times !== 'object' || Array.isArray(times)) {
    throw new Error('missing publish times in registry metadata');
  }
  return metadata;
}

export async function checkReleaseAgeExclusions(
  source,
  {
    now = Date.now(),
    fetchRegistry = globalThis.fetch,
    registry = process.env.npm_config_registry || 'https://registry.npmjs.org/',
    githubActions = process.env.GITHUB_ACTIONS === 'true',
    stdout = console.log,
    stderr = console.error,
  } = {},
) {
  let status = 0;
  function report(message, line) {
    status = 1;
    if (githubActions) {
      const position = line === undefined ? '' : `,line=${line}`;
      const escaped = message
        .replaceAll('%', '%25')
        .replaceAll('\r', '%0D')
        .replaceAll('\n', '%0A');
      stderr(`::error file=${workspace}${position}::${escaped}`);
    } else {
      stderr(`${workspace}${line === undefined ? '' : `:${line}`}: ${message}`);
    }
  }

  const lineCounter = new LineCounter();
  const document = parseDocument(source, { lineCounter });
  if (document.errors.length > 0) {
    report(document.errors[0].message, document.errors[0].linePos?.[0]?.line);
    return status;
  }
  const minimumAge = document.get('minimumReleaseAge') ?? defaultMinimumAge;
  if (!Number.isFinite(minimumAge) || minimumAge < 0) {
    report('minimumReleaseAge must be a finite, non-negative number of minutes.');
    return status;
  }
  const exclusions = document.get('minimumReleaseAgeExclude');
  if (exclusions == null) return status;
  if (!isSeq(exclusions)) {
    report('minimumReleaseAgeExclude must be a list of strings.');
    return status;
  }

  const packages = new Map();
  for (const entry of exclusions.items) {
    const { line } = lineCounter.linePos(entry.range[0]);
    if (!isScalar(entry) || typeof entry.value !== 'string') {
      report('minimumReleaseAgeExclude entries must be strings.', line);
      continue;
    }
    const pins = getPins(entry.value);
    if (!pins) {
      stdout(
        `${workspace}:${line}: ${JSON.stringify(entry.value)} is unpinned and does not expire.`,
      );
      continue;
    }

    const { name, versions } = pins;
    const expired = [];
    const remaining = [];
    try {
      if (!packages.has(name))
        packages.set(name, getPackageMetadata(name, registry, fetchRegistry));
      const { time, versions: publishedVersions } = await packages.get(name);
      for (const version of versions) {
        const published = time[version];
        const timestamp = typeof published === 'string' ? Date.parse(published) : NaN;
        if (
          !Number.isFinite(timestamp) &&
          (Object.hasOwn(time, version) || Object.hasOwn(publishedVersions ?? {}, version))
        ) {
          throw new Error(`invalid publish time for ${name}@${version}`);
        }
        if (now - timestamp >= minimumAge * 60_000) expired.push({ version, published });
        else remaining.push(version);
      }
    } catch (error) {
      report(`Could not check npm registry publish times for ${name}: ${error.message}`, line);
      continue;
    }

    if (expired.length === 0) continue;
    const releases = expired.map(
      ({ version, published }) => `${name}@${version} (published ${published})`,
    );
    const removeEntry = exclusions.flow ? 'Remove this entry from the list.' : 'Remove this line.';
    const hint =
      remaining.length === 0
        ? removeEntry
        : `Remove ${expired.map(({ version }) => version).join(', ')} from this line and keep ${name}@${remaining.join(' || ')}.`;
    report(
      `Expired release-age exclusion for ${releases.join(', ')} (minimum age ${minimumAge} minutes). ${hint}`,
      line,
    );
  }
  return status;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const source = readFileSync(new URL(`../${workspace}`, import.meta.url), 'utf8');
    process.exitCode = await checkReleaseAgeExclusions(source);
  } catch (error) {
    console.error(`Could not check release-age exclusions: ${error.message}`);
    process.exitCode = 1;
  }
}
