import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { globSync } from 'glob';

import less from '../lib/index.js';

const require = createRequire(import.meta.url);
const testDataRoot = path.dirname(require.resolve('@less/test-data'));

function readFixtureFilters(argv) {
    const filters = [];
    for (let index = 2; index < argv.length; index++) {
        const arg = argv[index];
        if (arg === '--fixture') {
            const value = argv[index + 1];
            if (!value) {
                throw new Error('--fixture requires a fixture path');
            }
            filters.push(value);
            index += 1;
            continue;
        }
        if (arg.startsWith('--fixture=')) {
            const value = arg.slice('--fixture='.length);
            if (!value) {
                throw new Error('--fixture requires a fixture path');
            }
            filters.push(value);
        }
    }
    return filters;
}

const fixtureFilters = readFixtureFilters(process.argv);

function fixtureMatches(file) {
    if (fixtureFilters.length === 0) {
        return true;
    }
    return fixtureFilters.some(filter =>
        file === filter || file.includes(filter)
    );
}

const fixtureFunctionPlugin = {
    install(pluginLess, _manager, functions) {
        functions.addMultiple({
            add(a, b) {
                return readNumericFunctionArg(a) + readNumericFunctionArg(b);
            },
            increment(a) {
                return readNumericFunctionArg(a) + 1;
            },
            _color(str) {
                if (readStringFunctionArg(str) === 'evil red') {
                    return '#660000';
                }
                return undefined;
            }
        });
    }
};

const skippedFixtures = new Map([
    ['tests-config/3rd-party/bootstrap4.less', 'broad third-party fixture; keep out of config smoke progression'],
    ['tests-config/debug/linenumbers.less', 'debug output fixture; no expected CSS in upstream fixture'],
    ['tests-config/filemanagerPlugin/filemanager.less', 'custom Less file manager plugin hook ABI is a deliberate non-goal in v5 (jess ledger A12)'],
    ['tests-config/include-path/import-test-e.less', 'helper imported by include-path fixture; no expected CSS'],
    ['tests-config/import-redirect/import-redirect.less', 'no expected CSS in upstream fixture'],
    ['tests-config/js-type-errors/js-type-error.less', 'expected error fixture, not render-to-CSS fixture'],
    ['tests-config/no-js-errors/no-js-errors.less', 'expected error fixture, not render-to-CSS fixture'],
    ['tests-config/postProcessorPlugin/postProcessor.less', 'Less postprocessor plugin hook ABI is a deliberate non-goal in v5 (jess ledger A12)'],
    ['tests-config/preProcessorPlugin/preProcessor.less', 'Less preprocessor plugin hook ABI is a deliberate non-goal in v5 (jess ledger A12)'],
    ['tests-config/root-registry/file.less', 'no expected CSS in upstream fixture'],
    ['tests-config/root-registry/root.less', 'no expected CSS in upstream fixture'],
    ['tests-config/strict-imports/imported.less', 'helper imported by strict-imports fixture; no expected CSS'],
    ['tests-config/sourcemaps/basic.less', 'source-map artifacts are gated by test/alpha-sourcemaps.mjs; this config-only fixture has no plain .css golden to byte-compare'],
    ['tests-config/sourcemaps/custom-props.less', 'source-map artifacts are gated by test/alpha-sourcemaps.mjs; this config-only fixture has no plain .css golden to byte-compare'],
    ['tests-config/sourcemaps-disable-annotation/basic.less', 'source-map artifacts are gated by test/alpha-sourcemaps.mjs; this config-only fixture has no plain .css golden to byte-compare'],
    ['tests-config/sourcemaps-empty/empty.less', 'source-map artifacts are gated by test/alpha-sourcemaps.mjs; this config-only fixture has no plain .css golden to byte-compare'],
    ['tests-config/sourcemaps-empty/var-defs.less', 'source-map artifacts are gated by test/alpha-sourcemaps.mjs; this config-only fixture has no plain .css golden to byte-compare'],
    ['tests-config/sourcemaps-variable-selector/basic.less', 'source-map artifacts are gated by test/alpha-sourcemaps.mjs; this config-only fixture has no plain .css golden to byte-compare'],
    ['tests-config/sourcemaps-variable-selector/vars.less', 'source-map artifacts are gated by test/alpha-sourcemaps.mjs; this config-only fixture has no plain .css golden to byte-compare'],
    ['tests-config/visitorPlugin/visitor.less', 'Less visitor plugin hook ABI is a deliberate non-goal in v5 (jess ledger A12)'],
    ['tests-unit/import/import-remote.less', 'remote URL imports require an explicit network/IO allowlist']
]);
const selectedSkippedCount = [...skippedFixtures.keys()].filter(fixtureMatches).length;

