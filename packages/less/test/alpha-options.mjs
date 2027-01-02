// Options, `lessc` flags and types that must work as the docs say.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import less, { FileManager } from '../lib/index.js';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lesscPath = path.join(packageRoot, 'bin/lessc');
const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'less-options-')));
const startDir = process.cwd();
process.chdir(dir);

const write = (file, text) => {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
};
const lessc = (args, { input, env } = {}) =>
    spawnSync(process.execPath, [lesscPath, ...args], { encoding: 'utf8', input, env: { ...process.env, ...env } });
const css = async (source, options) => (await less.render(source, options)).css.replace(/\s+/g, ' ').trim();

/** Runs `work` and returns the messages it logged as warnings. */
async function warningsOf(work) {
    const messages = [];
    const listener = { warn: (message) => messages.push(message) };
    less.logger.addListener(listener);
    try {
        await work();
    } finally {
        less.logger.removeListener(listener);
    }
    return messages;
}

async function testOptionValues() {
    const math = '.a { b: 1 + 1; }';
    const strict = '.a { b: 1 + 1; }';
    assert.equal(await css(math, { math: 'strict-legacy' }), strict);
    await assert.rejects(less.render(math, { math: 'bogus' }), /option math must be .*got 'bogus'/);
    await assert.rejects(less.render(math, { rewriteUrls: 'bogus' }), /rewriteUrls must be .*got "bogus"/);

    assert.match((await warningsOf(async () => {
        assert.equal(await css(math, { strictMath: true }), strict);
    }))[0], /strictMath is deprecated; use math.*math: 'parens'/);
    assert.deepEqual(await warningsOf(async () => {
        assert.equal(await css(math, { strictMath: true, math: 'always' }), '.a { b: 2; }');
    }), [], 'an explicit math wins without a warning');

    const [deprecated] = await warningsOf(() => less.render('.a { b: 1; }\n@14px: 1;', { filename: 'd.less' }));
    assert.match(deprecated, /14px.*d\.less:2:2\)$/, 'a listener gets the warnings of the stylesheet');
    const failed = await warningsOf(() => assert.rejects(less.render('.a { b: @nope; }\n@14px: 1;')));
    assert.equal(failed.length, 1, 'and those of one that does not compile');
    const args = [];
    const listener = { info: (...all) => args.push(all) };
    less.logger.addListener(listener);
    less.logger.info('hello');
    less.logger.removeListener(listener);
    assert.deepEqual(args, [['hello']], 'a listener such as `console` gets the message only');

    write('src/p.js', 'functions.add("f", () => 1);');
    for (const off of ['disableScriptModules', 'disablePluginRule']) {
        await assert.rejects(
            less.render('@plugin "./p"; .a { b: f(); }', { filename: path.resolve('src/p.less'), [off]: true }),
            /disabled by disableScriptModules/
        );
    }
    write('src/p.less', '@plugin "./p"; .a { b: f(); }');
    for (const flag of ['--disable-script-modules', '--disable-plugin-rule']) {
        const { status, stderr } = lessc([flag, 'src/p.less'], { env: { NO_COLOR: '1' } });
        assert.equal(status, 1);
        assert.match(stderr, /disabled\s+by\s+disableScriptModules/);
    }

    write('src/many.less', `.p { ${'.q { --x: @a; } '.repeat(8)} }`);
    const places = (await less.render(readFileSync('src/many.less', 'utf8'), { verbose: true })).warnings;
    assert.equal(places.length, 8, 'verbose gives every warning');
    const linted = lessc(['--lint', 'src/many.less'], { env: { NO_COLOR: '1' } }).stdout;
    assert.equal(linted.match(/deprecation\/variable-in-unknown-value/g).length, 8, 'lint gives every warning');

    write('src/inc/i.less', '.i { u: url(i.png); }');
    const source = '@import "inc/i.less";';
    const filename = path.resolve('src/a.less');
    assert.deepEqual(await warningsOf(async () => {
        assert.match(await css(source, { filename, relativeUrls: true }), /url\(inc\/i\.png\)/);
    }), [], '`less-loader` sets relativeUrls for every file, so it gives no warning');
    assert.match(await css(source, { filename, relativeUrls: true, rewriteUrls: 'off' }), /url\(i\.png\)/);

    for (const [option, code] of [
        [{ dumpLineNumbers: 'comments' }, 'deprecation/dump-line-numbers-option'],
        [{ strictImports: true }, 'deprecation/strict-imports-option'],
        [{ ieCompat: true }, 'deprecation/ie-compat-option'],
        [{ insecure: true }, 'deprecation/insecure-option']
    ]) {
        const { warnings } = await less.render(math, option);
        assert.deepEqual(warnings.map((warning) => warning.code), [code]);
    }

    assert.equal((await less.render(math, { lint: true })).css, '');
    await assert.rejects(less.render('.a {', { lint: true }), /closing brace/);

    await assert.rejects(less.render(math, { allowRemoteImports: 'a.com' }), /must be an array of host names/);
    let installed = true;
    try {
        createRequire(lesscPath).resolve('@jesscss/plugin-remote-import');
    } catch {
        installed = false;
    }
    if (!installed) {
        await assert.rejects(less.render(math, { allowRemoteImports: ['a.com'] }), /needs @jesscss\/plugin-remote-import/);
    }
}

