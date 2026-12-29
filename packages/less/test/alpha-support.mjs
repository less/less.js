import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import less from '../lib/index.js';

const testDataRoot = path.resolve(packageRoot(), '..', 'test-data', 'tests-unit');

// Options that must reject (assertUnsupportedApiOptionsReject) and the key
// options that must work (assertOutputApiOptionsSupported). V5-STATUS.md is kept
// honest against these: assertStatusDocInSync asserts each supported option is
// documented under "Implemented" and each rejected one under "Intentionally
// not", so a support change that doesn't update the public status page — or that
// files an option under the wrong heading — fails the suite.
const REJECTED_OPTIONS = ['javascriptEnabled'];
const SUPPORTED_OPTIONS = [
    'collapseNesting', 'sourceMap', 'compress', 'rewriteUrls', 'urlArgs', 'rootpath', 'unitMode', 'math',
    'globalVars', 'modifyVars', 'processImports', 'moduleMode', 'paths', 'lint', 'allowRemoteImports',
    'strictMath', 'strictUnits', 'relativeUrls', 'dumpLineNumbers', 'strictImports', 'ieCompat', 'insecure'
];

const unsupportedForAlpha1 = [
    {
        area: 'Legacy plugin host APIs',
        detail: 'Plugins that add functions or file managers are supported. Visitors and pre/post-processors are refused.'
    },
    {
        area: 'Remote (network) imports',
        detail: 'Importing from http(s) URLs is gated behind an explicit network policy and is not enabled by default.'
    },
    {
        area: 'Compression/minification parity',
        detail: 'compress is supported, but output is not byte-identical to the Less 4 `-x` minifier — v5 preserves authored nesting by default (collapseNesting).'
    },
    {
        area: 'Permissive legacy syntax edge cases',
        detail: 'Removed/deprecated syntax such as dynamic @charset and other permissive parser corners must reject with precise diagnostics.'
    },
    {
        area: 'Browser/Sauce harness',
        detail: 'The browser harness is not an alpha.1 publish gate.'
    }
];

function packageRoot() {
    return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
}

function printUnsupportedInventory() {
    console.log('\nLess 5 alpha.1 unsupported inventory:');
    for (const entry of unsupportedForAlpha1) {
        console.log(`- ${entry.area}: ${entry.detail}`);
    }
}

async function assertFixtureRendersByteIdentical(fixturePath) {
    const sourcePath = path.join(testDataRoot, `${fixturePath}.less`);
    const expectedPath = path.join(testDataRoot, `${fixturePath}.css`);
    const [result, expected] = await Promise.all([
        less.renderFile(sourcePath, { paths: [path.dirname(sourcePath)] }),
        readFile(expectedPath, 'utf8')
    ]);
    assert.equal(result.css, expected, `${fixturePath} should render byte-identically`);
}

async function assertSupportedCompileSurface() {
    const tempDir = await mkdtemp(path.join(tmpdir(), 'less-alpha-support-'));
    try {
        const imported = path.join(tempDir, 'tokens.less');
        const entry = path.join(tempDir, 'entry.less');

        await writeFile(imported, [
            '@accent: blue;',
            '.token() { border-color: @accent; }',
            ''
        ].join('\n'));
        await writeFile(entry, [
            '@import "tokens.less";',
            '@width: 1 + 1;',
            '.box {',
            '  width: @width;',
            '  .token();',
            '  &:hover { color: red; }',
            '}',
            ''
        ].join('\n'));

        const result = await less.renderFile(entry, { collapseNesting: true });
        assert.equal(result.css, `.box {
  width: 2;
  border-color: blue;
}
.box:hover {
  color: red;
}
`);
    } finally {
        await rm(tempDir, { recursive: true, force: true });
    }
}

async function assertUnsupportedSyntaxHasPreciseDiagnostic() {
    const stderrWrites = [];
    const originalStderrWrite = process.stderr.write;
    process.stderr.write = function captureStderr(chunk, ...args) {
        stderrWrites.push(String(chunk));
        if (typeof args.at(-1) === 'function') {
            args.at(-1)();
        }
        return true;
    };
    try {
        await assert.rejects(
            less.render('@Eight: 8;\n@charset "UTF-@{Eight}";\n', {
                filename: 'alpha-unsupported.less'
            }),
            error => {
                assert.equal(error.type, 'parse');
                assert.equal(error.filename, path.resolve('alpha-unsupported.less'));
                assert.equal(error.line, 2);
                assert.equal(error.column, 1);
                assert.deepEqual(error.extract, [
                    '@Eight: 8;',
                    '@charset "UTF-@{Eight}";',
                    ''
                ]);
                assert.equal(error.jessErrors?.[0]?.code, 'parse/dynamic-charset');
                assert.equal(error.jessErrors?.[0]?.message, 'Interpolation is not valid in @charset.');
                assert.match(String(error), /^Error: Interpolation is not valid in @charset/);
                assert.doesNotMatch(String(error), /offset/i);
                return true;
            }
        );
    } finally {
        process.stderr.write = originalStderrWrite;
    }
    assert.equal(stderrWrites.join(''), '',
        'programmatic less.render() failures must not print diagnostics before the caller handles the rejection');
}

