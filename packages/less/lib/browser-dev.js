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
 * `<style type="text/less">` sheets, and the page shows once they are in it;
 * `less.modifyVars(vars)` / `less.refresh(reload, modifyVars)` recompile them,
 * and `less.watch()` does when a file changes. An error shows in the page. The vars options and
 * `less.modifyVars()` warn once per page that they are development-only here.
 *
 * @module less/browser-dev
 */

import { Compiler } from '@jesscss/compiler';
import { lessTreeApi } from '@jesscss/plugin-less-compat';
import { createLessOptions, lessCompilerHooks, mapRenderResult, renderErrorMessage, renderWarningMessage } from './options.js';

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
 * @param {Map<string, string|null>} [loaded] takes each file's text by its URL, null for one that is not there
 */
const pageFiles = (sheet, loaded) => ({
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
        loaded?.set(url.href, null);
        const response = await fetch(url.href);
        if (response.ok) {
          const contents = await response.text();
          loaded?.set(url.href, contents);
          return { filename: url.pathname, contents };
        }
      }
    }
    throw Object.assign(new Error(`'${name}' wasn't found`), { type: 'File' });
  }
});

/** @param {unknown} vars */
const hasVars = (vars) => vars != null && typeof vars === 'object' && Object.keys(vars).length > 0;

