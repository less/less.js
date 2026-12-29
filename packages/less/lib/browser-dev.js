/**
 * Less.js v5 — browser DEVELOPMENT build (powered by Jess). Not for production:
 * production compiles ahead of time and uses `@expose` for runtime values.
 *
 * A single-file, in-browser Less→CSS compiler. It drives `@jesscss/compiler`'s
 * `renderToResult` with an inline `source`. There is no disk (see
 * build/browser-stubs/fs.js): an `@import` is fetched, relative to the sheet it
 * is written in, and functions that read a file find none.
 *
 * Bundled to an IIFE that defines `window.less` with the same public shape as
 * the Less 4.x browser build: `less.render(input, options?, callback?)` returns
 * a Promise and also invokes the err-first callback when one is given. Options
 * come from a plain `window.less` object set before the script. Once the DOM is
 * ready it compiles the page's `<link rel="stylesheet/less">` and
 * `<style type="text/less">` sheets; `less.modifyVars(vars)` /
 * `less.refresh(reload, modifyVars)` recompile them. The vars options and
 * `less.modifyVars()` warn once per page that they are development-only here.
 *
 * @module less/browser-dev
 */

import { Compiler } from '@jesscss/compiler';
import { createLessOptions, lessCompilerHooks, mapRenderResult, renderErrorMessage } from './options.js';

/* Injected at build time from packages/less/package.json. */
/* global __LESS_VERSION__ */
const semver = typeof __LESS_VERSION__ === 'string' ? __LESS_VERSION__ : '5.0.0-alpha.0';
const versionArray = semver.split('.').map((n) => parseInt(n, 10) || 0).slice(0, 3);

/**
 * Build a Less-4.x-shaped error from the first Jess diagnostic. No fs fallback:
 * in the browser there is no file to re-read for the source extract.
 * @param {import('./options.js').JessRenderResult} result
 * @param {string|undefined} filename the caller's name for the input
 * @param {URL|undefined} sheet where the input is, which its imports are relative to
 */
function createRenderError(result, filename, sheet) {
  const diagnostic = (result?.errors || [])[0];
  // A position in text the compiler added (banner/globalVars/modifyVars) is
  // counted in the prepared text, not the file; the message says so, so a tool
  // that shows only message + filename:line does not point into the file.
  const error = new Error(renderErrorMessage(diagnostic));
  error.fix = diagnostic?.fix;
  error.type = diagnostic?.phase || 'Syntax';
  // The compiler knows the input by its path. The caller's `filename` (a page
  // sheet's URL) wins; an imported sheet is named by its URL.
  const file = diagnostic?.filePath;
  error.filename = sheet && file && file !== sheet.pathname
    ? new URL(file, sheet).href
    : filename || file || 'input';
  error.line = diagnostic?.line || 1;
  error.column = diagnostic?.column || 1;
  const lines = diagnostic?.lines;
  error.extract = lines && [error.line - 1, error.line, error.line + 1].filter((line) => line in lines).map((line) => lines[line]);
  error.jessErrors = result?.errors || [];
  error.jessWarnings = result?.warnings || [];
  return error;
}

let warnedDevOnly = false;

/** Once per page: the vars options (and `less.modifyVars()`) are development-only here. */
function warnDevOnly() {
  if (!warnedDevOnly) {
    warnedDevOnly = true;
    console.warn(
      'Less: the modifyVars and globalVars options and less.modifyVars() work only in this development '
      + 'build, not in production. Compile ahead of time, and use @expose for values that change at runtime.'
    );
  }
}

/**
 * Loads what `sheet` imports from its server: a Less 4 file manager, as the
 * browser build of Less 4 had. Paths are URL paths on the sheet's origin.
 * @param {URL} sheet
 */