async function assertBareStructuralAtRuleVariablesReject() {
    await assert.rejects(
        less.render('@varfoo: foo;\n@container @varfoo (min-width: 400px) { .x { color: red; } }\n', {
            filename: 'bare-at-rule-var.less'
        }),
        error => {
            assert.equal(error.type, 'parse');
            assert.equal(error.filename, path.resolve('bare-at-rule-var.less'));
            assert.equal(error.line, 2);
            assert.equal(error.column, 12);
            assert.deepEqual(error.extract, [
                '@varfoo: foo;',
                '@container @varfoo (min-width: 400px) { .x { color: red; } }',
                ''
            ]);
            assert.doesNotMatch(String(error), /offset/i);
            return true;
        }
    );
}

async function assertStatusDocInSync() {
    const doc = await readFile(path.join(packageRoot(), 'V5-STATUS.md'), 'utf8');
    // Parse the comparison tables: | Feature | Less 4 | Less 5 | Notes |. Skip the
    // header/separator rows (a separator's Less-5 cell has no status icon).
    const rows = doc.split('\n')
        .filter(line => line.trimStart().startsWith('|'))
        .map(line => line.split('|').map(cell => cell.trim()))
        .filter(cells => cells.length >= 5)
        .map(cells => ({ feature: cells[1], less5: cells[3] }));

    // An option is documented iff some row names it in the Feature column and its
    // Less 5 cell carries the expected status icon.
    const documentedAs = (option, icon) =>
        rows.some(r => r.feature.includes(option) && r.less5.includes(icon));

    for (const option of SUPPORTED_OPTIONS) {
        assert.ok(documentedAs(option, '✅'),
            `V5-STATUS.md must show '${option}' as ✅ supported (public status drifted from the wrapper)`);
    }
    for (const option of REJECTED_OPTIONS) {
        assert.ok(documentedAs(option, '❌'),
            `V5-STATUS.md must show '${option}' as ❌ not supported (public status drifted from the wrapper)`);
    }
}

async function assertUnsupportedApiOptionsReject() {
    for (const option of REJECTED_OPTIONS) {
        await assert.rejects(
            less.render('.x { color: red; }\n', { [option]: true }),
            error => {
                assert.match(error.message, /not supported/);
                assert.match(error.message, new RegExp(option));
                return true;
            },
            `${option} must reject instead of silently no-oping`
        );
    }

    // less-loader reads what its plugin set up also when the render is rejected.
    for (const options of [{ javascriptEnabled: true }, { math: 'none' }, { rewriteUrls: 'none' }, { banner: 1 }, { modifyVars: { a: null } }]) {
        let installs = 0;
        await assert.rejects(less.render('', { ...options, plugins: [{ install: () => { installs++; } }] }), new RegExp(Object.keys(options)[0]));
        assert.equal(installs, 1, `${Object.keys(options)[0]}: plugins are installed once`);
    }

    // The same when it is the `styles.config` beside the entry that is wrong.
    const dir = await mkdtemp(path.join(tmpdir(), 'less-bad-config-'));
    try {
        await writeFile(path.join(dir, 'styles.config.cjs'), 'module.exports = {{');
        let installs = 0;
        await assert.rejects(less.render('', { filename: path.join(dir, 'a.less'), plugins: [{ install: () => { installs++; } }] }));
        assert.equal(installs, 1, 'a broken styles.config: plugins are installed once');
    } finally {
        await rm(dir, { recursive: true, force: true });
    }

    assert.equal((await less.render('.x { a: b; }', { plugins: null })).css, '.x {\n  a: b;\n}\n');
}

