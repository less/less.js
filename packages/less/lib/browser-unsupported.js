/**
 * What `less` resolves to under the `browser` export condition (a bundler
 * targeting the web). Less 5 does not compile in the browser, so every call
 * throws one clear message. Importing this module does not throw: only calling.
 *
 * The development build that compiles in the page is a separate file,
 * `less/dist/less-browser-dev.js`.
 *
 * @module less/browser-unsupported
 */

const message =
  'Less 5 does not compile in the browser. Compile ahead of time with Node (`less` / `lessc`), '
  + 'use `@expose` for values that change at runtime, or load `less/dist/less-browser-dev.js` '
  + 'for development only.';

function unsupported() {
  throw new Error(message);
}

// The same names as lib/index.js, so a bundler links every import of `less`;
// only using them fails. test/alpha-browser-page.mjs checks the names match.
export const render = unsupported;
export const renderFile = unsupported;
export const modifyVars = unsupported;
export const Compiler = unsupported;
// ponytail: any method of these objects is the throwing function, so the list
// of methods cannot drift from lib/logger.js / lib/lessc-helper.js.
export const logger = new Proxy({}, { get: () => unsupported });
export const lesscHelper = new Proxy({}, { get: () => unsupported });
// ponytail: the Node entry's version is [major, minor, patch] of package.json,
// written out here because this module has no file access; the test fails when
// they differ.
export const version = [5, 0, 0];

export default { version, render, renderFile, modifyVars, logger, lesscHelper, Compiler };
