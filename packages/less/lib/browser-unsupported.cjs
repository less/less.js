/**
 * What `less` resolves to under the `browser` export condition (a bundler
 * targeting the web, or a test runner with a DOM environment). Less 5 does not
 * compile in the browser, so every function throws one clear message. Loading
 * this module does not throw: only calling.
 *
 * CommonJS so both `require('less')` and `import` get it; the `exports.name =`
 * assignments let ESM named imports link. It exports the same names as
 * lib/index.js (test/alpha-browser-page.mjs checks they match).
 *
 * The development build that compiles in the page is a separate file,
 * `less/dist/less-browser-dev.js`.
 *
 * @module less/browser-unsupported
 */
'use strict';

const message =
  'Less 5 does not compile in the browser. Compile ahead of time with Node (`less` / `lessc`), '
  + 'use `@expose` for values that change at runtime, or load `less/dist/less-browser-dev.js` '
  + 'for development only.';

function unsupported() {
  throw new Error(message);
}

// Probes a runtime makes on any value (await, JSON.stringify, ESM interop,
// Symbol.toPrimitive / inspection) get undefined instead of the thrower.
const probes = new Set(['then', 'toJSON', '__esModule']);
// ponytail: any other property of these objects is the throwing function, so the
// list of methods cannot drift from lib/logger.js / lib/lessc-helper.js.
const throwingObject = () => new Proxy({}, {
  get: (_target, key) => (typeof key === 'symbol' || probes.has(key) ? undefined : unsupported)
});

exports.render = unsupported;
exports.renderFile = unsupported;
exports.modifyVars = unsupported;
exports.Compiler = unsupported;
exports.logger = throwingObject();
exports.lesscHelper = throwingObject();
// ponytail: the Node entry's version is [major, minor, patch] of package.json,
// written out because this module has no file access; the test fails when they differ.
exports.version = [5, 0, 0];