async function assertOutputApiOptionsSupported() {
    const source = '.x { color: red; background: url("img/a.png"); .y { width: (1 + 1) } }\n';

    // Source maps: `sourceMap: true` returns a v3 map (Less 4.x `result.map`).
    const sm = await less.render(source, { sourceMap: true });
    assert.ok(sm.map, 'sourceMap: true must return result.map');
    const map = JSON.parse(sm.map);
    assert.equal(map.version, 3, 'source map must be v3');
    assert.ok(Array.isArray(map.sources) && map.sources.length > 0, 'source map must carry sources');

    // Compression: whitespace-stripped output.
    const cz = await less.render(source, { compress: true });
    assert.doesNotMatch(cz.css, /\n/, 'compress: true must strip newlines');
    assert.match(cz.css, /color:red/, 'compress: true must minify declarations');

    // URL rewriting (on the Less plugin): urlArgs appends, rootpath prepends.
    const ua = await less.render(source, { urlArgs: 'v=1' });
    assert.match(ua.css, /url\("img\/a\.png\?v=1"\)/, 'urlArgs must append the query');
    const rp = await less.render(source, { rootpath: '/cdn/' });
    assert.match(rp.css, /url\("\/cdn\/img\/a\.png"\)/, 'rootpath must prepend the path');
}

async function assertInjectedVariablesSupported() {
    // globalVars go before the file (the file can override them), modifyVars
    // after it (they override the file), banner before everything.
    const result = await less.render('@size: 1px;\n.a { color: @tone; width: @size; }\n', {
        banner: '/* banner */',
        globalVars: { tone: 'red', size: '2px' },
        modifyVars: { tone: 'blue' }
    });
    assert.equal(result.css, `/* banner */
.a {
  color: blue;
  width: 1px;
}
`);

    // An error in the file reports its line in the file as written, not counted
    // in the prepended banner and globalVars.
    await assert.rejects(
        less.render('.a {\n  color: red;\n  width: @missing;\n}\n', {
            filename: 'injected.less',
            banner: '/* one */\n/* two */',
            globalVars: { a: '1', b: '2' },
            modifyVars: { c: '3' }
        }),
        error => {
            assert.equal(error.filename, path.resolve('injected.less'));
            assert.equal(error.line, 3);
            assert.equal(error.column, 10);
            assert.equal(error.jessErrors?.[0]?.note, undefined);
            return true;
        }
    );

    // An error inside the added text is marked as such.
    await assert.rejects(
        less.render('.a { color: @tone; }\n', { filename: 'injected.less', globalVars: { tone: '@nope' } }),
        error => {
            const note = error.jessErrors?.[0]?.note ?? '';
            assert.match(note, /text the compiler added/);
            // The Less-style error says so too: its line counts in the prepared
            // text, and a tool showing only message + filename:line must not
            // read it as a position in the file.
            assert.ok(error.message.endsWith(note), `message must carry the note; got ${error.message}`);
            return true;
        }
    );

    // Bad option types are rejected, never written as `[object Object]`.
    for (const [options, pattern] of [
        [{ banner: 1 }, /banner must be a string/],
        [{ globalVars: 'tone: red' }, /globalVars must be an object/],
        [{ modifyVars: ['red'] }, /modifyVars must be an object/],
        [{ globalVars: { tone: { x: 1 } } }, /globalVars\.tone must be a string or a number/],
        [{ modifyVars: { tone: null } }, /modifyVars\.tone must be a string or a number/]
    ]) {
        await assert.rejects(less.render('.a { color: @tone; }\n', options), pattern, JSON.stringify(options));
    }
    const numeric = await less.render('.a { width: @w * 1px; }\n', { globalVars: { w: 3 } });
    assert.match(numeric.css, /width: 3px;/, 'a number variable value is accepted');
}

async function assertProcessImportsSupported() {
    // A Less import (the URL does not name a .css file) is dropped when imports
    // are not processed; a plain CSS import stays as written either way.
    const source = '@import url("https://example.com/theme");\n@import url("https://example.com/a.css");\n.a { b: c; }\n';
    const processed = (await less.render(source)).css;
    assert.match(processed, /@import url\("https:\/\/example\.com\/theme"\)/, 'imports are processed by default');
    const unprocessed = (await less.render(source, { processImports: false })).css;
    assert.doesNotMatch(unprocessed, /example\.com\/theme/, 'processImports: false drops the Less import');
    assert.match(unprocessed, /@import url\("https:\/\/example\.com\/a\.css"\)/, 'a CSS import stays');
}

async function assertModuleModeSupported() {
    const source = '.x { width: min(2px, 1px); }\n';
    assert.match((await less.render(source, {})).css, /width: 1px/, 'Less functions are available by default');
    assert.match((await less.render(source, { moduleMode: 'auto' })).css, /width: 1px/, 'auto is the default');
    assert.match((await less.render(source, { moduleMode: 'modern' })).css, /width: min\(2px, 1px\)/, 'modern leaves min() to CSS');
    await assert.rejects(less.render(source, { moduleMode: 'nope' }), /moduleMode/, 'an unknown mode must reject');
}

