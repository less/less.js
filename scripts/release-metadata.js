#!/usr/bin/env node

'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const semver = require('semver');

const ROOT_DIR = path.resolve(__dirname, '..');
const PACKAGES_DIR = path.join(ROOT_DIR, 'packages');
const RELEASE_TITLE_PREFIX = 'chore: release v';
const LEGACY_ALPHA_RELEASE_TITLE_PREFIX = 'chore: alpha release v';
// The alpha branch publishes Less 5 prereleases: alphas, then betas.
const PRERELEASE_IDS = ['alpha', 'beta'];

function isAlphaBase(base) {
  return base === 'alpha';
}

function releaseTitle(base, version) {
  validateVersionForBase(base, version);
  return `${RELEASE_TITLE_PREFIX}${version}`;
}

function releaseBranch(base, version) {
  validateVersionForBase(base, version);
  return isAlphaBase(base) ? `chore/alpha-release-v${version}` : `chore/release-v${version}`;
}

function releaseBody() {
  return 'Merging this PR publishes the version named in the PR title.';
}

function parseReleaseTitle(base, title) {
  if (typeof title !== 'string') {
    throw new Error('Release title must be a string');
  }

  let version = null;
  if (title.startsWith(RELEASE_TITLE_PREFIX)) {
    version = title.slice(RELEASE_TITLE_PREFIX.length).trim();
  } else if (isAlphaBase(base) && title.startsWith(LEGACY_ALPHA_RELEASE_TITLE_PREFIX)) {
    version = title.slice(LEGACY_ALPHA_RELEASE_TITLE_PREFIX.length).trim();
  }

  if (!version) {
    throw new Error(
      isAlphaBase(base)
        ? `Release title must start with "${RELEASE_TITLE_PREFIX}" or "${LEGACY_ALPHA_RELEASE_TITLE_PREFIX}"`
        : `Release title must start with "${RELEASE_TITLE_PREFIX}"`,
    );
  }

  validateVersionForBase(base, version);
  return version;
}

function validateVersionForBase(base, version) {
  const normalized = semver.valid(version);
  if (!normalized || normalized !== version) {
    throw new Error(`Invalid semver version: ${version}`);
  }

  const parsed = semver.parse(version);
  const prerelease = parsed.prerelease;
  if (isAlphaBase(base)) {
    if (
      prerelease.length !== 2 ||
      !PRERELEASE_IDS.includes(prerelease[0]) ||
      typeof prerelease[1] !== 'number'
    ) {
      throw new Error(`Alpha releases must use X.Y.Z-alpha.N or X.Y.Z-beta.N, got: ${version}`);
    }
  } else if (base === 'master') {
    if (prerelease.length > 0) {
      throw new Error(`Master releases must not use a prerelease version, got: ${version}`);
    }
  } else {
    throw new Error(`Release base must be "master" or "alpha", got: ${base}`);
  }
}

function validateAgainstNpm(base, version, npmVersion) {
  validateVersionForBase(base, version);
  if (!npmVersion) return;
  if (!semver.valid(npmVersion)) {
    throw new Error(`Invalid npm version: ${npmVersion}`);
  }
  if (!semver.gt(version, npmVersion)) {
    const tag = isAlphaBase(base) ? semver.parse(npmVersion).prerelease[0] || 'latest' : 'latest';
    throw new Error(`Release version ${version} must be greater than npm ${tag} version ${npmVersion}`);
  }
}

function validateTitleSync(base, version, previousVersion, npmVersion) {
  validateAgainstNpm(base, version, npmVersion);

  if (!semver.valid(previousVersion)) {
    throw new Error(`Invalid previous package version: ${previousVersion}`);
  }
  if (semver.lt(version, previousVersion)) {
    throw new Error(`Release title version ${version} must not be lower than current branch version ${previousVersion}`);
  }
}