const expectedFailureFixtures = new Map([
    ['tests-unit/import/import.less', 'its @plugin needs the @jesscss/plugin-js peer, which this gate does not install, so loading is refused with plugin/load-failed'],
    ['tests-unit/urls/urls.less', 'intended v5 divergence: `.add_an_import("file.css")` interpolates a compile-time import target, which is resolved as a Less import and reported missing (import/not-found)'],
    ['tests-unit/property-name-interp/property-name-interp.less', 'open, awaiting an owner ruling: a variable value\'s trailing `/* foo */` is not written where `@{p}@{p}` splices it'],
    ['tests-unit/plugin/plugin.less', 'intended v5 divergence: the `@plugin (option)` / registerPlugin/setOptions lifecycle is not built (jess ledger A9, A12); here loading already stops at plugin/load-failed because the @jesscss/plugin-js peer is not installed'],
    ['tests-unit/parser-slashed-combinator/parser-slashed-combinator.less', 'intended v5 divergence: a slashed combinator is not a selector (jess ledger G37); every case is commented out, so v5 writes nothing where the golden has a stray newline'],
    ['tests-unit/permissive-parse/permissive-parse.less', 'intended v5 divergence: a bare `@var` in an at-rule prelude is rejected; write `@{var}` (jess ledger P7)'],
    ['tests-unit/media/media.less', 'golden lags v5: escaped `~"2/1"` prints as written (`2/1`); parenthesized math in a media feature computes (`61px`), as in tests-config/math/*/media-math.css; a mixin-placed nested @media is indented (jess ledger F10)'],
    ['tests-unit/at-rule-variable-deprecated/at-rule-variable-deprecated.less', 'bare @variable references in at-rule structural positions are rejected in Less 5 alpha (jess ledger P7)'],
    ['tests-config/math-always/no-sm-operations.less', 'intended v5 divergence: the digit-led variable name `@3` is rejected (owner 2026-10-09: not an at-keyword, CSS Syntax 3 4.3.1)'],
    ['tests-config/math-parens-division/new-division.less', 'intended v5 divergence: the `./` division operator was removed, so `c: 2px ./ 2` is a parse error'],
    ['tests-config/math-parens-division/mixins-args.less', 'golden lags v5: a slash is written spaced (`2px / 5px`, jess ledger P33); `extract()` counts the argument `and again` as one item (awaiting owner, jess#351)'],
    ['tests-config/math-strict/mixins-args.less', 'golden lags v5: a slash is written spaced (`2px / 5px`, jess ledger P33); `extract()` counts the argument `and again` as one item (awaiting owner, jess#351)'],
    ['tests-config/math-strict/css.less', 'golden lags v5: `alpha(opacity=100)` is an ordinary call with a comparison, `alpha(false)` (jess ledger V11); un-operated `+2.2em` is kept (V1); `!important` spacing and the split `.misc` rule await the owner (jess#351)']
]);

const expectedFailureDiagnosticCodes = new Map([
    ['tests-unit/import/import.less', 'plugin/load-failed'],
    ['tests-unit/plugin/plugin.less', 'plugin/load-failed'],
    ['tests-unit/urls/urls.less', 'import/not-found'],
    ['tests-unit/permissive-parse/permissive-parse.less', 'parse/unsupported-bare-variable-interpolation'],
    ['tests-unit/at-rule-variable-deprecated/at-rule-variable-deprecated.less', 'parse/unsupported-bare-variable-interpolation'],
    ['tests-config/math-always/no-sm-operations.less', 'parse/unsupported-variable-name'],
    ['tests-config/math-parens-division/new-division.less', 'parse/syntax-error']
]);

/* Fixtures whose golden is the flattened output, gated at collapseNesting:true regardless of the directory default (as jess all-less.test.ts does). */
const collapseNestingTrueFixtures = new Set([
    'tests-unit/import/import-reference.less',
    'tests-unit/mixins/mixins.less'
]);