async function assertUnitModeSupported() {
    const source = '.x { width: 1px + 3em; }\n';
    // `unitMode` is the option; `strictUnits` is its deprecated boolean alias.
    for (const options of [{ unitMode: 'strict' }, { strictUnits: true }]) {
        await assert.rejects(
            less.render(source, options),
            error => {
                assert.match(error.message, /unit/i);
                return true;
            },
            `${JSON.stringify(options)} must reject incompatible units`
        );
    }
    // `unitMode: 'loose'` is the only way to select the Less 4.x fold.
    const loose = await less.render(source, { unitMode: 'loose' });
    assert.match(loose.css, /width: 4px/, 'unitMode: loose must fold');
    // The deprecated `strictUnits: false` means "not strict" — the default — and
    // warns; it never selects the fold. (Asserted as identity with the default so
    // the check holds across the pinned Jess's default-mode behavior.)
    const warnings = [];
    const listener = { warn(msg) { warnings.push(String(msg)); } };
    less.logger.addListener(listener);
    try {
        const [dflt, off] = await Promise.all([
            less.render(source, {}),
            less.render(source, { strictUnits: false })
        ]);
        assert.equal(off.css, dflt.css, 'strictUnits: false must render exactly as the default');
    } finally {
        less.logger.removeListener(listener);
    }
    assert.ok(
        warnings.some(w => /strictUnits is deprecated.*unitMode: 'preserve'/.test(w)),
        `strictUnits: false must warn with the mapping; got ${JSON.stringify(warnings)}`
    );
}

async function assertErrorNamesTheVariable() {
  await assert.rejects(less.render('.a { w: @nope; }', { filename: '/x/t.less' }), (error) => {
    assert.equal(error.message, 'Name not found: "@nope" is undefined in this scope.');
    assert.match(error.fix, /Define "@nope"/);
    return true;
  });
}

// A build tool that compiles in a worker gets a structured clone of the error.
async function assertErrorKeepsItsPositionAcrossThreads() {
  const filename = path.resolve('t.less');
  await assert.rejects(less.render('.a {\n  w: @nope; }', { filename }), (error) => {
    assert.ok(error instanceof Error);
    const { message, line, column, filename: file, stack } = structuredClone(error);
    assert.deepEqual({ message, line, column, file }, {
      message: 'Name not found: "@nope" is undefined in this scope.', line: 2, column: 6, file: filename
    });
    assert.equal(stack, error.stack);
    return true;
  });
}

async function assertUrlAndUnicodeRangeValuesKept() {
    const { css } = await less.render(`@container style(--a: url(http://b)) { .a { color: red; } }
.b { c: fn(U+26, U+0-7F) (U+26); }
`);
    assert.ok(css.includes('@container style(--a: url(http://b))'), css);
    assert.ok(css.includes('c: fn(U+26, U+0-7F) (U+26);'), css);
}

async function assertCssFilesCompose() {
  const directory = await mkdtemp(path.join(tmpdir(), 'less-compose-css-'));
  try {
    const filename = path.join(directory, 'main.less');
    await writeFile(path.join(directory, 'reset.css'), '.reset { margin: 0; }\n');
    await writeFile(path.join(directory, 'broken.css'), '.a { color: red;\n');
    assert.equal((await less.render('@compose "./reset.css";\n.b { a: 1; }', { filename })).css, '.reset {\n  margin: 0;\n}\n.b {\n  a: 1;\n}\n');
    await assert.rejects(less.render('@compose "./broken.css";', { filename }), { filename: path.join(directory, 'broken.css') });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

await assertSupportedCompileSurface();
await assertCssFilesCompose();
await assertUnsupportedSyntaxHasPreciseDiagnostic();
await assertBareStructuralAtRuleVariablesReject();
await assertUnsupportedApiOptionsReject();
await assertOutputApiOptionsSupported();
await assertInjectedVariablesSupported();
await assertProcessImportsSupported();
await assertStatusDocInSync();
await assertUnitModeSupported();
await assertModuleModeSupported();
await assertErrorNamesTheVariable();
await assertErrorKeepsItsPositionAcrossThreads();
await assertUrlAndUnicodeRangeValuesKept();
await assertFixtureRendersByteIdentical('at-rule-variable-interpolation/at-rule-variable-interpolation');
await assertFixtureRendersByteIdentical('color-functions/modern');
await assertFixtureRendersByteIdentical('math-css-vars/math-css-vars');
await assertFixtureRendersByteIdentical('mixins-guards/mixins-guards');
await assertFixtureRendersByteIdentical('mixins-named-args/mixins-named-args');
printUnsupportedInventory();

console.log('\nLess 5 alpha.1 support contract passed');