function nextVersion(base, currentVersion, npmVersion) {
  if (!semver.valid(currentVersion)) {
    throw new Error(`Invalid current package version: ${currentVersion}`);
  }
  const publishedVersion = npmVersion && semver.valid(npmVersion) ? npmVersion : '';

  if (isAlphaBase(base)) {
    const current = semver.parse(currentVersion);
    if (
      current.prerelease.length === 2 &&
      PRERELEASE_IDS.includes(current.prerelease[0]) &&
      typeof current.prerelease[1] === 'number' &&
      (!publishedVersion || semver.gt(currentVersion, publishedVersion))
    ) {
      return currentVersion;
    }

    const baseVersion = publishedVersion && semver.gt(publishedVersion, currentVersion)
      ? publishedVersion
      : currentVersion;
    const match = baseVersion.match(/^(\d+\.\d+\.\d+-(?:alpha|beta))\.(\d+)$/);
    if (match) {
      return `${match[1]}.${parseInt(match[2], 10) + 1}`;
    }
    const parsed = semver.parse(baseVersion);
    return `${parsed.major + 1}.0.0-alpha.1`;
  }

  if (publishedVersion && semver.gt(currentVersion, publishedVersion)) {
    return currentVersion;
  }
  return semver.inc(publishedVersion || currentVersion, 'patch');
}

/**
 * The published version a release from `base` must be greater than: `latest` on
 * master, the newer of the `alpha` and `beta` tags on the alpha branch.
 */
function newestPublished(base, distTags) {
  if (!isAlphaBase(base)) return distTags.latest || '';
  return PRERELEASE_IDS.map(id => distTags[id])
    .filter(version => semver.valid(version))
    .sort(semver.rcompare)[0] || '';
}

function packageFiles() {
  const files = [path.join(ROOT_DIR, 'package.json')];
  const packageDirs = fs.readdirSync(PACKAGES_DIR, { withFileTypes: true })
    .filter(dirent => dirent.isDirectory())
    .map(dirent => path.join(PACKAGES_DIR, dirent.name, 'package.json'));
  return [...files, ...packageDirs].filter(file => fs.existsSync(file));
}

function syncPackageVersions(base, version) {
  validateVersionForBase(base, version);
  for (const file of packageFiles()) {
    const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!pkg.version) continue;
    pkg.version = version;
    fs.writeFileSync(file, JSON.stringify(pkg, null, '\t') + '\n');
  }
}

