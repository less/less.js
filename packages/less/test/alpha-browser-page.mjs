/**
 * The dev browser build's page flow, on a minimal fake `document`/`fetch` run
 * through `vm`: page compile of `<link rel="stylesheet/less">` and
 * `<style type="text/less">` (with `media` kept and relative `url()`s resolved
 * against the sheet), `less.modifyVars()` replacing (not duplicating) the
 * output and applying even when called before the DOM is ready, the one-time
 * dev-only warning for the vars options, one sheet's error not stopping the
 * others, and overlapping calls keeping the newest CSS. Then the package's
 * `browser` export condition. Run `build:browser` first.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const bundle = readFileSync(new URL('../dist/less-browser-dev.js', import.meta.url), 'utf8');

/**
 * A page with the given sheets and `window.less` options, the bundle loaded into
 * it. `files` are what `fetch` serves; setting `page.gate` makes a fetch started
 * then wait for it.
 */
function makePage({ sheets, files = {}, options, readyState = 'loading', dataset, hash = '#top' }) {
    const head = { children: [], append: (el) => head.children.push(el) };
    const body = { children: [], prepend: (el) => body.children.unshift(el) };
    const element = (tag) => {
        let text = '';
        const el = {
            tagName: tag.toUpperCase(), type: '', media: '', writes: 0, children: [], style: {},
            get textContent() { return text; },
            set textContent(value) { text = value; el.writes++; },
            setAttribute: (name, value) => { el[name] = value; },
            append: (child) => el.children.push(child),
            remove: () => [head, body].forEach(({ children }) => children.includes(el) && children.splice(children.indexOf(el), 1))
        };
        return el;
    };
    for (const el of sheets) {
        el.after = (node) => head.children.splice(head.children.indexOf(el) + 1, 0, node);
        head.children.push(el);
    }
    const page = { head, body, logged: { warn: [], error: [] }, gate: undefined, onReady: undefined };
    const document = {
        readyState,
        head,
        body,
        currentScript: { dataset: dataset ?? {} },
        addEventListener(type, listener) {
            assert.equal(type, 'DOMContentLoaded');
            page.onReady = listener;
        },
        querySelectorAll(selector) {
            const less = (el) => /^text\/(x-)?less$/.test(el.type);
            return head.children.filter((el) => el.tagName === 'LINK'
                ? el.rel === 'stylesheet/less' || (el.rel === 'stylesheet' && less(el))
                : selector.includes('style[') && less(el));
        },
        createElement: element
    };
    const window = {
        less: options,
        location: { href: `http://localhost/page.html${hash}`, hash },
        document,
        console: { ...console, warn: (...a) => page.logged.warn.push(a), error: (...a) => page.logged.error.push(a) },
        fetch: async (url) => {
            await page.gate;
            return { ok: url in files, status: url in files ? 200 : 404, text: async () => files[url] };
        },
        setTimeout,
        clearTimeout,
        URL,
        TextEncoder,
        TextDecoder,
        queueMicrotask,
        performance,
        btoa
    };
    window.window = window;
    window.globalThis = window;
    window.self = window;
    vm.runInContext(bundle, vm.createContext(window));
    page.less = window.less;
    page.cssOf = (sheet) => head.children[head.children.indexOf(sheet) + 1];
    page.outputs = () => head.children.filter((el) => el.tagName === 'STYLE' && el.type === '' && !/display: none/.test(el.textContent));
    page.hidden = () => head.children.some((el) => /^body \{ display: none/.test(el.textContent));
    return page;
}

// --- A page with a linked sheet, an inline sheet, a broken sheet, and window.less.modifyVars.
const link = {
    tagName: 'LINK', rel: 'stylesheet/less', href: 'http://localhost/styles/a.less', media: 'print'
};
const inline = { tagName: 'STYLE', type: 'text/less', media: '', textContent: '.b { width: (1px * 2); c: url(img/b.png); }' };
const broken = { tagName: 'STYLE', type: 'text/less', media: '', textContent: '.e { color: @missing; }' };
const page = makePage({
    sheets: [link, inline, broken],
    files: {
        'http://localhost/styles/a.less':
            '@c: red;\n@d: 1;\n.a { color: @c; d: @d; e: url(img/a.png); f: url(/abs.png); g: url(data:x); }\n'
    },
    options: { modifyVars: { d: 2 } }
});
const { less, cssOf, outputs, logged } = page;
const linkCss = (color, d = 2) =>
    `.a {\n  color: ${color};\n  d: ${d};\n  e: url(http://localhost/styles/img/a.png);\n  f: url(/abs.png);\n  g: url(data:x);\n}\n`;

// modifyVars() before the DOM is ready (an inline <head> script) is kept and applied.
const early = less.modifyVars({ c: 'maroon' });
early.catch(() => {});
await new Promise((resolve) => setTimeout(resolve, 0));
assert.equal(outputs().length, 0, 'nothing compiles before the DOM is ready');
page.onReady();

// Page compile: link + inline compiled next to their sheets; the broken one does not stop them.
await assert.rejects(less.pageLoadFinished, (error) => {
    assert.match(error.message, /not found/);
    assert.equal(error.filename, 'http://localhost/page.html');
    return true;
});
await assert.rejects(early);
assert.equal(cssOf(link).textContent, linkCss('maroon'), 'early modifyVars + window.less.modifyVars applied; url() against the sheet');
assert.equal(cssOf(link).media, 'print', 'the sheet\'s media is kept');
assert.equal(cssOf(inline).textContent, '.b {\n  width: 2px;\n  c: url(img/b.png);\n}\n', 'an inline sheet\'s url() is unchanged');
assert.equal(cssOf(inline).media, '');
assert.equal(outputs().length, 2, 'the broken sheet gets no output, the others do');
assert.ok(logged.error.length >= 1, 'the broken sheet is logged');

// modifyVars replaces the earlier vars (no accumulation) and reuses each <style>.
const linkStyle = cssOf(link);
await assert.rejects(less.modifyVars({ d: 3 }));
assert.equal(cssOf(link), linkStyle, 'the same <style> is reused');
assert.equal(linkStyle.textContent, linkCss('red', 3), 'c is back to the file value: vars do not accumulate');
assert.equal(outputs().length, 2, 'no duplicate <style>');

broken.textContent = '.e { color: green; }';
const result = await less.modifyVars({ c: 'teal' });
assert.equal(result.sheets, 3);
assert.equal(linkStyle.textContent, linkCss('teal'));
assert.equal(outputs().length, 3);
assert.equal(typeof less.refresh, 'function');

// A refresh follows the sheet's current media, including one that was removed.
link.media = 'screen';
await less.refresh();
assert.equal(linkStyle.media, 'screen', 'a changed media reaches the reused <style>');
link.media = '';
await less.refresh();
assert.equal(linkStyle.media, '', 'a removed media is removed from the <style>');
link.media = 'print';

// Overlapping calls: the older one finishes last and must not overwrite the newer CSS.
let release;
page.gate = new Promise((resolve) => { release = resolve; });
const older = less.modifyVars({ c: 'olive' });
await new Promise((resolve) => setTimeout(resolve, 0));
page.gate = undefined;
await less.modifyVars({ c: 'navy' });
assert.equal(linkStyle.textContent, linkCss('navy'));
release();
await older;
assert.equal(linkStyle.textContent, linkCss('navy'), 'the older call did not overwrite');
assert.equal(outputs().length, 3);

// The dev-only warning fired once for this page.
assert.equal(logged.warn.length, 1);
assert.match(String(logged.warn[0][0]), /modifyVars and globalVars .*development build.*@expose/);

// --- Each call reports its own outcome: an older good call overlapped by a newer bad one.
const own = makePage({
    sheets: [{ tagName: 'LINK', rel: 'stylesheet/less', href: 'http://localhost/o.less', media: '' }],
    files: { 'http://localhost/o.less': '@c: red;\n.o { color: @c; }\n' },
    readyState: 'complete'
});
await own.less.pageLoadFinished;
const ownStyle = own.outputs()[0];
let releaseGreen;
own.gate = new Promise((resolve) => { releaseGreen = resolve; });
const green = own.less.modifyVars({ c: 'green' });
await new Promise((resolve) => setTimeout(resolve, 0));
own.gate = undefined;
await assert.rejects(own.less.modifyVars({ c: '@bad' }), 'the newer, bad call rejects');
releaseGreen();
const greenResult = await green;
assert.equal(greenResult.sheets, 1, 'the older, good call resolves with its own result');
assert.equal(own.logged.error.length, 1, 'the one error is logged once');
assert.equal(ownStyle.textContent, '.o {\n  color: red;\n}\n', 'the newest call failed, so the older call does not write');

// --- window.less vars alone (no modifyVars() call) warn on the page compile.
const varsPage = makePage({
    sheets: [{ tagName: 'STYLE', type: 'text/less', media: '', textContent: '.v { a: @g; }' }],
    options: { globalVars: { g: 1 } },
    readyState: 'complete'
});
await varsPage.less.pageLoadFinished;
assert.equal(varsPage.outputs()[0].textContent, '.v {\n  a: 1;\n}\n');
assert.equal(varsPage.logged.warn.length, 1, 'window.less.globalVars warns');

// --- A page compile without vars stays silent; render() warns only for non-empty vars options.
const plain = makePage({
    sheets: [{ tagName: 'STYLE', type: 'text/less', media: '', textContent: '.p { a: 1; }' }],
    options: { banner: '/* b */\n' },
    readyState: 'complete'
});
await plain.less.pageLoadFinished;
assert.equal(plain.outputs()[0].textContent, '/* b */\n.p {\n  a: 1;\n}\n');
await plain.less.render('.r { a: 1; }', { modifyVars: {}, globalVars: {}, banner: '/* b */' });
assert.equal(plain.logged.warn.length, 0, 'no vars, an empty vars object, and banner do not warn');
await plain.less.render('.r { a: @x; }', { globalVars: { x: 1 } });
await plain.less.render('.r { a: @x; } @x: 1;', { modifyVars: { x: 2 } });
assert.equal(plain.logged.warn.length, 1, 'render() with vars options warns, once per page');
console.log('Less browser page compile / modifyVars passed');

// --- The rest of the script tag's features.
const settle = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
const linkTo = (name, dataset) => ({ tagName: 'LINK', rel: 'stylesheet/less', href: `http://localhost/${name}`, media: '', dataset });
const until = async (test, what) => {
    for (let i = 0; i < 400 && !test(); i++) {
        await settle(5);
    }
    assert.ok(test(), what);
};
{
    // watch() recompiles when an imported file changes, writes nothing when none did, and stops.
    const files = { 'http://localhost/w.less': '@import "c";\n.w { a: @c; }\n', 'http://localhost/c.less': '@c: red;\n' };
    const watched = makePage({ sheets: [linkTo('w.less')], files, options: { poll: 5 }, readyState: 'complete', hash: '#!watch' });
    await watched.less.pageLoadFinished;
    const [style] = watched.outputs();
    assert.equal(watched.less.watchMode, true, '#!watch starts it');
    await settle(60);
    assert.equal(style.writes, 1, 'an unchanged file recompiles nothing');
    files['http://localhost/c.less'] = '@c: teal;\n';
    await until(() => /teal/.test(style.textContent), 'an edited import recompiles');
    files['http://localhost/c.less'] = '@d: teal;\n';
    await until(() => watched.body.children.length === 1, 'a broken edit shows its error');
    assert.match(style.textContent, /teal/, 'and keeps the last CSS');
    files['http://localhost/c.less'] = '@c: navy;\n';
    await until(() => /navy/.test(style.textContent), 'the fix recompiles');
    assert.equal(watched.body.children.length, 0, 'and removes the error');
    assert.equal(watched.less.unwatch(), false);
    files['http://localhost/c.less'] = '@c: olive;\n';
    await settle(60);
    assert.match(style.textContent, /navy/, 'unwatch() stops it');
    await watched.less.refresh();
    const { writes } = style;
    await watched.less.refresh();
    assert.equal(style.writes, writes, 'the same CSS is not written again');
}
{
    // An error shows in the page as text, where it is, with the lines around it.
    const files = { 'http://localhost/e.less': '.e {\n  a: "<img onerror=x>" @nope;\n}\n' };
    const broken = makePage({ sheets: [linkTo('e.less')], files, readyState: 'complete' });
    assert.equal(broken.hidden(), true, 'the page waits for its CSS');
    await assert.rejects(broken.less.pageLoadFinished);
    assert.equal(broken.hidden(), false, 'and shows when it is done, errors included');
    const [box] = broken.body.children;
    assert.equal(box.className, 'less-error-message');
    assert.equal(box.role, 'alert');
    assert.match(box.textContent, /@nope[\s\S]*http:\/\/localhost\/e\.less:2:/);
    assert.match(box.children[0].textContent, /<img onerror=x>/, 'the source is text, not HTML');

    const seen = [];
    const told = makePage({ sheets: [linkTo('e.less')], files: { ...files }, options: { errorReporting: (...args) => seen.push(args) }, readyState: 'complete' });
    await assert.rejects(told.less.pageLoadFinished);
    assert.deepEqual([seen[0][0], seen[0][2]], ['add', 'http://localhost/e.less']);
    assert.match(seen[0][1].message, /@nope/);
    assert.equal(told.body.children.length + told.logged.error.length, 0, 'a function is the only report');

    const logs = makePage({ sheets: [linkTo('e.less')], files, dataset: { errorReporting: 'console' }, readyState: 'complete' });
    await assert.rejects(logs.less.pageLoadFinished);
    assert.deepEqual([logs.body.children.length, logs.logged.error.length], [0, 1]);
    assert.match(logs.logged.error[0][0], /@nope[\s\S]*http:\/\/localhost\/e\.less:2:[\s\S]*Define "@nope"/, 'the console names the file and line, and what to do');

    const old = makePage({ sheets: [linkTo('w.less')], files: { 'http://localhost/w.less': '@14px: 1;\n.a { b: @14px; }\n' }, readyState: 'complete' });
    await old.less.pageLoadFinished;
    assert.match(old.logged.warn.flat().join('\n'), /@14px.*http:\/\/localhost\/w\.less:1:2/, 'a deprecation is in the console');
}
{
    // Options in data- attributes: the script's for every sheet, a link's for itself.
    const files = { 'http://localhost/a.less': '.a { a: @g; }\n', 'http://localhost/b.less': '.b { a: @g; }\n' };
    const data = makePage({
        sheets: [linkTo('a.less'), linkTo('b.less', { globalVars: '{"g": 2}', other: 'not json' })],
        files, dataset: { globalVars: '{"g": 1}' }, options: { async: true }, readyState: 'complete'
    });
    assert.equal(data.hidden(), false, '`async` shows the page at once');
    await data.less.pageLoadFinished;
    assert.deepEqual(data.outputs().map((el) => el.textContent), ['.a {\n  a: 1;\n}\n', '.b {\n  a: 2;\n}\n']);
    assert.equal(data.less.sheets.length, 2);
}
{
    // `functions`, with the nodes of `less.tree`.
    const options = { functions: { double: (n) => new fn.less.tree.Dimension(n.value * 2, n.unit) } };
    const fn = makePage({ sheets: [{ tagName: 'STYLE', type: 'text/less', media: '', textContent: '.f { a: double(4px); }' }], options, readyState: 'complete' });
    await fn.less.pageLoadFinished;
    assert.equal(fn.outputs()[0].textContent, '.f {\n  a: 8px;\n}\n');
}
{
    // `onReady: false` compiles when the page asks.
    const waits = makePage({ sheets: [linkTo('a.less')], files: { 'http://localhost/a.less': '.a { a: 1; }\n' }, options: { onReady: false }, readyState: 'complete' });
    await settle(20);
    assert.deepEqual([waits.outputs().length, waits.hidden(), waits.less.pageLoadFinished], [0, false, undefined]);
    await waits.less.registerStylesheets();
    await waits.less.refreshStyles();
    assert.equal(waits.outputs()[0].textContent, '.a {\n  a: 1;\n}\n');
}
{
    // watch() finds a file that was missing, a sheet added later, and a file that goes away.
    const files = { 'http://localhost/m.less': '@import (optional) "late";\n.m { a: 1; }\n' };
    const found = makePage({ sheets: [linkTo('gone.less'), linkTo('m.less')], files, options: { poll: 5 }, readyState: 'complete', hash: '#!watch' });
    await assert.rejects(found.less.pageLoadFinished, /could not load http:\/\/localhost\/gone\.less: 404/);
    assert.equal(found.body.children.length, 1);
    files['http://localhost/gone.less'] = '.g { a: 1; }\n';
    await until(() => found.body.children.length === 0 && found.outputs().length === 2, 'the missing sheet compiles once it is there');
    files['http://localhost/late.less'] = '.late { a: 1; }\n';
    await until(() => found.outputs().some((el) => /\.late/.test(el.textContent)), 'and a missing optional import is picked up');
    const added = linkTo('added.less');
    added.after = (node) => found.head.children.push(node);
    files['http://localhost/added.less'] = '.added { a: 1; }\n';
    found.head.children.push(added);
    await until(() => found.outputs().some((el) => /\.added/.test(el.textContent)), 'an added sheet compiles');
    delete files['http://localhost/added.less'];
    await until(() => found.body.children.length === 1, 'a deleted file is an error');
    found.head.children.splice(found.head.children.indexOf(added), 1);
    await found.less.refresh();
    assert.equal(found.body.children.length, 0, 'a sheet that left the page takes its error along');
    found.less.watch();
    found.less.watch();
    found.less.unwatch();
}
{
    // An older call that fails after a newer one is done reports nothing.
    const files = {
        'http://localhost/o.less': '@v: "good";\n@import "@{v}";\n',
        'http://localhost/good.less': '.o { a: 1; }\n', 'http://localhost/slow.less': '.o { a: @nope; }\n'
    };
    const late = makePage({ sheets: [linkTo('o.less')], files, readyState: 'complete' });
    await late.less.pageLoadFinished;
    let free;
    late.gate = new Promise((resolve) => { free = resolve; });
    const old = late.less.modifyVars({ v: '"slow"' });
    await settle();
    late.gate = undefined;
    await late.less.modifyVars({ v: '"good"' });
    free();
    await assert.rejects(old);
    assert.equal(late.body.children.length, 0, 'its error is not shown');
}
{
    // less.render() takes the page's options; a function can be added through the registry.
    const shared = makePage({ sheets: [], options: { globalVars: { g: 3 }, math: 'always' }, readyState: 'complete' });
    shared.less.functions.functionRegistry.add('five', () => shared.less.dimension(5, 'px'));
    assert.equal((await shared.less.render('.r { a: @g / 3; b: five(); }')).css, '.r {\n  a: 1;\n  b: 5px;\n}\n');
    assert.equal((await shared.less.render('.r { a: @g / 3; }', { math: 'parens-division' })).css, '.r {\n  a: 3 / 3;\n}\n', 'its own options win');
}
{
    // `<link rel="stylesheet" type="text/less">` is a Less sheet too; production shows no error in the page.
    const typed = makePage({
        sheets: [{ tagName: 'LINK', rel: 'stylesheet', type: 'text/less', href: 'http://localhost/t.less', media: '' }],
        files: { 'http://localhost/t.less': '.t { a: @nope; }\n' }, options: { env: 'production' }, readyState: 'complete'
    });
    await assert.rejects(typed.less.pageLoadFinished, /@nope/);
    assert.deepEqual([typed.body.children.length, typed.logged.error.length], [0, 1]);
}
console.log('Less browser watch / errors / data- options / functions passed');

// Any other browser resolution of `less`, through `import` or `require`, gets
// every name the Node entry exports (an ESM static named import of each links),
// and errors on call, not on load.
const nodeLess = await import('less');
const names = Object.keys(nodeLess).filter((name) => name !== 'default');
const pkgRoot = fileURLToPath(new URL('..', import.meta.url));
const calls = `[
    () => less.default.render('a {}'), () => render('a {}'), () => renderFile('a.less'),
    () => less.modifyVars({}), () => new Compiler(), () => logger.warn('x'), () => lesscHelper.printUsage()
  ].map((call) => { try { call(); return 'no throw'; } catch (error) { return error.message; } })`;
const probes = {
    import: `
      import * as less from 'less';
      import { ${names.join(', ')} } from 'less';
      console.log(JSON.stringify({
        names: Object.keys(less), version, messages: ${calls},
        awaited: (await Promise.resolve(logger)) === logger, json: JSON.stringify(less.default),
        str: String(logger)
      }));`,
    require: `
      const less = { default: require('less'), ...require('less') };
      const { ${names.join(', ')} } = less;
      console.log(JSON.stringify({ names: Object.keys(less), version, messages: ${calls} }));`
};
const message = 'Less 5 does not compile in the browser. Compile ahead of time with Node (`less` / `lessc`), '
    + 'use `@expose` for values that change at runtime, or load `less/dist/less-browser-dev.js` for development only.';
for (const [loader, source] of Object.entries(probes)) {
    const args = ['--conditions=browser', ...(loader === 'import' ? ['--input-type=module'] : []), '-e', source];
    const probe = spawnSync(process.execPath, args, { cwd: pkgRoot, encoding: 'utf8' });
    assert.equal(probe.status, 0, `${loader}: ${probe.stderr}`);
    const browserLess = JSON.parse(probe.stdout);
    for (const name of names) {
        assert.ok(browserLess.names.includes(name), `${loader}: browser entry exports ${name}`);
    }
    assert.deepEqual(browserLess.version, nodeLess.version, `${loader}: browser entry version matches package.json`);
    assert.deepEqual(browserLess.messages, Array(7).fill(message), `${loader}: every function throws the message`);
    if (loader === 'import') {
        assert.equal(browserLess.awaited, true, 'awaiting logger resolves to it');
        assert.equal(typeof browserLess.json, 'string', 'JSON.stringify of the default export does not throw');
        assert.equal(browserLess.str, '[object Object]', 'String(logger) does not throw');
    }
}

// The dev build is an export of the package.
assert.ok(existsSync(fileURLToPath(import.meta.resolve('less/dist/less-browser-dev.js'))));
console.log('Less browser export condition passed');

// --- `@import` in a page's sheets: fetched relative to the sheet it is written in.
{
    const files = {
        'http://localhost/styles/main.less': '@import "lib/theme";\n@import (reference) "ref.less";\n@import "reset.css";\n.a { color: @brand; .shared(); }\n',
        'http://localhost/styles/lib/theme.less': '@import "../vars";\n.theme { b: @brand; }\n',
        'http://localhost/styles/vars.less': '@brand: teal;\n',
        'http://localhost/styles/ref.less': '.shared() { s: 1; }\n.hidden { h: 1; }\n',
        'http://localhost/inline.less': '.i { c: @c; }\n',
        'http://localhost/lib/deep.less': '.d { d: 1; }\n',
        'http://localhost/styles/bad.less': '.x {\n  y: @nope;\n}\n'
    };
    const linked = { tagName: 'LINK', rel: 'stylesheet/less', href: 'http://localhost/styles/main.less', media: '' };
    const written = { tagName: 'STYLE', type: 'text/less', media: '', textContent: '@c: red;\n@import "inline";\n@import "deep";\n.s { t: @c; }' };
    const importing = makePage({ sheets: [linked, written], files, options: { paths: ['lib'] }, readyState: 'complete' });
    await importing.less.pageLoadFinished;
    assert.equal(importing.cssOf(linked).textContent,
        '@import "http://localhost/styles/reset.css";\n.theme {\n  b: teal;\n}\n.a {\n  color: teal;\n  s: 1;\n}\n');
    assert.equal(importing.cssOf(written).textContent, '.i {\n  c: red;\n}\n.d {\n  d: 1;\n}\n.s {\n  t: red;\n}\n');

    const { less } = importing;
    assert.equal((await less.render('@import "vars"; .a { b: @brand; }', { filename: 'http://localhost/styles/x.less' })).css, '.a {\n  b: teal;\n}\n');
    await assert.rejects(less.render('@import "bad";', { filename: 'http://localhost/styles/x.less' }), ({ filename, line, extract }) => {
        assert.deepEqual({ filename, line, extract: [...extract] },
            { filename: 'http://localhost/styles/bad.less', line: 2, extract: ['.x {', '  y: @nope;', '}'] });
        return true;
    });
    assert.equal((await less.render('@use "#less"; .a { b: @less.darken(#c00, 10%); }')).css, '.a {\n  b: #990000;\n}\n');
    const mapped = (await less.render('.a { b: "é"; }', { sourceMap: { sourceMapFileInline: true } })).css;
    assert.equal(JSON.parse(Buffer.from(mapped.split('base64,')[1].replace(/\s*\*\/\s*$/, ''), 'base64').toString()).version, 3);
    await assert.rejects(less.render('.a { b: c; }\n@import "missing";'), (error) => {
        assert.match(error.message, /missing/);
        assert.equal(error.line, 2);
        return true;
    });
}
