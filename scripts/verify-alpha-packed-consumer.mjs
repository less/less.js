#!/usr/bin/env node
/**
 * Prove the unpublished Less v5 alpha package works as a real npm consumer.
 *
 * The alpha checkout commits exact published Jess alpha dependencies. This
 * check packs the unpublished Less package, installs it in a clean temporary
 * consumer, and lets npm resolve those committed registry dependencies. Nothing
 * in the Less checkout is rewritten, installed, published, tagged, or committed
 * by this script.
 */
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const lessRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lessPackageDir = path.join(lessRoot, 'packages', 'less');
const keep = process.argv.includes('--keep');
const lessJessDependencies = [
  '@jesscss/compiler',
  '@jesscss/core',
  '@jesscss/css-parser',
  '@jesscss/fns',
  '@jesscss/patch-css',
  '@jesscss/plugin-less',
  '@jesscss/plugin-less-compat',
  '@jesscss/plugin-node-modules'
];
const optionalScriptPluginPeer = '@jesscss/plugin-js';
const forbiddenLessRuntimeDependencies = ['jess'];
const alphaVersionPattern = /^\d+\.\d+\.\d+-alpha\.\d+$/u;

function fail(message) {
  throw new Error(message);
}

function assert(condition, message) {
  if (!condition) {
    fail(message);
  }
}

function run(command, args, cwd, options = {}) {
  const rendered = [command, ...args].join(' ');
  console.log(`\n$ ${rendered}`);
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    ...options
  });
  if (result.error) {
    fail(`${rendered} failed to start: ${result.error.message}`);
  }
  if (result.status !== 0) {
    const output = [result.stdout, result.stderr].filter(Boolean).join('\n').trim();
    fail(`${rendered} failed with ${result.status ?? 'unknown exit'}${output ? `:\n${output}` : ''}`);
  }
  return result;
}

function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

function readExpectedJessVersion(manifest = readJson(path.join(lessPackageDir, 'package.json'))) {
  const versions = [];
  for (const name of lessJessDependencies) {
    const version = manifest.dependencies?.[name];
    assert(typeof version === 'string' && alphaVersionPattern.test(version),
      `Committed Less dependency ${name} must be an exact Jess alpha version, found ${version ?? '(missing)'}`);
    versions.push(version);
  }
  const unique = [...new Set(versions)];
  assert(unique.length === 1,
    `Committed Less Jess runtime dependencies must share one version, found ${unique.join(', ')}`);
  const expected = unique[0];
  assert(manifest.peerDependencies?.[optionalScriptPluginPeer] === expected,
    `${optionalScriptPluginPeer} must be declared as an optional peer at ${expected}`);
  assert(manifest.peerDependenciesMeta?.[optionalScriptPluginPeer]?.optional === true,
    `${optionalScriptPluginPeer} peer dependency must be marked optional`);
  return expected;
}