/** Who reads the files a page sheet's render loads: options → their text by URL. */
const loads = new WeakMap();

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
  const loaded = loads.get(options);
  options = { ...pageOptions, ...options };
  if (hasVars(options.modifyVars) || hasVars(options.globalVars)) {
    warnDevOnly();
  }
  const promise = (async () => {
    const page = hasDocument ? document.baseURI ?? location.href : undefined;
    const sheet = page && new URL(options.filename ?? '', page);
    const { functions, ...rest } = options;
    const plugins = [
      ...(sheet ? [{ install: (_less, manager) => manager.addFileManager(pageFiles(sheet, loaded)) }] : []),
      ...(functions ? [{ install: (_less, _manager, registry) => registry.addMultiple(functions) }] : []),
      ...(options.plugins ?? [])
    ];
    const { configOptions, sourceOptions } = createLessOptions({ ...rest, plugins });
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

/** Options whose `data-` attribute is text; any other is JSON. */
const TEXT_OPTIONS = new Set(['env', 'dumpLineNumbers', 'rootpath', 'errorReporting']);

/**
 * The options in a tag's `data-` attributes: `data-global-vars='{"a": 1}'` is `globalVars`.
 * @param {HTMLElement|null|undefined} tag
 */
function dataOptions(tag) {
  const options = {};
  for (const [name, value] of Object.entries(tag?.dataset ?? {})) {
    if (TEXT_OPTIONS.has(name)) {
      options[name] = value;
    } else {
      try {
        options[name] = JSON.parse(value);
      } catch {
        // Another script's attribute.
      }
    }
  }
  return options;
}

const hasDocument = typeof document !== 'undefined' && typeof document.querySelectorAll === 'function';

/* Options from a plain `window.less` object set before this script, then the
 * script tag's own. Read now: the bundle's IIFE replaces `window.less` once it has run. */
const pageOptions = {
  ...(typeof window !== 'undefined' && window.less && typeof window.less === 'object' ? window.less : {}),
  ...(hasDocument ? dataOptions(document.currentScript) : {})
};
if (typeof window !== 'undefined' && window.LESS_PLUGINS) {
  pageOptions.plugins = (pageOptions.plugins ?? []).concat(window.LESS_PLUGINS);
}

/** Each page Less sheet → the `<style>` holding its CSS, so a recompile replaces it. */
const outputs = new Map();

/** The vars of the last `modifyVars()` / `refresh(reload, vars)`; each call replaces them. */
let currentVars;

/** Bumped by each `refresh`. */
let generation = 0;

/** Each page sheet → the newest refresh that finished with it: an older one finishing later changes nothing. */
const settled = new WeakMap();

/** @param {Element} sheet @param {number} current whether this refresh is still the newest to finish with `sheet` */
function settle(sheet, current) {
  if (settled.get(sheet) > current) {
    return false;
  }
  settled.set(sheet, current);
  return true;
}

/** Each page sheet → the text of every file it asked for, by URL, null for a missing one, which `watch()` compares. */
const sources = new Map();

const LINKS = 'link[rel="stylesheet/less"][href], link[rel~="stylesheet"][type="text/less"][href], link[rel~="stylesheet"][type="text/x-less"][href]';
const SHEETS = `${LINKS}, style[type="text/less"], style[type="text/x-less"]`;
const nameOf = (sheet) => (sheet.tagName === 'LINK' ? sheet.href : String(window.location.href).replace(/#.*$/, ''));

/** Each page sheet → the box that shows its error. */
const errorBoxes = new Map();

/**
 * Report a sheet's error the way `errorReporting` says: in the page (the default,
 * unless `env` is `production`), in the console only, or to a function.
 * @param {Element} sheet
 * @param {Error & { type?: string, filename?: string, line?: number, column?: number, extract?: string[], fix?: string }} error
 */
function showError(sheet, error) {
  const how = pageOptions.errorReporting ?? (pageOptions.env === 'production' ? 'console' : 'html');
  if (typeof how === 'function') {
    how('add', error, nameOf(sheet));
    return;
  }
  const where = error.filename ? `\n${error.filename}${error.line ? `:${error.line}:${error.column}` : ''}` : '';
  const source = error.extract?.length ? `\n${error.extract.join('\n')}` : '';
  // The error itself too, for its stack and its `jessErrors`.
  console.error(`${error.message}${where}${source}${error.fix ? `\n${error.fix}` : ''}`, error);
  if (how === 'console') {
    return;
  }
  // Built from text, never HTML: a message can quote the stylesheet.
  const box = document.createElement('div');
  box.className = 'less-error-message';
  box.setAttribute('role', 'alert');
  box.style.cssText = 'all: initial; display: block; box-sizing: border-box; margin: 0 0 15px; padding: 15px; '
    + 'border: 1px solid #c00; border-radius: 5px; background: #fff5f5; color: #a00; font: 14px/1.5 sans-serif; white-space: pre-wrap;';
  box.textContent = `${error.message}${where}`;
  if (error.extract?.length) {
    const code = document.createElement('pre');
    code.style.cssText = 'margin: 10px 0 0; font: 13px/1.5 monospace; white-space: pre-wrap;';
    code.textContent = error.extract.join('\n');
    box.append(code);
  }
  errorBoxes.get(sheet)?.remove();
  errorBoxes.set(sheet, box);
  document.body?.prepend(box);
}

/** @param {Element} sheet that compiles now */
function clearError(sheet) {
  if (typeof pageOptions.errorReporting === 'function') {
    pageOptions.errorReporting('remove', nameOf(sheet));
  }
  errorBoxes.get(sheet)?.remove();
  errorBoxes.delete(sheet);
}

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
  const filename = nameOf(sheet);
  let input = sheet.textContent;
  const options = { ...pageOptions, ...dataOptions(sheet), filename };
  const loaded = new Map();
  loads.set(options, loaded);
  sources.set(sheet, loaded);
  if (isLink) {
    loaded.set(filename, null);
    const response = await fetch(filename).catch((error) => {
      throw new Error(`could not load ${filename}: ${error.message}`);
    });
    if (!response.ok) {
      throw new Error(`could not load ${filename}: ${response.status}`);
    }
    input = await response.text();
    loaded.set(filename, input);
    // The CSS moves from the sheet's URL into the page: relative url()s resolve
    // against the sheet's own directory.
    options.rootpath ??= new URL('.', filename).href;
  }
  if (modifyVars) {
    options.modifyVars = modifyVars;
  }
  const { css, warnings = [] } = await render(input, options);
  if (!settle(sheet, current)) {
    return;
  }
  for (const warning of warnings) {
    console.warn(renderWarningMessage({ ...warning, filePath: warning.filePath && new URL(warning.filePath, filename).href }));
  }
  let style = outputs.get(sheet);
  if (!style) {
    style = document.createElement('style');
    sheet.after(style);
    outputs.set(sheet, style);
  }
  style.media = sheet.media;
  // Writing the same text again would restyle the whole page for nothing.
  if (style.textContent !== css) {
    style.textContent = css;
  }
  clearError(sheet);
}

/**
 * Recompile every Less sheet on the page (Less 4.x `less.refresh`), once the DOM
 * is ready. There is no file cache, so `reload` changes nothing. `modifyVars`,
 * when given, replaces the current vars (merged over `window.less.modifyVars`);
 * every refresh, the page-load one included, compiles with them. One sheet's
 * error does not stop the others: each is reported, and the Promise rejects with
 * the first once all are done. When calls overlap, an older one that finishes
 * after a newer one changes nothing.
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
  const sheets = [...document.querySelectorAll(SHEETS)];
  // Forget a sheet that left the page.
  for (const sheet of [...sources.keys()].filter((known) => !sheets.includes(known))) {
    errorBoxes.get(sheet)?.remove();
    errorBoxes.delete(sheet);
    sources.delete(sheet);
    outputs.delete(sheet);
  }
  const results = await Promise.allSettled(sheets.map((sheet) => compileSheet(sheet, current, vars)));
  const failures = [];
  results.forEach(({ status, reason }, i) => {
    if (status === 'rejected') {
      failures.push(reason);
      if (settle(sheets[i], current)) {
        showError(sheets[i], reason);
      }
    }
  });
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

/** Whether the page has a sheet not compiled yet, or the server has other text for a file one asked for. */
async function changedOnServer() {
  if ([...document.querySelectorAll(SHEETS)].some((sheet) => !sources.has(sheet))) {
    return true;
  }
  const known = [...sources.values()].flatMap((loaded) => [...loaded]);
  const now = new Map(await Promise.all([...new Set(known.map(([url]) => url))].map(async (url) => {
    try {
      const response = await fetch(url, { cache: 'no-cache' });
      return [url, response.ok ? await response.text() : null];
    } catch {
      return [url, undefined]; // the server is down; a later check finds it back
    }
  })));
  return known.some(([url, text]) => now.get(url) !== undefined && now.get(url) !== text);
}

let watchTimer;

/** The `watch()` running now: one called again, or stopped, during a check ends the other. */
let watching;

/** Check the page's Less files every `poll` milliseconds, and recompile when one changed. */
function watch() {
  less.watchMode = true;
  const self = watching = {};
  const next = () => {
    watchTimer = setTimeout(async () => {
      if (await changedOnServer() && watching === self) {
        await refresh(true).catch(() => {}); // reported per sheet
      }
      if (watching === self) {
        next();
      }
    }, pageOptions.poll || 1500);
  };
  clearTimeout(watchTimer);
  next();
  return true;
}

function unwatch() {
  clearTimeout(watchTimer);
  watching = undefined;
  less.watchMode = false;
  return false;
}

/** Updates `less.sheets`, the page's Less `<link>`s. `refresh()` finds them itself. */
async function registerStylesheets() {
  less.sheets = [...document.querySelectorAll(LINKS)];
}

/** @param {Record<string, Function>} functions */
const addFunctions = (functions) => {
  pageOptions.functions = { ...pageOptions.functions, ...functions };
};

const less = {
  // For `functions`, which return `new less.tree.Dimension(1, 'px')` or `less.dimension(1, 'px')`.
  ...lessTreeApi(),
  version: versionArray,
  options: pageOptions,
  functions: { functionRegistry: { add: (name, fn) => addFunctions({ [name]: fn }), addMultiple: addFunctions } },
  sheets: [],
  watchMode: false,
  render,
  refresh,
  refreshStyles: (vars) => refresh(false, vars).catch(() => {}), // reported per sheet
  registerStylesheets,
  modifyVars,
  watch,
  unwatch
};

if (hasDocument && pageOptions.onReady !== false) {
  // The page waits for its CSS, unless `async` says to show it unstyled first.
  let hidden;
  if (!pageOptions.async && document.head) {
    hidden = document.createElement('style');
    hidden.textContent = 'body { display: none !important }';
    document.head.append(hidden);
  }
  less.pageLoadFinished = ready.then(registerStylesheets).then(() => refresh()).finally(() => hidden?.remove());
  // Errors are already reported per sheet; do not also report an unhandled rejection.
  less.pageLoadFinished.catch(() => {});
  if (/!watch/.test(window.location.hash ?? '')) {
    watch();
  }
}

export default less;
export { render, refresh, modifyVars, watch, unwatch, versionArray as version };