function replaceChangelogVersion(content, version, previousVersion) {
  const heading = content.match(/^(### v)(\d+\.\d+\.\d+(?:-(?:alpha|beta)\.\d+)?)( \(\d{4}-\d{2}-\d{2}\))$/m);
  if (!heading || heading[2] !== previousVersion) {
    return { changed: false, content };
  }

  return {
    changed: true,
    content: content.slice(0, heading.index) +
      `${heading[1]}${version}${heading[3]}` +
      content.slice(heading.index + heading[0].length),
  };
}

function currentDate() {
  return new Date().toISOString().slice(0, 10);
}

function insertChangelogVersion(content, version, date = currentDate()) {
  const heading = `### v${version} (${date})`;
  const firstReleaseHeading = content.match(/^### v\d+\.\d+\.\d+(?:-(?:alpha|beta)\.\d+)? \(\d{4}-\d{2}-\d{2}\)$/m);

  if (firstReleaseHeading) {
    return content.slice(0, firstReleaseHeading.index) +
      `${heading}\n\n` +
      content.slice(firstReleaseHeading.index);
  }

  const firstLineEnd = content.indexOf('\n');
  if (firstLineEnd === -1) {
    return `${content}\n\n${heading}\n`;
  }

  return content.slice(0, firstLineEnd + 1) +
    `\n${heading}\n` +
    content.slice(firstLineEnd + 1);
}

function changelogUpdateForContent(content, version, previousVersion, date) {
  if (version === previousVersion) {
    return { status: 'unchanged', content };
  }

  const heading = content.match(/^(### v)(\d+\.\d+\.\d+(?:-(?:alpha|beta)\.\d+)?)( \(\d{4}-\d{2}-\d{2}\))$/m);
  if (!heading) {
    return { status: 'inserted', content: insertChangelogVersion(content, version, date) };
  }
  if (heading[2] === version) {
    return { status: 'unchanged', content };
  }

  const { changed, content: updated } = replaceChangelogVersion(content, version, previousVersion);
  if (!changed) {
    return { status: 'inserted', content: insertChangelogVersion(content, version, date) };
  }

  return { status: 'updated', content: updated };
}

function readChangelogUpdate(version, previousVersion) {
  const changelog = path.join(ROOT_DIR, 'CHANGELOG.md');
  if (!fs.existsSync(changelog)) return { path: changelog, status: 'missing' };

  const original = fs.readFileSync(changelog, 'utf8');
  return { path: changelog, ...changelogUpdateForContent(original, version, previousVersion) };
}

function syncChangelogVersion(version, previousVersion) {
  const update = readChangelogUpdate(version, previousVersion);
  if (update.status !== 'updated' && update.status !== 'inserted') return false;

  fs.writeFileSync(update.path, update.content);
  return true;
}

function syncFiles(base, version, previousVersion) {
  const changelogUpdate = readChangelogUpdate(version, previousVersion);

  syncPackageVersions(base, version);
  if (changelogUpdate.status === 'updated' || changelogUpdate.status === 'inserted') {
    fs.writeFileSync(changelogUpdate.path, changelogUpdate.content);
  }

  return true;
}

function usage() {
  console.error(`Usage:
  node scripts/release-metadata.js title <base> <version>
  node scripts/release-metadata.js branch <base> <version>
  node scripts/release-metadata.js body
  node scripts/release-metadata.js parse-title <base> <title>
  node scripts/release-metadata.js validate <base> <version> [npmVersion]
  node scripts/release-metadata.js validate-title-sync <base> <version> <previousVersion> [npmVersion]
  node scripts/release-metadata.js npm-version <base>
  node scripts/release-metadata.js next-version <base> <currentVersion> [npmVersion]
  node scripts/release-metadata.js sync-package-versions <base> <version>
  node scripts/release-metadata.js sync-files <base> <version> <previousVersion>`);
}

function main(argv = process.argv.slice(2)) {
  const [command, ...args] = argv;
  try {
    if (command === 'title') {
      process.stdout.write(releaseTitle(args[0], args[1]));
    } else if (command === 'branch') {
      process.stdout.write(releaseBranch(args[0], args[1]));
    } else if (command === 'body') {
      process.stdout.write(releaseBody());
    } else if (command === 'parse-title') {
      process.stdout.write(parseReleaseTitle(args[0], args.slice(1).join(' ')));
    } else if (command === 'validate') {
      validateAgainstNpm(args[0], args[1], args[2] || '');
    } else if (command === 'validate-title-sync') {
      validateTitleSync(args[0], args[1], args[2], args[3] || '');
    } else if (command === 'npm-version') {
      const distTags = JSON.parse(execFileSync('npm', ['view', 'less', 'dist-tags', '--json'], { encoding: 'utf8' }));
      process.stdout.write(newestPublished(args[0], distTags));
    } else if (command === 'next-version') {
      process.stdout.write(nextVersion(args[0], args[1], args[2] || ''));
    } else if (command === 'sync-package-versions') {
      syncPackageVersions(args[0], args[1]);
    } else if (command === 'sync-files') {
      syncFiles(args[0], args[1], args[2]);
    } else {
      usage();
      process.exit(1);
    }
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  LEGACY_ALPHA_RELEASE_TITLE_PREFIX,
  RELEASE_TITLE_PREFIX,
  changelogUpdateForContent,
  insertChangelogVersion,
  newestPublished,
  nextVersion,
  parseReleaseTitle,
  readChangelogUpdate,
  replaceChangelogVersion,
  releaseBody,
  releaseBranch,
  releaseTitle,
  syncFiles,
  syncChangelogVersion,
  syncPackageVersions,
  validateAgainstNpm,
  validateTitleSync,
  validateVersionForBase,
};