const expectedErrorPasses = new Map([
    ['tests-error/eval/ampersand-merge-template-invalid.less', 'accepted divergence: text prints as written (owner ruling 2026-10-09), so a merge template whose parent is escaped comma-list text renders that text instead of erroring'],
    ['tests-error/eval/color-func-invalid-color-2.less', 'accepted divergence: variables are lazy (jess ledger R1), and nothing reads @base-color, so its darken() never runs'],
    ['tests-error/eval/color-func-invalid-color.less', 'accepted divergence: a function that cannot compute is preserved as written, never an error, by default (jess ledger C17); functionMode \'error\' rejects it'],
    ['tests-error/eval/percentage-css-var.less', 'accepted divergence: a built-in is its CSS form over a browser-only input, `calc(var(--x) * 100%)` (jess CSS-NATIVE-BUILTINS Q8, ledger V38)'],
    ['tests-error/eval/percentage-non-number-argument.less', 'accepted divergence: a slash written in place converts where the parameter takes a number, `94.11764706%` (owner 2026-10-30, jess ledger P35)'],
    ['tests-error/eval/recursive-variable.less', 'accepted divergence: variables are lazy, and nothing reads the self-reading @bodyColor, so it is never evaluated; read, it is unbound'],
    ['tests-error/eval/svg-gradient1.less', 'accepted divergence: a function that cannot compute is preserved as written by default (jess ledger C17); functionMode \'error\' rejects it'],
    ['tests-error/eval/svg-gradient2.less', 'accepted divergence: a function that cannot compute is preserved as written by default (jess ledger C17); functionMode \'error\' rejects it'],
    ['tests-error/eval/svg-gradient3.less', 'accepted divergence: a function that cannot compute is preserved as written by default (jess ledger C17); functionMode \'error\' rejects it'],
    ['tests-error/eval/svg-gradient4.less', 'accepted divergence: a function that cannot compute is preserved as written by default (jess ledger C17); functionMode \'error\' rejects it'],
    ['tests-error/eval/svg-gradient5.less', 'accepted divergence: a function that cannot compute is preserved as written by default (jess ledger C17); functionMode \'error\' rejects it'],
    ['tests-error/eval/svg-gradient6.less', 'accepted divergence: a function that cannot compute is preserved as written by default (jess ledger C17); functionMode \'error\' rejects it'],
    ['tests-error/eval/unit-function.less', 'accepted divergence: a slash written in place converts where the parameter takes a number, `5rem` (owner 2026-10-30, jess ledger P35)']
]);

const expectedMissingWarnings = new Map([]);

const files = globSync('{tests-unit/*/*.less,tests-config/*/*.less}', {
    cwd: testDataRoot,
    nodir: true,
    posix: true
})
    .filter(fixtureMatches)
    .filter(file => !skippedFixtures.has(file))
    .filter(file => !file.startsWith('tests-unit/plugin-'))
    .sort();

let passed = 0;
let expectedFailed = 0;
let errored = 0;
let expectedErrorPassed = 0;
let warned = 0;
let expectedWarningMissing = 0;
const failures = [];

const FIXTURE_TIMEOUT_MS = 15000;

class FixtureTimeoutError extends Error {
    constructor(label, timeoutMs) {
        super(`${label} timed out after ${timeoutMs}ms`);
        this.name = 'FixtureTimeoutError';
    }
}

function isFixtureTimeout(error) {
    return error instanceof FixtureTimeoutError;
}

async function withFixtureTimeout(label, work, timeoutMs = FIXTURE_TIMEOUT_MS) {
    let timer;
    try {
        return await Promise.race([
            work(),
            new Promise((_, reject) => {
                timer = setTimeout(() => {
                    reject(new FixtureTimeoutError(label, timeoutMs));
                }, timeoutMs);
            })
        ]);
    } finally {
        clearTimeout(timer);
    }
}