async function testRelativePaths() {
    write('src/i.less', '.i { c: d; }');
    write('shared/s.less', '.s { c: d; }');
    assert.equal(await css('@import "i.less";', { filename: 'src/a.less' }), '.i { c: d; }');
    await assert.rejects(less.render('.a { b: @c; }', { filename: 'src/a.less' }), { filename: path.resolve('src/a.less') });
    for (const paths of [['shared'], 'shared', ['../shared']]) {
        assert.equal(await css('@import "s.less";', { filename: 'src/a.less', paths }), '.s { c: d; }', String(paths));
    }
}

async function testConfigPrecedence() {
    write('cfg/package.json', '{}');
    write('cfg/inc/i.less', '.i { u: url(i.png); }');
    write('cfg/a.less', '@import "inc/i.less"; .a { b: 1 + 1; c: 1px + 1em; }');
    const render = async (options) => (await less.renderFile('cfg/a.less', options)).css.replace(/\s+/g, ' ').trim();
    write('cfg/styles.config.cjs', 'module.exports = ' + JSON.stringify({
        compile: { mathMode: 'parens', unitMode: 'loose' },
        language: { less: { rewriteUrls: 'all', rootpath: 'r/', urlArgs: 'v=1' } }
    }));
    assert.equal(await render(), '.i { u: url(r/inc/i.png?v=1); } .a { b: 1 + 1; c: 1px + 1em; }');
    const explicit = { math: 'always', unitMode: 'preserve', rewriteUrls: 'off', rootpath: 'x/', urlArgs: 'v=2' };
    const expected = '.i { u: url(x/i.png?v=2); } .a { b: 2; c: calc(1px + 1em); }';
    assert.equal(await render(explicit), expected);
    assert.equal(await render({ strictMath: false, relativeUrls: false }),
        '.i { u: url(r/i.png?v=1); } .a { b: 2; c: 2px; }', 'a false alias turns the config setting off');

    write('cfg2/package.json', '{}');
    write('cfg2/a.less', '.a { b: 1 + 1; c: 1px + 1em; d: darken(red, 10%); }');
    write('cfg2/styles.config.cjs', 'module.exports = ' + JSON.stringify({
        language: { less: { mathMode: 'parens', unitMode: 'loose', moduleMode: 'modern' } }
    }));
    const { css: output } = await less.renderFile('cfg2/a.less', { math: 'always', unitMode: 'preserve', moduleMode: 'auto' });
    assert.match(output, /b: 2;\s+c: calc\(1px \+ 1em\);\s+d: #/);
}

async function testImports() {
    write('src/outer.less', '@import "i"; .o { c: d; }');
    const files = ['src/outer.less', 'src/i.less'].map((file) => path.resolve(file)).sort();
    assert.deepEqual((await less.render('@import "outer";', { filename: 'src/a.less' })).imports.sort(), files);
    assert.deepEqual((await less.renderFile('src/outer.less')).imports, [path.resolve('src/i.less')]);
    assert.deepEqual((await less.render('.a { c: d; }')).imports, []);
}

// Compiled with a plugin that only knows `virtual:NAME`; the other names are files.
const virtualPlugin = `(FileManager) => ({
    install(less, pluginManager, functions) {
        functions.add('from-plugin', () => 'yes');
        pluginManager.addFileManager(new class extends FileManager {
            supports(name) { return name.startsWith('virtual:') || name === 'extended'; }
            async loadFile(name, folder, options, environment) {
                if (name === 'extended') return super.loadFile('i', folder, options, environment);
                return { filename: 'virtual/' + name.slice(8) + '.less', contents: '.v { c: from-plugin(); }' };
            }
        }());
    }
})`;

async function testFileManagers() {
    const required = createRequire(import.meta.url)(packageRoot);
    assert.equal(less.FileManager, FileManager);
    assert.equal(required.FileManager, required.default.FileManager);
    assert.equal(typeof required.FileManager, 'function');

    const source = '@import "virtual:one"; @import "extended"; @import "outer";';
    const plugins = [(0, eval)(virtualPlugin)(FileManager)];
    const result = await less.render(source, { filename: 'src/a.less', plugins });
    assert.equal(result.css.replace(/\s+/g, ' ').trim(), '.v { c: yes; } .i { c: d; } .o { c: d; }');
    assert.deepEqual(result.imports.sort(), ['src/i.less', 'src/outer.less', 'src/virtual/one.less'].map((file) => path.resolve(file)));

    const failing = { install: (_less, manager) => manager.addFileManager(Object.assign(new FileManager(), { supports: () => true, loadFile: () => Promise.reject(new Error('no such alias')) })) };
    await assert.rejects(less.render('@import "a";', { plugins: [failing] }), { message: 'Import "a" could not be loaded: no such alias' });

    write('node_modules/less-plugin-virtual/index.js', `module.exports = { install(less, ...rest) { (${virtualPlugin})(less.FileManager).install(less, ...rest); } };`);
    write('v.less', '@import "virtual:one";');
    assert.match(lessc(['--plugin=virtual', 'v.less']).stdout, /c: yes;/);
}

function testLesscFlags() {
    const { stdout: help } = lessc(['--help']);
    const listed = [...help.matchAll(/(?:^ {2}|, )(-[\w-]+)/gm)].map((match) => match[1]);
    // Each accepted spelling, as a user types it.
    const accepted = [
        '-h', '--help', '-v', '--version', '-Ishared', '--include-path=shared', '-s', '--silent', '--quiet', '--verbose',
        '--no-color', '-l', '--lint', '-x', '--compress', '--collapse-nesting', '-m=always', '--math=always',
        '--unit-mode=strict', '--module-mode=auto', '--global-var=a=b', '--modify-var=a=b', '--plugin=test',
        '--allow-remote-imports=a.com', '-rp=x', '--rootpath=x', '-ru=local', '--rewrite-urls=all', '--url-args=x',
        '--source-map', '--source-map-inline', '--source-map-include-source', '--source-map-rootpath=x',
        '--source-map-basepath=x', '--source-map-url=x', '-sm=on', '--strict-math=Yes', '-su=off', '--strict-units',
        '--js', '--no-js', '--disable-script-modules', '--disable-plugin-rule', '--line-numbers=all', '--strict-imports', '-M', '--depends'
    ];
    write('node_modules/less-plugin-test/index.js',
        'module.exports = class { setOptions(o) { this.o = o; } install(l, m, f) { const { o } = this; f.add("opt", () => o || "none"); } };');
    write('p.less', '.a { b: 1 + 1; c: opt(); }');
    for (const flag of accepted) {
        const { status, stderr } = lessc([flag, 'p.less', ...(flag === '-M' || flag === '--depends' ? ['p.css'] : [])]);
        if (flag.startsWith('--allow-remote-imports')) {
            assert.doesNotMatch(stderr, /not supported/, flag);
        } else {
            assert.equal(status, 0, `${flag}: ${stderr}`);
        }
    }
    const names = accepted.map((flag) => flag === '-Ishared' ? '-I' : flag.replace(/=.*/, ''));
    assert.deepEqual([...new Set(listed)].map((flag) => flag === '-IPATH' ? '-I' : flag).filter((flag, i, all) => all.indexOf(flag) === i).sort(),
        names.sort(), 'lessc --help lists exactly the accepted flags');

    // Inline JavaScript is off by default. With `--js` it runs in a sandbox, or says what to install.
    write('js.less', '.a { b: `1 + 1`; }');
    for (const flags of [[], ['--no-js']]) {
        const { status, stderr } = lessc([...flags, 'js.less']);
        assert.equal(status, 1);
        assert.match(stderr, /javascriptEnabled/);
    }
    const js = lessc(['--js', 'js.less']);
    assert.match(js.status === 0 ? js.stdout : js.stderr, js.status === 0 ? /b: 2;/ : /@jesscss\/plugin-js/);
    assert.match(js.stderr, js.status === 0 ? /deprecated/i : /plugin-js/);

    for (const flag of ['-m=parens', '-sm=on', '--strict-math=TRUE']) {
        assert.match(lessc([flag, 'p.less']).stdout, /b: 1 \+ 1;/, flag);
    }
    assert.match(lessc(['--plugin=test=7', 'p.less']).stdout, /c: 7;/);
    assert.match(lessc(['--test', 'p.less']).stdout, /c: none;/);
    write('node_modules/less-plugin-bare/index.js', 'module.exports = class { install() {} };');
    write('node_modules/less-plugin-old/index.js', 'module.exports = class ThisPlugin { install(less) { new less.tree.Selector(); } };');
    assert.match(lessc(['--no-color', '--old', '-'], { input: '.a { b: c; }' }).stderr, /Plugin "less-plugin-old" uses tree\.Selector, which is not supported/);
    assert.match(lessc(['--bare=x', 'p.less']).stderr, /the plugin bare does not take options/);
    assert.match(lessc(['--line-numbers=all', 'p.less']).stderr, /dump-line-numbers-option/);
    write('bad.less', '.a {');
    write('node_modules/notplugin/index.js', 'module.exports = { run() {} };');
    assert.match(lessc(['--notplugin', 'p.less']).stderr, /is not a Less plugin/);
    for (const args of [['--math=bogus', 'p.less'], ['--strict-math=2', 'p.less'], ['--plugin=nope', 'p.less'],
        ['--line-numbers=x', 'p.less'], ['p.less', 'a.css', 'b.css'], []]) {
        const { status, stdout, stderr } = lessc(args);
        assert.equal(status, 1, args.join(' '));
        assert.equal(stdout, '');
        assert.notEqual(stderr, '');
    }
}

function testLesscLint() {
    write('lint/theme.less', '@gap: 1px;\n.theme { widht: @gap; }');
    write('lint/app.less', '@import "theme";\n.a { top: @gap; }\n.b { }');
    write('lint/broken.less', '.a {\n  top: 1px;\n');
    write('lint/imports-broken.less', '@import "broken";\n.b { }');
    write('lint/undefined.less', '.a { top: @nope; }\n.b { }');
    write('lint/clean.less', '.a { top: 1px; }');
    const lint = (...args) => lessc(['--no-color', '--lint', ...args]);

    const app = lint('lint/app.less');
    assert.equal(app.status, 0, 'a warning does not fail');
    assert.equal(app.stderr, '');
    assert.match(app.stdout, /app\.less\n.*warning\s+block-no-empty/);
    assert.match(app.stdout, /theme\.less\n.*warning\s+property-no-unknown\s+Unknown property: 'widht'/, 'an imported file is linted too');
    assert.match(app.stdout, /Linted 2 file\(s\): 0 error\(s\), 2 warning\(s\)/);

    write('lint/extends.less', '.base { top: 1px; }\n@import "extended";');
    write('lint/extended.less', '.b:extend(.base) { left: 1px; }');
    assert.match(lint('lint/extends.less').stdout, /0 warning\(s\)/, 'an extend of a class in another file');
    assert.match(lint('lint/extended.less').stdout, /jess\/no-dead-extend/, 'an extend of nothing');

    assert.match(lint('lint/extended.less', 'lint/clean.less').stdout, /jess\/no-dead-extend/, 'an unrelated file does not hide it');
    assert.match(lint('lint/extended.less', 'lint/extends.less').stdout, /0 warning\(s\)/);

    write('lint/uses-theme.less', '@import "theme";\n.a { top: @nope; }');
    assert.match(lint('lint/uses-theme.less').stdout, /'widht'[^]*@nope|@nope[^]*'widht'/, 'an error does not hide the warnings of the imports');

    const undefinedName = lint('lint/undefined.less');
    assert.equal(undefinedName.status, 1);
    assert.match(undefinedName.stdout, /1:11\s+error\s+resolve\/name-not-found/, 'what compiling finds is in the same list');
    assert.match(undefinedName.stdout, /block-no-empty/);

    const several = lint('lint/app.less', 'lint/theme.less', 'lint/undefined.less');
    assert.equal(several.status, 1);
    assert.match(several.stdout, /Linted 3 file\(s\): 1 error\(s\), 3 warning\(s\)/, 'each file once');

    const broken = lint('lint/imports-broken.less');
    assert.equal(broken.status, 1);
    assert.match(broken.stdout, /broken\.less\n.*error\s+parse\//, 'an error in an imported file is under that file');

    assert.doesNotMatch(lint('--quiet', 'lint/app.less').stdout, /warning\s/);
    assert.equal(lint('--silent', 'lint/undefined.less').stdout, '');
    assert.match(lint('lint/clean.less').stdout, /0 error\(s\), 0 warning\(s\)/);
    assert.equal(lint('lint/clean.less', 'lint/out.css').status, 0);
    assert.equal(existsSync(path.join(dir, 'lint/out.css')), false, 'nothing is written');

    // What compiling finds is reported for every file, and a problem with one input does not hide the others.
    write('lint/node_modules/pkg/bad.less', '.p { top: @nope; widht: 1px; }');
    write('lint/package.less', '@import "node_modules/pkg/bad.less";');
    const inPackage = lint('lint/package.less');
    assert.equal(inPackage.status, 1);
    assert.match(inPackage.stdout, /bad\.less\n\s+1:11\s+error.*@nope/);
    write('lint/node_modules/pkg/good.less', '.good { top: 1px; }');
    write('lint/extends-package.less', '@import "node_modules/pkg/good.less";\n.x:extend(.good) { left: 1px; }');
    assert.match(lint('lint/extends-package.less').stdout, /0 warning\(s\)/, 'an extend of a class in a package');
    assert.doesNotMatch(inPackage.stdout, /widht/, 'the code of a package is not linted');
    const missing = lint('lint/theme.less', 'lint/missing.less');
    assert.equal(missing.status, 1);
    assert.match(missing.stdout, /'widht'/);
    assert.match(missing.stdout, /missing\.less\n.*error.*no such file/);
    assert.equal(lint('--strict-imports', 'lint/clean.less').status, 0, 'a warning about an option');
    const twice = lessc(['--no-color', '--lint', '-', '-'], { input: '.a { top: @nope; }' });
    assert.equal(twice.status, 1, 'stdin is read once');

    write('lint/styles.config.mjs', 'export default { lint: { rules: { "block-no-empty": "off", "property-no-unknown": "error" } } };');
    const configured = lint('lint/app.less');
    assert.equal(configured.status, 1);
    assert.match(configured.stdout, /error\s+property-no-unknown/);
    assert.doesNotMatch(configured.stdout, /block-no-empty/);
}

function testLesscFiles() {
    write('src/p.less', '@import "s.less"; .p { c: d; }');
    assert.match(lessc(['-Ishared', 'src/p.less']).stdout, /\.s \{/, 'a relative -I is resolved from the working directory');
    assert.match(lessc(['-'], { input: '@import "src/i.less";' }).stdout, /\.i \{/);

    lessc(['-Ishared', 'src/p.less', 'out.wxss']);
    assert.match(readFileSync('out.wxss', 'utf8'), /\.p \{/, 'the output file may have any extension');

    assert.match(lessc(['bad.less']).stderr, /\u001b\[/);
    assert.doesNotMatch(lessc(['bad.less'], { env: { NO_COLOR: '1' } }).stderr, /\u001b/);

    const sources = (...flags) => {
        const { status, stderr } = lessc(['-Ishared', ...flags, 'src/p.less', 'dist/main.css']);
        assert.equal(status, 0, stderr);
        const inline = /base64,(\S+)/.exec(readFileSync('dist/main.css', 'utf8'));
        const json = inline ? Buffer.from(inline[1], 'base64') : readFileSync('dist/main.css.map');
        return JSON.parse(json.toString()).sources;
    };
    assert.deepEqual(sources('--source-map'), ['../shared/s.less', '../src/p.less']);
    assert.deepEqual(sources('--source-map-inline'), ['../shared/s.less', '../src/p.less']);
    assert.deepEqual(sources('--source-map', '--source-map-basepath=src'), ['../shared/s.less', 'p.less']);
    assert.deepEqual(sources('--source-map', '--source-map-basepath=.'), ['shared/s.less', 'src/p.less']);
}

function testTypes() {
    const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
    symlinkSync(packageRoot, 'node_modules/less', 'junction');
    const body = `
const options: LessRenderOptions = { math: 'always', paths: 'x', sourceMap: { sourceMapFileInline: true } };
less.render('.a{}', options).then((result: LessRenderResult) => { const css: string = result.css; const files: string[] = result.imports; });
class Manager extends less.FileManager { supports(name: string) { return this.isPathAbsolute(name); } }
less.render('.a{}', { plugins: [{ install(_: unknown, manager: { addFileManager(manager: FileManager): void }) { manager.addFileManager(new Manager()); } }] });
less.renderFile('a.less').catch((error: LessError) => { const at: number = error.line; });
less.render('.a{}', (error, result) => { const css: string | undefined = result?.css; });
render('.a{}');
// @ts-expect-error not a math mode
less.render('.a{}', { math: 'bogus' });
`;
    const types = 'FileManager, type LessRenderOptions, type LessRenderResult, type LessError';
    write('esm.mts', `import less, { render, ${types} } from 'less';${body}`);
    write('cjs.cts', `import less, { render, ${types} } from 'less';${body}
import required = require('less');
required.render('.a{}').then(({ css }) => css.length);
`);
    for (const flags of [['--module', 'nodenext'], ['--module', 'esnext', '--moduleResolution', 'bundler']]) {
        const files = flags.includes('bundler') ? ['esm.mts'] : ['esm.mts', 'cjs.cts'];
        const { status, stdout } = spawnSync(process.execPath, [tsc, '--noEmit', '--strict', '--target', 'es2022', ...flags, ...files], { encoding: 'utf8' });
        assert.equal(status, 0, stdout);
    }
}

/** An error says each thing once, and a byte order mark is not part of the stylesheet. */
async function testErrorMessages() {
    const message = (source, install) => less.render(source, { plugins: [{ install }] }).then(() => '', (error) => error.message);
    assert.equal(await message('.a { b: c; }', () => { throw new Error('inst'); }), 'inst');
    assert.equal((await message('.a { b: c; }', (_less, manager) => manager.addPreProcessor({}))).split('addPreProcessor').length, 2);
    const threw = await message('.a { b: boom(); }', (_less, _manager, functions) => functions.add('boom', () => { throw new Error('bad thing'); }));
    assert.match(threw, /bad thing/);
    assert.doesNotMatch(threw, /\n/, 'the stack stays on jessErrors');
    assert.equal(await css('\uFEFF@a: 1px; .x { w: @a; }'), '.x { w: 1px; }');
}

try {
    await testOptionValues();
    await testRelativePaths();
    await testConfigPrecedence();
    await testImports();
    await testFileManagers();
    await testErrorMessages();
    testLesscFlags();
    testLesscLint();
    testLesscFiles();
    testTypes();
} finally {
    process.chdir(startDir);
    rmSync(dir, { recursive: true, force: true });
}

console.log('Less 5 options, lessc and types passed');