const pageFiles = (sheet) => ({
  supports: () => true,
  /**
   * @param {string} name
   * @param {string} directory
   * @param {{ paths: string[], ext: string }} options
   */
  async loadFile(name, directory, { paths, ext }) {
    const names = /\.[a-z]+$|[?#]/i.test(name) ? [name] : [name + ext, name];
    for (const base of [directory, ...paths].map((dir) => `${dir}/`.replace(/\/+$/, '/'))) {
      for (const candidate of names) {
        const url = new URL(candidate, new URL(base, sheet));
        const response = await fetch(url.href);
        if (response.ok) {
          return { filename: url.pathname, contents: await response.text() };
        }
      }
    }
    throw Object.assign(new Error(`'${name}' wasn't found`), { type: 'File' });
  }
});

/** @param {unknown} vars */
const hasVars = (vars) => vars != null && typeof vars === 'object' && Object.keys(vars).length > 0;

/**
 * Render Less source to CSS. Mirrors the Less 4.x API: `options` and `callback`
 * are both optional, `callback` may be passed as the second argument, and the
 * returned Promise resolves to a `{ css, warnings }` result. When a callback is
 * given it is invoked err-first and the Promise is still returned.
 * @param {string} input Less source
 * @param {object|Function} [options] Less-style options (math, collapseNesting, plugins) — or the callback
 * @param {Function} [callback] err-first `(error, result)` callback
 * @returns {Promise<{ css: string, warnings?: unknown[] }>}
 */
function render(input, options, callback) {
  if (typeof options === 'function') {
    callback = options;
    options = {};
  }
  options = options || {};
  if (hasVars(options.modifyVars) || hasVars(options.globalVars)) {
    warnDevOnly();
  }
  const promise = (async () => {
    const page = typeof location === 'undefined' ? undefined : location.href;
    const sheet = page && new URL(options.filename ?? '', page);
    const plugins = sheet
      ? [{ install: (_less, manager) => manager.addFileManager(pageFiles(sheet)) }, ...(options.plugins ?? [])]
      : options.plugins;
    const { configOptions, sourceOptions } = createLessOptions({ ...options, plugins });
    // ponytail: fresh Compiler per call — no defaultPlugins hook, so no
    // node-modules import plugin and no @jesscss/plugin-js. Single-file preview
    // rarely re-renders in a hot loop; a cache map is not worth the surface.
    const compiler = new Compiler(configOptions, lessCompilerHooks());
    const result = await compiler.renderToResult(
      { source: input, filePath: sheet?.pathname, language: 'less', extension: '.less' },
      { ...configOptions, language: sourceOptions, suppressWarnings: true }
    );
    if (result.errors?.length) {
      throw createRenderError(result, options.filename, sheet);
    }
    return mapRenderResult(result, options);
  })();
  if (typeof callback === 'function') {
    promise.then((result) => callback(null, result), (error) => callback(error));
  }
  return promise;
}

/* Options from a plain `window.less` object set before this script (the 4.x
 * convention). Read now: the bundle's IIFE replaces `window.less` once it has run. */
const pageOptions =
  typeof window !== 'undefined' && window.less && typeof window.less === 'object' ? window.less : {};

/** Each page Less sheet → the `<style>` holding its CSS, so a recompile replaces it. */
const outputs = new Map();

/** The vars of the last `modifyVars()` / `refresh(reload, vars)`; each call replaces them. */
let currentVars;

/** Bumped by each `refresh`; only the newest refresh writes its CSS. */
let generation = 0;

const hasDocument = typeof document !== 'undefined' && typeof document.querySelectorAll === 'function';
const ready = hasDocument && document.readyState === 'loading'
  ? new Promise((resolve) => document.addEventListener('DOMContentLoaded', resolve, { once: true }))
  : Promise.resolve();

/**
 * @param {Element} sheet
 * @param {number} current the `generation` of the refresh compiling it
 * @param {Record<string, string|number>} [modifyVars] that refresh's vars, taken when it was called
 */
async function compileSheet(sheet, current, modifyVars) {
  const isLink = sheet.tagName === 'LINK';
  const filename = isLink ? sheet.href : String(window.location.href).replace(/#.*$/, '');
  let input = sheet.textContent;
  const options = { ...pageOptions, filename };
  if (isLink) {
    const response = await fetch(filename);
    if (!response.ok) {
      throw new Error(`could not load ${filename}: ${response.status}`);
    }
    input = await response.text();
    // The CSS moves from the sheet's URL into the page: relative url()s resolve
    // against the sheet's own directory.
    options.rootpath = pageOptions.rootpath ?? new URL('.', filename).href;
  }
  if (modifyVars) {
    options.modifyVars = modifyVars;
  }
  const { css } = await render(input, options);
  if (current !== generation) {
    return; // a newer refresh started; an older one finishing later must not overwrite it
  }
  let style = outputs.get(sheet);
  if (!style) {
    style = document.createElement('style');
    sheet.after(style);
    outputs.set(sheet, style);
  }
  style.media = sheet.media;
  style.textContent = css;
}

/**
 * Recompile every Less sheet on the page (Less 4.x `less.refresh`), once the DOM
 * is ready. There is no file cache, so `reload` changes nothing. `modifyVars`,
 * when given, replaces the current vars (merged over `window.less.modifyVars`);
 * every refresh, the page-load one included, compiles with them. One sheet's
 * error does not stop the others: each is logged, and the Promise rejects with
 * the first once all are done. When calls overlap, only the newest one's CSS is
 * written.
 * @param {boolean} [_reload]
 * @param {Record<string, string|number>} [modifyVars]
 */
async function refresh(_reload, modifyVars) {
  if (modifyVars) {
    currentVars = modifyVars;
  }
  // Taken now, not after the DOM or fetch: each call compiles, and reports, its own vars.
  const vars = currentVars && { ...pageOptions.modifyVars, ...currentVars };
  await ready;
  const current = ++generation;
  const startTime = new Date();
  const sheets = [...document.querySelectorAll('link[rel="stylesheet/less"][href], style[type="text/less"]')];
  const results = await Promise.allSettled(sheets.map((sheet) => compileSheet(sheet, current, vars)));
  const failures = results.filter((r) => r.status === 'rejected').map((r) => r.reason);
  for (const error of failures) {
    console.error(error);
  }
  if (failures.length) {
    throw failures[0];
  }
  const endTime = new Date();
  return { startTime, endTime, totalMilliseconds: endTime - startTime, sheets: sheets.length };
}

/** @param {Record<string, string|number>} vars replaces the vars of any earlier call */
function modifyVars(vars) {
  warnDevOnly();
  return refresh(true, vars || {});
}

const less = {
  version: versionArray,
  render,
  refresh,
  modifyVars,
};

if (hasDocument) {
  less.pageLoadFinished = ready.then(() => refresh());
  // Errors are already logged per sheet; do not also report an unhandled rejection.
  less.pageLoadFinished.catch(() => {});
}

export default less;
export { render, refresh, modifyVars, versionArray as version };