for (const file of files) {
    const fixturePath = path.join(testDataRoot, file);
    const expectedFailureReason = expectedFailureFixtures.get(file);
    const expectedDiagnosticCode = expectedFailureDiagnosticCodes.get(file);
    const testCases = await getTestCases(fixturePath);

    for (const testCase of testCases) {
        try {
            if (expectedDiagnosticCode) {
                await assertExpectedFailureDiagnostic(testCase, expectedDiagnosticCode);
                expectedFailed += 1;
                continue;
            } else {
                await assertFixtureRenders(testCase);
            }
            if (expectedFailureReason) {
                failures.push(`${testCase.label} passed unexpectedly; remove or reclassify expected failure: ${expectedFailureReason}`);
            } else {
                passed += 1;
            }
        } catch (error) {
            if (isFixtureTimeout(error)) {
                failures.push(`${testCase.label}\n${formatError(error)}`);
                continue;
            }
            // A fixture with an expected diagnostic code is excused only by that
            // code (checked above); a wrong error or a clean render is a failure.
            if (expectedFailureReason && !expectedDiagnosticCode) {
                expectedFailed += 1;
                continue;
            }
            failures.push(`${testCase.label}\n${formatError(error)}`);
        }
    }
}

const errorFiles = globSync('tests-error/{eval,parse}/*.less', {
    cwd: testDataRoot,
    nodir: true,
    posix: true
})
    .filter(fixtureMatches)
    .sort();

for (const file of errorFiles) {
    const fixturePath = path.join(testDataRoot, file);
    try {
        await withFixtureTimeout(file, () => less.renderFile(fixturePath, { collapseNesting: true }));
        const expectedReason = expectedErrorPasses.get(file);
        if (expectedReason) {
            expectedErrorPassed += 1;
        } else {
            failures.push(`${file} rendered unexpectedly; expected a friendly diagnostic`);
        }
    } catch (error) {
        if (expectedErrorPasses.has(file)) {
            failures.push(`${file} now rejects; remove expected error gap: ${expectedErrorPasses.get(file)}`);
            continue;
        }
        try {
            assertForwardedJessDiagnostic(error);
            errored += 1;
        } catch (assertionError) {
            failures.push(`${file}\n${formatError(assertionError)}`);
        }
    }
}

const warningFiles = globSync('tests-warnings/*.less', {
    cwd: testDataRoot,
    nodir: true,
    posix: true
})
    .filter(fixtureMatches)
    .sort();

if (fixtureFilters.length > 0 && files.length === 0 && errorFiles.length === 0 && warningFiles.length === 0 && selectedSkippedCount === 0) {
    throw new Error(`No alpha fixtures matched: ${fixtureFilters.join(', ')}`);
}

// A warnings fixture's expectation files say what it must do:
// - a `.txt` and no `.css`: the render REJECTS with exactly the `.txt` codes;
// - a `.txt` and a `.css`: it renders, warns exactly the `.txt` codes, and
//   matches the `.css` byte for byte;
// - a `.css` and no `.txt`: it renders with no diagnostics and matches the `.css`.
// Returns why the outcome does not meet that, or undefined when it does.
function judgeWarningFixture(file, expectedCodes, expectedCss, outcome) {
    // Arrays, compared as JSON: a diagnostic with no code still counts, as null.
    const codes = (diagnostics) => JSON.stringify((diagnostics || []).map(diagnostic => diagnostic?.code ?? null));
    const want = JSON.stringify(expectedCodes || []);
    if (expectedCodes === undefined && expectedCss === undefined) {
        return `${file} has no .txt or .css expectation`;
    }
    if (expectedCss === undefined) {
        if (!outcome.error) {
            return `${file} rendered (warnings: ${codes(outcome.warnings)}); its .txt with no .css expects a rejection with ${want}`;
        }
        const got = codes(outcome.error.jessErrors);
        return got === want ? undefined : `${file} rejected with ${got}; expected ${want}`;
    }
    if (outcome.error) {
        return `${file} rejected with ${codes(outcome.error.jessErrors)}; its .css expects it to render`;
    }
    if (outcome.css !== expectedCss) {
        return `${file} does not render byte-identically to its .css`;
    }
    const got = codes(outcome.warnings);
    return got === want ? undefined : `${file} warned ${got}; expected ${want}`;
}