function writeJson(filePath, value) {
  writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

const expectedJessVersion = readExpectedJessVersion();

function packageDirFor(name) {
  return name.startsWith('@') ? path.join(...name.split('/')) : name;
}

function readPackedManifest(tarball, { quiet = false } = {}) {
  const result = spawnSync('tar', ['-xOf', tarball, 'package/package.json'], {
    encoding: 'utf8',
    shell: process.platform === 'win32'
  });
  if (result.error || result.status !== 0) {
    if (!quiet) {
      fail(`Unable to read packed manifest ${tarball}: ${result.error?.message ?? result.stderr ?? 'tar failed'}`);
    }
    return null;
  }
  return JSON.parse(result.stdout);
}

function findPackedTarball(packDir, name) {
  for (const file of readdirSync(packDir)) {
    if (!file.endsWith('.tgz')) {
      continue;
    }
    const tarball = path.join(packDir, file);
    if (readPackedManifest(tarball, { quiet: true })?.name === name) {
      return tarball;
    }
  }
  fail(`No packed tarball found for ${name}`);
}

function packTemporaryLess(packDir) {
  const tempLessDir = path.join(path.dirname(packDir), 'less');
  cpSync(lessPackageDir, tempLessDir, {
    recursive: true,
    filter(source) {
      const relative = path.relative(lessPackageDir, source);
      return !relative.startsWith('node_modules') && !relative.startsWith('.git');
    }
  });
  const packagePath = path.join(tempLessDir, 'package.json');
  const manifest = readJson(packagePath);
  assert(manifest.name === 'less', `Expected Less package manifest, got ${manifest.name ?? '(unnamed)'}`);
  // ponytail: assert the alpha version SHAPE, not a frozen literal — a hardcoded
  // version here breaks this proof on every release bump. Exact cross-manifest
  // version agreement is already enforced by bump-and-publish's
  // verifyReleaseManifestVersions.
  assert(/^\d+\.\d+\.\d+-(?:alpha|beta)\.\d+$/.test(manifest.version),
    `Expected Less X.Y.Z-alpha.N or X.Y.Z-beta.N manifest, found ${manifest.version}`);
  for (const name of lessJessDependencies) {
    const specifier = String(manifest.dependencies?.[name] ?? '');
    assert(specifier === expectedJessVersion,
      `Expected committed Less dependency ${name} to be ${expectedJessVersion}, found ${specifier}`);
  }
  for (const name of forbiddenLessRuntimeDependencies) {
    assert(manifest.dependencies?.[name] === undefined,
      `Committed Less must not depend on ${name}`);
    assert(manifest.optionalDependencies?.[name] === undefined,
      `Committed Less must not ship ${name} as an optionalDependency`);
  }
  assert(manifest.dependencies?.[optionalScriptPluginPeer] === undefined,
    `${optionalScriptPluginPeer} must not be a Less runtime dependency`);
  assert(manifest.optionalDependencies?.[optionalScriptPluginPeer] === undefined,
    `${optionalScriptPluginPeer} must not be a Less optionalDependency because package managers install optional dependencies by default`);
  assert(manifest.peerDependencies?.[optionalScriptPluginPeer] === expectedJessVersion,
    `${optionalScriptPluginPeer} must be declared as an optional peer at ${expectedJessVersion}`);
  assert(manifest.peerDependenciesMeta?.[optionalScriptPluginPeer]?.optional === true,
    `${optionalScriptPluginPeer} peer dependency must be marked optional`);
  run('npm', ['pack', '--ignore-scripts', '--pack-destination', packDir], tempLessDir);
  const tarball = findPackedTarball(packDir, 'less');
  // Every file the manifest points at ships: main, the CDN entries (the browser
  // dev build), and each export target (the browser-condition module included).
  // Listed from the tarball itself, so npm's --json output shape does not matter.
  const listing = spawnSync('tar', ['-tzf', tarball], { encoding: 'utf8' });
  assert(listing.status === 0, `Unable to list ${tarball}: ${listing.error?.message ?? listing.stderr}`);
  const packedFiles = new Set(listing.stdout.split(/\r?\n/).filter(Boolean).map((entry) => entry.replace(/^package\//, '')));
  const targets = [manifest.main, manifest.unpkg, manifest.jsdelivr];
  const collectTargets = (value) => {
    if (typeof value === 'string') {
      targets.push(value);
    } else if (value && typeof value === 'object') {
      Object.values(value).forEach(collectTargets);
    }
  };
  collectTargets(manifest.exports);
  for (const target of targets.filter((entry) => entry && !entry.includes('*'))) {
    const file = path.posix.normalize(target);
    assert(packedFiles.has(file), `Packed Less is missing ${file}, which package.json points at`);
  }
  assert(packedFiles.has('dist/less-browser-dev.js') && packedFiles.has('lib/browser-unsupported.cjs'),
    'Packed Less must ship the browser dev build and the browser-condition module');
  const packed = readPackedManifest(tarball);
  assert(packed.version === manifest.version, `Packed Less version is ${packed.version}, expected ${manifest.version}`);
  for (const name of lessJessDependencies) {
    const specifier = packed.dependencies?.[name];
    assert(specifier === expectedJessVersion,
      `Packed Less dependency ${name} is ${specifier}, expected ${expectedJessVersion}`);
  }
  for (const name of forbiddenLessRuntimeDependencies) {
    assert(packed.dependencies?.[name] === undefined,
      `Packed Less must not depend on ${name}`);
    assert(packed.optionalDependencies?.[name] === undefined,
      `Packed Less must not ship ${name} as an optionalDependency`);
  }
  assert(packed.dependencies?.[optionalScriptPluginPeer] === undefined,
    `Packed Less must not ship ${optionalScriptPluginPeer} as a runtime dependency`);
  assert(packed.optionalDependencies?.[optionalScriptPluginPeer] === undefined,
    `Packed Less must not ship ${optionalScriptPluginPeer} as an optionalDependency`);
  assert(packed.peerDependencies?.[optionalScriptPluginPeer] === expectedJessVersion,
    `Packed Less peer ${optionalScriptPluginPeer} is ${packed.peerDependencies?.[optionalScriptPluginPeer]}, expected ${expectedJessVersion}`);
  assert(packed.peerDependenciesMeta?.[optionalScriptPluginPeer]?.optional === true,
    `Packed Less peer ${optionalScriptPluginPeer} must be marked optional`);
  return { tarball, version: manifest.version };
}

function assertConsumerDoesNotResolveInto(consumerDir, forbiddenRoots, packageNames, tarballs) {
  const normalizedRoots = forbiddenRoots.map(root => realpathSync.native(root));
  const assertOutside = (candidate, description) => {
    const resolved = realpathSync.native(candidate);
    for (const root of normalizedRoots) {
      assert(resolved !== root && !resolved.startsWith(`${root}${path.sep}`),
        `${description} resolves into a workspace: ${resolved}`);
    }
  };
  const modulesDir = path.join(consumerDir, 'node_modules');
  for (const name of packageNames) {
    const installed = path.join(modulesDir, packageDirFor(name));
    assert(existsSync(installed), `consumer install omitted ${name}`);
    assert(!lstatSync(installed).isSymbolicLink(), `consumer installed ${name} as a symlink`);
    assertOutside(installed, `consumer package ${name}`);
  }
  const lock = readJson(path.join(consumerDir, 'package-lock.json'));
  for (const name of packageNames) {
    const entry = lock.packages?.[`node_modules/${name}`];
    assert(entry, `consumer lock omitted ${name}`);
    const expected = `file:${path.relative(consumerDir, tarballs.get(name)).split(path.sep).join('/')}`;
    assert(entry.resolved === expected,
      `consumer did not install ${name} from its expected packed tarball: ${entry.resolved ?? '(missing resolved)'}`);
  }
  const pending = [modulesDir];
  while (pending.length > 0) {
    const current = pending.pop();
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const candidate = path.join(current, entry.name);
      if (entry.isSymbolicLink()) {
        assertOutside(candidate, `consumer symlink ${candidate}`);
      } else if (entry.isDirectory()) {
        pending.push(candidate);
      }
    }
  }
}

function assertConsumerRegistryPackages(consumerDir, forbiddenRoots, packageNames) {
  const normalizedRoots = forbiddenRoots.map(root => realpathSync.native(root));
  const assertOutside = (candidate, description) => {
    const resolved = realpathSync.native(candidate);
    for (const root of normalizedRoots) {
      assert(resolved !== root && !resolved.startsWith(`${root}${path.sep}`),
        `${description} resolves into a workspace: ${resolved}`);
    }
  };
  const modulesDir = path.join(consumerDir, 'node_modules');
  const lock = readJson(path.join(consumerDir, 'package-lock.json'));
  for (const name of packageNames) {
    const installed = path.join(modulesDir, packageDirFor(name));
    assert(existsSync(installed), `consumer install omitted ${name}`);
    assert(!lstatSync(installed).isSymbolicLink(), `consumer installed ${name} as a symlink`);
    assertOutside(installed, `consumer package ${name}`);
    const manifest = readJson(path.join(installed, 'package.json'));
    assert(manifest.version === expectedJessVersion,
      `consumer installed ${name}@${manifest.version ?? '(missing version)'}, expected ${expectedJessVersion}`);
    const entry = lock.packages?.[`node_modules/${name}`];
    assert(entry, `consumer lock omitted ${name}`);
    assert(entry.version === expectedJessVersion,
      `consumer lock installed ${name}@${entry.version ?? '(missing version)'}, expected ${expectedJessVersion}`);
  }
  assert(!existsSync(path.join(modulesDir, 'jess')),
    'consumer installed the batteries-included jess package; less should depend only on the generic compiler and Less plugins');
}

function writeConsumerChecks(consumerDir) {
  const checkPath = path.join(consumerDir, 'verify-lessc.mjs');
  writeFileSync(checkPath, `
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const consumer = process.cwd();
const lessc = path.join(consumer, 'node_modules', '.bin', process.platform === 'win32' ? 'lessc.cmd' : 'lessc');
const lessPackageCli = path.join(consumer, 'node_modules', 'less', 'bin', 'lessc');
const fixture = path.join(consumer, 'fixtures');
mkdirSync(fixture, { recursive: true });
assert.ok(existsSync(lessc), 'packed install did not expose lessc');
if (process.platform === 'win32') {
  const shim = readFileSync(lessc, 'utf8').replaceAll('/', '\\\\');
  assert.match(
    shim,
    /\\\\less\\\\bin\\\\lessc/u,
    'packed consumer lessc resolves to another package; the Less tarball must own its public CLI'
  );
} else {
  assert.equal(
    realpathSync(lessc),
    realpathSync(lessPackageCli),
    'packed consumer lessc resolves to another package; the Less tarball must own its public CLI'
  );
}
function run(args, options = {}) {
  const result = spawnSync(lessc, args, {
    cwd: fixture,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    ...options
  });
  if (result.error) throw result.error;
  return result;
}

function stripTerminalFormatting(value) {
  return String(value)
    .replace(/\\x1B\\]8;;[^\\x1B]*(?:\\x1B\\\\|\\x07)/gu, '')
    .replace(/\\x1B\\[[0-?]*[ -/]*[@-~]/gu, '');
}

function assertNoUiControlSequences(value, label) {
  assert.doesNotMatch(value, /\\x1B\\[\\?\\d+[hl]/u,
    label + ' must not use alternate-screen or private terminal mode controls');
  assert.doesNotMatch(value, /\\x1B\\]9;/u,
    label + ' must not use OSC live-region controls');
}

const version = run(['--version']);
assert.equal(version.status, 0, version.stderr);
assert.match(version.stdout, /^lessc \\d+\\.\\d+\\.\\d+-(?:alpha|beta)\\.\\d+ \\(Less Compiler\\) \\[Jess\\]\\n$/u);

const stdin = run(['-'], { input: '.stdin { color: red; }\\n' });
assert.equal(stdin.status, 0, stdin.stderr);
assert.match(stdin.stdout, /\\.stdin[\\s\\S]*color: red;/u);

writeFileSync(path.join(fixture, 'dep.less'), '.dep { color: blue; }\\n');
writeFileSync(path.join(fixture, 'entry.less'), '@import "./dep.less";\\n.entry { color: red; }\\n');
const output = path.join(fixture, 'entry.css');
const file = run(['entry.less', output]);
assert.equal(file.status, 0, file.stderr);
const css = readFileSync(output, 'utf8');
assert.match(css, /\\.dep[\\s\\S]*color: blue;/u);
assert.match(css, /\\.entry[\\s\\S]*color: red;/u);

writeFileSync(path.join(fixture, 'bad.less'), '.broken { color: }\\n.next {\\n');
const malformed = run(['bad.less']);
assert.notEqual(malformed.status, 0, 'lessc accepted malformed input');
assert.ok(malformed.stderr.trim().length > 0, 'lessc emitted no malformed-input diagnostic');
assert.match(malformed.stderr, /\\x1B\\[[0-?]*[ -/]*m/u,
  'packed lessc must emit colored Linecraft diagnostics by default');
assertNoUiControlSequences(malformed.stderr, 'packed lessc diagnostics');
assert.match(malformed.stderr, /[\\u256d\\u2570]/u,
  'packed lessc must emit Linecraft source framing by default');
const malformedPlain = stripTerminalFormatting(malformed.stderr);
assert.match(malformedPlain, /parse\\/syntax-error \\[parse\\]/u,
  'packed lessc must report the Linecraft diagnostic code');
assert.match(malformedPlain, /bad\\.less:3:1/u,
  'packed lessc must report filename, line, and column');
assert.match(malformedPlain, /\\.next \\{/u,
  'packed lessc must report the malformed source line');
assert.doesNotMatch(malformedPlain, / on line \\d+, column \\d+/u,
  'packed lessc must not reformat diagnostics into Less 4-style text');
assert.doesNotMatch(malformedPlain, /^Error: Less parser error\\.$/m,
  'packed lessc must not append a duplicate plain Error after a Linecraft diagnostic');
console.log('packed lessc stdin, file/import, and malformed-input paths passed');
`.trimStart());
  return checkPath;
}

/**
 * `@plugin` through `less.render()`, `require('less').render()` and `lessc`, in a
 * consumer that installed the optional peer. The render moves whole into the
 * plugin's Deno sandbox, where the compiler is made again from
 * `LessCompiler.moduleIdentity`, so this fails with `plugin/load-failed` if the
 * identity goes away. Nothing here skips: a missing Deno fails the render too.
 */
function writeConsumerPluginCheck(consumerDir) {
  const checkPath = path.join(consumerDir, 'verify-plugin.mjs');
  writeFileSync(checkPath, `
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import less from 'less';

const fixture = path.join(process.cwd(), 'plugin-fixture');
mkdirSync(fixture, { recursive: true });
writeFileSync(path.join(fixture, 'answer.js'), "functions.add('plugin-answer', () => new tree.Anonymous('42'));\\n");
const source = '@plugin "./answer.js";\\n.a { b: plugin-answer(); }\\n';
const entry = path.join(fixture, 'entry.less');
writeFileSync(entry, source);

const rendered = await less.render(source, { filename: entry });
assert.match(rendered.css, /\\.a \\{\\s*b: 42;\\s*\\}/u, 'less.render() did not run the @plugin function');

const required = createRequire(import.meta.url)('less');
const requiredRender = await required.render(source, { filename: entry });
assert.match(requiredRender.css, /\\.a \\{\\s*b: 42;\\s*\\}/u, "require('less').render() did not run the @plugin function");

const lessc = path.join(process.cwd(), 'node_modules', '.bin', process.platform === 'win32' ? 'lessc.cmd' : 'lessc');
const cli = spawnSync(lessc, ['entry.less'], { cwd: fixture, encoding: 'utf8', shell: process.platform === 'win32' });
assert.equal(cli.status, 0, cli.stderr);
assert.match(cli.stdout, /\\.a \\{\\s*b: 42;\\s*\\}/u, 'lessc did not run the @plugin function');
console.log('packed @plugin through less.render() and lessc passed');
`.trimStart());
  return checkPath;
}

function main() {
  const tempRoot = mkdtempSync(path.join(os.tmpdir(), 'less-alpha-packed-consumer-'));
  const packDir = path.join(tempRoot, 'packs');
  const consumerDir = path.join(tempRoot, 'consumer');
  try {
    mkdirSync(packDir, { recursive: true });
    mkdirSync(consumerDir, { recursive: true });
    const less = packTemporaryLess(packDir);
    const dependencies = Object.fromEntries([
      ['less', `file:${path.relative(consumerDir, less.tarball)}`],
    ]);
    writeJson(path.join(consumerDir, 'package.json'), {
      name: 'less-alpha-packed-consumer-proof',
      private: true,
      type: 'module',
      version: '0.0.0',
      dependencies
    });
    run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--omit=dev'], consumerDir);
    assertConsumerDoesNotResolveInto(
      consumerDir,
      [lessRoot],
      ['less'],
      new Map([['less', less.tarball]])
    );
    assertConsumerRegistryPackages(consumerDir, [lessRoot], lessJessDependencies);
    run(process.execPath, [writeConsumerChecks(consumerDir)], consumerDir);
    run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--omit=dev', `${optionalScriptPluginPeer}@${expectedJessVersion}`], consumerDir);
    // The `deno` package's own install script, run directly: `npm rebuild deno`
    // exits 0 and leaves no binary on npm 12.
    run(process.execPath, ['install.cjs'], path.join(consumerDir, 'node_modules', 'deno'));
    run(process.execPath, [writeConsumerPluginCheck(consumerDir)], consumerDir);
    console.log(`\nPacked Less ${less.version} consumer proof passed with Jess ${expectedJessVersion}.`);
  } finally {
    if (keep) {
      console.log(`Kept packed consumer fixture: ${tempRoot}`);
    } else {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  }
}

try {
  main();
} catch (error) {
  console.error(`\nPacked Less alpha consumer proof failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
