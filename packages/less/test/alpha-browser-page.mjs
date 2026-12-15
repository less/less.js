/**
 * The dev browser build's page flow, on a minimal fake `document`/`fetch` run
 * through `vm`: page compile of `<link rel="stylesheet/less">` and
 * `<style type="text/less">`, `less.modifyVars()` replacing (not duplicating)
 * the output, the one-time dev-only warning, and one sheet's error not stopping
 * the others, and overlapping calls keeping the newest CSS. Then the package's
 * `browser` export condition. Run `build:browser` first.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const bundle = readFileSync(new URL('../dist/less-browser-dev.js', import.meta.url), 'utf8');
const files = {
    'http://localhost/a.less': '@c: red;\n@d: 1;\n.a { color: @c; d: @d; }\n'
};

const head = { children: [] };
const addSheet = (el) => {
    el.after = (node) => head.children.splice(head.children.indexOf(el) + 1, 0, node);
    head.children.push(el);
    return el;
};
const link = addSheet({ tagName: 'LINK', rel: 'stylesheet/less', href: 'http://localhost/a.less' });
const inline = addSheet({ tagName: 'STYLE', type: 'text/less', textContent: '.b { width: (1px * 2); }' });
const broken = addSheet({ tagName: 'STYLE', type: 'text/less', textContent: '.e { color: @missing; }' });

let onReady;
/** When set, a fetch started now waits for it (to make an older refresh finish last). */
let gate;
const document = {
    readyState: 'loading',
    addEventListener(type, listener) {
        assert.equal(type, 'DOMContentLoaded');
        onReady = listener;
    },
    querySelectorAll(selector) {
        assert.equal(selector, 'link[rel="stylesheet/less"][href], style[type="text/less"]');
        return head.children.filter((el) =>
            el.tagName === 'LINK' ? el.rel === 'stylesheet/less' : el.type === 'text/less');
    },
    createElement: (tag) => ({ tagName: tag.toUpperCase(), type: '', textContent: '' })
};
const logged = { warn: [], error: [] };
const window = {
    less: { modifyVars: { d: 2 } },
    location: { href: 'http://localhost/page.html#top' },
    document,
    console: { ...console, warn: (...a) => logged.warn.push(a), error: (...a) => logged.error.push(a) },
    fetch: async (url) => {
        const wait = gate;
        await wait;
        return { ok: url in files, status: url in files ? 200 : 404, text: async () => files[url] };
    },
    setTimeout,
    clearTimeout,
    URL,
    TextEncoder,
    TextDecoder,
    queueMicrotask,
    performance
};
window.window = window;
window.globalThis = window;
window.self = window;

vm.runInContext(bundle, vm.createContext(window));
const less = window.less;
const cssOf = (sheet) => head.children[head.children.indexOf(sheet) + 1];
const outputs = () => head.children.filter((el) => el.tagName === 'STYLE' && el.type === '');

// Nothing compiles before the DOM is ready.
await new Promise((resolve) => setTimeout(resolve, 0));
assert.equal(outputs().length, 0);
onReady();

// Page compile: link + inline compiled next to their sheets; `window.less.modifyVars` applies.
await assert.rejects(less.pageLoadFinished, (error) => {
    assert.match(error.message, /not found/);
    assert.equal(error.filename, 'http://localhost/page.html');
    return true;
});
assert.equal(cssOf(link).textContent, '.a {\n  color: red;\n  d: 2;\n}\n');
assert.equal(cssOf(inline).textContent, '.b {\n  width: 2px;\n}\n');
assert.equal(outputs().length, 2, 'the broken sheet gets no output, the others do');
assert.equal(logged.error.length, 1, 'the broken sheet is logged');
assert.equal(logged.warn.length, 0, 'a plain page compile does not warn');

// modifyVars: recompiles with the vars merged over the configured ones, replacing the output.
const linkCss = cssOf(link);
await assert.rejects(less.modifyVars({ c: 'blue' }));
assert.equal(cssOf(link), linkCss, 'the same <style> is reused');
assert.equal(linkCss.textContent, '.a {\n  color: blue;\n  d: 2;\n}\n');
assert.equal(outputs().length, 2, 'no duplicate <style>');
assert.equal(logged.error.length, 2);

// The dev-only warning fires once per page.
broken.textContent = '.e { color: green; }';
const result = await less.modifyVars({ c: 'teal' });
assert.equal(result.sheets, 3);
assert.equal(linkCss.textContent, '.a {\n  color: teal;\n  d: 2;\n}\n');
assert.equal(outputs().length, 3);
assert.equal(logged.warn.length, 1);
assert.match(String(logged.warn[0][0]), /development only.*@expose/);
assert.equal(typeof less.refresh, 'function');

// Overlapping calls: the older one finishes last and must not overwrite the newer CSS.
let release;
gate = new Promise((resolve) => { release = resolve; });
const older = less.modifyVars({ c: 'olive' });
gate = undefined;
await less.modifyVars({ c: 'navy' });
assert.equal(linkCss.textContent, '.a {\n  color: navy;\n  d: 2;\n}\n');
release();
await older;
assert.equal(linkCss.textContent, '.a {\n  color: navy;\n  d: 2;\n}\n', 'the older call did not overwrite');
assert.equal(outputs().length, 3);
console.log('Less browser page compile / modifyVars passed');

// Any other browser resolution of `less` links every name the Node entry
// exports (a static named import of each), and errors on call, not on import.
const nodeLess = await import('less');
const names = Object.keys(nodeLess).filter((name) => name !== 'default');
const pkgRoot = fileURLToPath(new URL('..', import.meta.url));
const probe = spawnSync(process.execPath, ['--conditions=browser', '--input-type=module', '-e', `
  import * as less from 'less';
  import { ${names.join(', ')} } from 'less';
  const calls = [
    () => less.default.render('a {}'), () => render('a {}'), () => renderFile('a.less'),
    () => less.modifyVars({}), () => new Compiler(), () => logger.warn('x'), () => lesscHelper.printUsage()
  ];
  console.log(JSON.stringify({
    names: Object.keys(less),
    version,
    messages: calls.map((call) => { try { call(); return 'no throw'; } catch (error) { return error.message; } })
  }));
`], { cwd: pkgRoot, encoding: 'utf8' });
assert.equal(probe.status, 0, probe.stderr);
const browserLess = JSON.parse(probe.stdout);
for (const name of names) {
    assert.ok(browserLess.names.includes(name), `browser entry exports ${name}`);
}
assert.deepEqual(browserLess.version, nodeLess.version, 'browser entry version matches package.json');
assert.equal(browserLess.messages.length, 7);
for (const message of browserLess.messages) {
    assert.equal(message, 'Less 5 does not compile in the browser. Compile ahead of time with Node (`less` / `lessc`), '
    + 'use `@expose` for values that change at runtime, or load `less/dist/less-browser-dev.js` for development only.');
}

// The dev build is an export of the package.
assert.ok(existsSync(fileURLToPath(import.meta.resolve('less/dist/less-browser-dev.js'))));
console.log('Less browser export condition passed');