// The judge itself: each former false pass must fail.
assert.ok(judgeWarningFixture('w', ['x/y'], 'a {}', { error: { jessErrors: [{ code: 'x/y' }] } }), 'an error where a warning is expected fails');
assert.ok(judgeWarningFixture('e', ['x/y'], undefined, { css: 'a {}', warnings: [{ code: 'x/y' }] }), 'a warning where an error is expected fails');
assert.ok(judgeWarningFixture('c', undefined, 'a {}', { css: 'b {}', warnings: [] }), 'a .css mismatch fails');
assert.ok(judgeWarningFixture('c', ['x/y'], 'a {}', { css: 'b {}', warnings: [{ code: 'x/y' }] }), 'a .css mismatch with warnings fails');
assert.ok(judgeWarningFixture('w', ['x/y'], 'a {}', { css: 'a {}', warnings: [] }), 'a missing warning fails');
assert.ok(judgeWarningFixture('c', undefined, 'a {}', { css: 'a {}', warnings: [{}] }), 'a warning with no code fails a clean render');
assert.ok(judgeWarningFixture('e', ['x/y'], undefined, { error: { jessErrors: [] } }), 'a rejection with no diagnostics fails');
assert.equal(judgeWarningFixture('w', ['x/y'], 'a {}', { css: 'a {}', warnings: [{ code: 'x/y' }] }), undefined);
assert.equal(judgeWarningFixture('e', ['x/y'], undefined, { error: { jessErrors: [{ code: 'x/y' }] } }), undefined);
assert.equal(judgeWarningFixture('c', undefined, 'a {}', { css: 'a {}', warnings: [] }), undefined);

for (const file of warningFiles) {
    const fixturePath = path.join(testDataRoot, file);
    const txtFile = fixturePath.replace(/\.less$/, '.txt');
    const cssFile = fixturePath.replace(/\.less$/, '.css');
    const expectedCodes = existsSync(txtFile)
        ? JSON.parse(readFileSync(txtFile, 'utf8')).map(diagnostic => diagnostic.code)
        : undefined;
    const expectedCss = existsSync(cssFile) ? readFileSync(cssFile, 'utf8') : undefined;
    let outcome;
    try {
        const result = await withFixtureTimeout(file, () => less.renderFile(fixturePath, { collapseNesting: true }));
        outcome = { css: result.css, warnings: Array.isArray(result.warnings) ? result.warnings : [] };
    } catch (error) {
        if (isFixtureTimeout(error)) {
            failures.push(`${file}\n${formatError(error)}`);
            continue;
        }
        outcome = { error };
    }
    const failure = judgeWarningFixture(file, expectedCodes, expectedCss, outcome);
    if (expectedMissingWarnings.has(file)) {
        if (failure) {
            expectedWarningMissing += 1;
        } else {
            failures.push(`${file} now meets its expectation; remove expected warning gap: ${expectedMissingWarnings.get(file)}`);
        }
        continue;
    }
    if (failure) {
        failures.push(failure);
        continue;
    }
    if (outcome.error) {
        try {
            assertForwardedJessDiagnostic(outcome.error);
            errored += 1;
        } catch (assertionError) {
            failures.push(`${file}\n${formatError(assertionError)}`);
        }
    } else if (outcome.warnings.length > 0) {
        warned += 1;
    } else {
        passed += 1;
    }
}

if (failures.length > 0) {
    console.error(`Less alpha fixture gate failed (${failures.length}):\n`);
    for (const failure of failures) {
        console.error(`- ${failure}`);
    }
    process.exitCode = 1;
} else {
    console.log(`Less alpha fixtures passed: ${passed} rendered, ${expectedFailed} expected render failures, ${errored} friendly errors, ${expectedErrorPassed} expected missing errors, ${warned} warnings, ${expectedWarningMissing} expected missing warnings, ${selectedSkippedCount} skipped.`);
}

async function assertFixtureRenders(testCase) {
    const expected = readFileSync(testCase.expectedFile, 'utf8');
    const result = await withFixtureTimeout(testCase.label, () => less.renderFile(testCase.lessFile, testCase.options));
    assert.equal(result.css, expected, `${testCase.label} should render byte-identically`);
}

async function assertExpectedFailureDiagnostic(testCase, expectedCode) {
    try {
        await withFixtureTimeout(testCase.label, () => less.renderFile(testCase.lessFile, testCase.options));
    } catch (error) {
        if (isFixtureTimeout(error)) {
            throw error;
        }
        assert.ok(
            error?.jessErrors?.some?.(diagnostic => diagnostic?.code === expectedCode),
            `${testCase.label} should surface Jess diagnostic ${expectedCode}; got ${error?.jessErrors?.map?.(diagnostic => diagnostic?.code).join(', ') || 'none'}`
        );
        return;
    }
    assert.fail(`${testCase.label} rendered successfully instead of surfacing Jess diagnostic ${expectedCode}`);
}

async function getTestCases(lessFile) {
    const relative = path.relative(testDataRoot, lessFile).replace(/\\/g, '/');
    const config = await loadFixtureConfig(path.dirname(lessFile));
    const outputs = outputEntries(config.output);
    const baseName = path.basename(lessFile, '.less');
    const cases = [];

    for (const output of outputs) {
        const outputName = (output.file || '{name}.css').replace(/\{name\}/g, baseName);
        const expectedFile = path.join(path.dirname(lessFile), outputName);
        if (!existsSync(expectedFile)) {
            if (output.file) {
                throw new Error(`Expected output file does not exist: ${expectedFile}`);
            }
            continue;
        }
        cases.push({
            label: output.file ? `${relative} (${outputName})` : relative,
            lessFile,
            expectedFile,
            options: renderOptions(config.lessOptions, collapseNestingTrueFixtures.has(relative) ? { ...output, collapseNesting: true } : output, relative)
        });
    }

    if (cases.length === 0) {
        const fallback = path.join(testDataRoot, relative.replace(/^tests-config\/math-([^/]+)\//, 'tests-config/math/$1/').replace(/\.less$/, '.css'));
        if (!existsSync(fallback)) {
            throw new Error(`No expected output CSS found for ${lessFile}`);
        }
        cases.push({
            label: relative,
            lessFile,
            expectedFile: fallback,
            options: renderOptions(config.lessOptions, { collapseNesting: true }, relative)
        });
    }

    return cases;
}

function renderOptions(lessOptions, output, relative) {
    const options = {
        ...lessOptions,
        filename: undefined,
        plugins: [fixtureFunctionPlugin, ...(lessOptions.plugins || [])]
    };
    // The upstream runner names each map after the fixture's path in the corpus; the golden's annotation carries it.
    const sourceMap = lessOptions.sourceMap;
    if (sourceMap && typeof sourceMap === 'object' && !sourceMap.sourceMapFileInline && !sourceMap.sourceMapOutputFilename) {
        options.sourceMap = { ...sourceMap, sourceMapOutputFilename: relative.replace(/\.less$/, '.css') };
    }
    if (Object.prototype.hasOwnProperty.call(output, 'collapseNesting')) {
        options.collapseNesting = output.collapseNesting === true;
    }
    return options;
}

function outputEntries(output) {
    const defaultOutput = { collapseNesting: true };
    if (!output || typeof output !== 'object') {
        return [defaultOutput];
    }
    if (!Array.isArray(output)) {
        return [{ ...defaultOutput, ...output }];
    }
    let defaults = defaultOutput;
    const entries = [];
    for (const entry of output) {
        if (!entry || typeof entry !== 'object') {
            continue;
        }
        if (!Object.prototype.hasOwnProperty.call(entry, 'file')) {
            defaults = { ...defaults, ...entry };
            continue;
        }
        entries.push({ ...defaults, ...entry });
    }
    return entries.length > 0 ? entries : [defaults];
}

async function loadFixtureConfig(startDir) {
    const configs = [];
    let dir = startDir;
    while (dir.startsWith(testDataRoot)) {
        const configPath = ['styles.config.cjs', 'styles.config.js', 'styles.config.ts']
            .map(name => path.join(dir, name))
            .find(existsSync);
        if (configPath) {
            configs.push(await readConfig(configPath));
        }
        if (dir === testDataRoot) {
            break;
        }
        dir = path.dirname(dir);
    }

    return configs.reverse().reduce(
        (merged, config) => ({
            lessOptions: { ...merged.lessOptions, ...toLessOptions(config) },
            output: Object.prototype.hasOwnProperty.call(config, 'output') ? config.output : merged.output
        }),
        { lessOptions: {}, output: { collapseNesting: true } }
    );
}

async function readConfig(configPath) {
    if (configPath.endsWith('.cjs')) {
        return require(configPath);
    }
    if (configPath.endsWith('.js')) {
        const mod = await import(pathToFileURL(configPath).href);
        return mod.default || mod;
    }
    return readTsConfig(configPath);
}

function readTsConfig(configPath) {
    const source = readFileSync(configPath, 'utf8');
    const outputEntries = [...source.matchAll(/\{\s*file:\s*'([^']+)'\s*,\s*collapseNesting:\s*(true|false)\s*\}/g)]
        .map(match => ({ file: match[1], collapseNesting: match[2] === 'true' }));
    const collapseMatch = /output:\s*\{[\s\S]*?collapseNesting:\s*(true|false)/.exec(source);
    const mathMatch = /mathMode:\s*'([^']+)'/.exec(source);
    const config = {};
    if (outputEntries.length > 0) {
        config.output = outputEntries;
    } else if (collapseMatch) {
        config.output = { collapseNesting: collapseMatch[1] === 'true' };
    }
    if (mathMatch) {
        config.compile = { mathMode: mathMatch[1] };
    }
    return config;
}

function toLessOptions(config) {
    const lessOptions = { ...(config.language?.less || {}) };
    delete lessOptions.javascriptEnabled;
    delete lessOptions.relativeUrls;
    delete lessOptions.silent;
    if (Array.isArray(lessOptions.paths)) {
        lessOptions.paths = lessOptions.paths.map(value => path.resolve(testDataRoot, value));
    }
    const mathMode = config.compile?.mathMode;
    if (mathMode) {
        lessOptions.math = mathMode;
    }
    return lessOptions;
}

function readNumericFunctionArg(value) {
    if (typeof value?.value === 'number') {
        return value.value;
    }
    if (typeof value?.value?.number === 'number') {
        return value.value.number;
    }
    const primitive = value?.valueOf?.() ?? value;
    return Number(primitive);
}

function readStringFunctionArg(value) {
    if (typeof value?.value === 'string') {
        return value.value.replace(/^(['"])(.*)\1$/, '$2');
    }
    if (typeof value?.value?.value === 'string') {
        return value.value.value.replace(/^(['"])(.*)\1$/, '$2');
    }
    const primitive = value?.valueOf?.() ?? value;
    return String(primitive).replace(/^(['"])(.*)\1$/, '$2');
}

function assertForwardedJessDiagnostic(error) {
    assert.equal(typeof error?.message, 'string', 'diagnostic should expose a message');
    assert.equal(typeof error?.type, 'string', 'diagnostic should expose a type');
    assert.equal(typeof error?.filename, 'string', 'diagnostic should preserve filename');
    assert.ok(error.filename.startsWith(testDataRoot), 'diagnostic filename should stay inside the fixture corpus');
    assert.equal(typeof error?.line, 'number', 'diagnostic should expose a line');
    assert.equal(typeof error?.column, 'number', 'diagnostic should expose a column');
    assert.ok(Array.isArray(error?.jessErrors), 'diagnostic should expose Jess diagnostics');
    assert.ok(error.jessErrors.length > 0, 'diagnostic should include at least one Jess error');
    assert.equal(Object.prototype.hasOwnProperty.call(error, 'offset'), false, 'diagnostic should not leak raw offsets');

    const diagnostic = error.jessErrors[0];
    assert.equal(typeof diagnostic?.code, 'string', 'Jess diagnostic should preserve code');
    assert.equal(typeof diagnostic?.phase, 'string', 'Jess diagnostic should preserve phase');
    assert.equal(typeof diagnostic?.message, 'string', 'Jess diagnostic should preserve message');
    assert.equal(typeof diagnostic?.reason, 'string', 'Jess diagnostic should preserve reason');
    assert.equal(typeof diagnostic?.fix, 'string', 'Jess diagnostic should preserve fix');
    if (diagnostic?.filePath !== undefined) {
        assert.equal(diagnostic.filePath, error.filename, 'Jess diagnostic should preserve filePath');
    }
    if (diagnostic?.line !== undefined && diagnostic.line > 0) {
        assert.equal(diagnostic.line, error.line, 'Jess diagnostic should preserve line');
    }
    if (diagnostic?.column !== undefined && diagnostic.column > 0) {
        assert.equal(diagnostic.column, error.column, 'Jess diagnostic should preserve column');
    }
    if (diagnostic?.lines !== undefined) {
        assert.equal(typeof diagnostic.lines, 'object', 'Jess diagnostic should preserve source lines for Linecraft frames');
    }
}

function formatError(error) {
    if (error && typeof error === 'object' && 'stack' in error && typeof error.stack === 'string') {
        return error.stack;
    }
    return String(error);
}
