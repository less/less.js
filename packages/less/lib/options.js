/**
 * Options mapping between Less render options and Jess compiler config.
 * @module less/lib/options
 */

import { createRequire } from 'node:module';
import path from 'node:path';
import lessPlugin, { LessPluginResolver, prepareLessRootSource } from '@jesscss/plugin-less';
import { logger } from './logger.js';

/**
 * @param {any} value
 * @param {WeakSet<object>} [seen]
 * @returns {string}
 */
function stableStringify(value, seen = new WeakSet()) {
  if (value == null || typeof value !== 'object') {
    if (typeof value === 'function') {
      return JSON.stringify(`[function ${value.name || 'anonymous'}]`);
    }
    return JSON.stringify(value);
  }
  if (seen.has(value)) {
    return '"[Circular]"';
  }
  seen.add(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item, seen)).join(',')}]`;
  }
  if (value.name && typeof value.name === 'string' && ('install' in value || 'parser' in value || 'opts' in value)) {
    return stableStringify({
      plugin: value.name,
      opts: value.opts || {},
    }, seen);
  }
  const entries = Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key], seen)}`);
  return `{${entries.join(',')}}`;
}

/**
 * `collapseNesting` accepts `false` (keep authored nesting — the v5 default),
 * `'native'` (CSS Nesting desugaring: parent wrapped in `:is()`, child selector
 * lists distributed, specificity-faithful), `'compact'` (like `'native'` but
 * also folds same-combinator descendant runs into one `:is()`), `'concat'` (joins
 * selectors as text, as Less 4 did), or the deprecated boolean `true` (alias for `'native'`). Anything else is rejected.
 * @param {unknown} value
 * @returns {boolean|'native'|'compact'|'concat'}
 */
function resolveCollapseNesting(value) {
  if (value === false || value === true || value === 'native' || value === 'compact' || value === 'concat') {
    return value;
  }
  throw new Error(
    `collapseNesting must be false, 'native', 'compact', 'concat', or true `
    + `(deprecated alias for 'native'); got ${JSON.stringify(value)}`
  );
}

/**
 * A Less 4 boolean option that is now a deprecated alias of `name`: `true` is
 * `name: whenTrue`, a falsy value is the default of `name`, so it also turns off
 * a `styles.config`'s setting, and an explicit `name` wins without a warning.
 * @param {import('./index.cjs').LessRenderOptions} opts
 * @param {string} alias
 * @param {string} name
 * @param {string} whenTrue
 * @param {string} fallback the default of `name`
 * @param {string} [hint] added to the warning for a falsy value
 */
function resolveAlias(opts, alias, name, whenTrue, fallback, hint = '') {
  if (opts[name] !== undefined || opts[alias] === undefined) {
    return opts[name];
  }
  const on = Boolean(opts[alias]);
  logger.warn(
    `${alias} is deprecated; use ${name}. ${alias}: ${String(opts[alias])} now means `
    + (on ? `${name}: '${whenTrue}'` : `the default, ${name}: '${fallback}'${hint}`)
  );
  return on ? whenTrue : fallback;
}

/**
 * The opt-in plugin that fetches `@import`s from the `allowRemoteImports` hosts.
 * It is a separate install; it rejects an empty list or a malformed host itself.
 * @param {unknown} hosts
 */
function createRemoteImportPlugin(hosts) {
  if (!Array.isArray(hosts) || !hosts.every((host) => typeof host === 'string')) {
    throw new TypeError(`allowRemoteImports must be an array of host names; got ${JSON.stringify(hosts)}`);
  }
  let plugin;
  try {
    plugin = createRequire(import.meta.url)('@jesscss/plugin-remote-import');
  } catch (error) {
    // Only the package itself being absent is "not installed".
    if (error?.code === 'MODULE_NOT_FOUND' && error.message.includes("'@jesscss/plugin-remote-import'")) {
      throw new Error('allowRemoteImports needs @jesscss/plugin-remote-import. Install it next to less.');
    }
    throw error;
  }
  return plugin.remoteImportPlugin({ allow: hosts });
}

/**
 * Build the compiler's `output.sourceMap` value from Less options. Source maps
 * are enabled when `sourceMap` is truthy; the object form (or the flat legacy
 * `sourceMap*` options) configures the details. Returns `undefined` when no
 * source map is requested.
 * @param {import('./index.cjs').LessRenderOptions} opts
 * @returns {undefined | true | Record<string, unknown>}
 */
function resolveSourceMap(opts) {
  if (!opts.sourceMap) {
    return undefined;
  }
  const config = (typeof opts.sourceMap === 'object' && opts.sourceMap !== null)
    ? { ...opts.sourceMap }
    : {};
  // Fold the flat legacy `sourceMap*` options into the object form the compiler
  // reads; an explicit object sub-option wins over its flat alias.
  const flat = [
    'sourceMapURL', 'sourceMapFilename', 'sourceMapFullFilename',
    'sourceMapRootpath', 'sourceMapBasepath', 'sourceMapFileInline',
    'sourceMapOutputFilename', 'outputSourceFiles', 'disableSourcemapAnnotation'
  ];
  for (const key of flat) {
    if (opts[key] !== undefined && config[key] === undefined) {
      config[key] = opts[key];
    }
  }
  // The compiler strips the basepath from absolute source paths, so a relative
  // one is made absolute. It is also stripped from the annotation URL, which
  // stays relative: that part is done here.
  const basepath = config.sourceMapBasepath;
  if (basepath && !path.isAbsolute(basepath)) {
    config.sourceMapBasepath = path.resolve(basepath);
    const prefix = `${basepath.replace(/\\/g, '/').replace(/\/$/, '')}/`;
    for (const key of ['sourceMapURL', 'sourceMapFilename']) {
      if (config[key]?.startsWith(prefix)) {
        config[key] = config[key].slice(prefix.length);
      }
    }
  }
  return Object.keys(config).length > 0 ? config : true;
}

/**
 * Map Less render options to Jess compiler config.
 * @param {import('./index.cjs').LessRenderOptions} [options] Less-style options
 * @returns {{ configOptions: object, filePath?: string, sourceOptions: { less?: Record<string, unknown> } }}
 */
export function createLessOptions(options) {
  const opts = options || {};
  // Absolute, so imports, error filenames and source maps all name one file.
  const filePath = opts.filename ? path.resolve(opts.filename) : undefined;

  const { rewriteUrls: urls } = opts;
  if (urls !== undefined && typeof urls !== 'boolean' && !['all', 'local', 'off'].includes(urls)) {
    throw new Error(`rewriteUrls must be 'all', 'local', 'off', true or false; got ${JSON.stringify(urls)}`);
  }

  // The options the caller set, as the config's `language.less` block. The
  // compiler merges them over a `styles.config`, so an explicit option wins and
  // the config applies to the rest. The Less plugin made from it here checks the
  // mode values. The compiler warns about the options that no longer have an effect.
  // `strictUnits: false` means "not strict", never the Less 4 'loose' fold.
  const language = {
    math: resolveAlias(opts, 'strictMath', 'math', 'parens', 'parens-division'),
    unitMode: resolveAlias(opts, 'strictUnits', 'unitMode', 'strict', 'preserve',
      " (Less 4 unit folding is unitMode: 'loose')"),
    // No warning: `less-loader` sets `relativeUrls: true` itself, for every file.
    rewriteUrls: opts.rewriteUrls ?? (opts.relativeUrls === undefined ? undefined : opts.relativeUrls ? 'all' : 'off'),
  };
  for (const key of [
    'moduleMode', 'javascriptEnabled', 'rootpath', 'urlArgs', 'processImports', 'allowLeakyScope',
    'dumpLineNumbers', 'strictImports', 'ieCompat', 'insecure', 'disableScriptModules', 'disablePluginRule'
  ]) {
    language[key] = opts[key];
  }
  for (const key of Object.keys(language)) {
    if (language[key] === undefined) delete language[key];
  }
  lessPlugin(language);

  const plugins = [lessPlugin({ plugins: opts.plugins ?? [] })];
  if (opts.allowRemoteImports !== undefined) {
    plugins.push(createRemoteImportPlugin(opts.allowRemoteImports));
  }

  // The projection/serialization options the compiler reads off `output`:
  // `collapseNesting` (nesting flatten mode), `compress` (minified output), and
  // `sourceMap`. Emitted as a single file-less array entry so an explicit render
  // option overrides a file-local styles.config for every key (the config merge
  // appends it as the override default); left `{}` when the caller set none.
  const outputEntry = {};
  if (opts.collapseNesting !== undefined) {
    outputEntry.collapseNesting = resolveCollapseNesting(opts.collapseNesting);
  }
  if (opts.compress !== undefined) {
    outputEntry.compress = opts.compress;
  }
  const sourceMap = resolveSourceMap(opts);
  if (sourceMap !== undefined) {
    outputEntry.sourceMap = sourceMap;
  }
  const output = Object.keys(outputEntry).length > 0 ? [outputEntry] : {};

  const configOptions = {
    compile: {
      searchPaths: resolveSearchPaths(opts.paths),
      plugins,
      // A linter reports everything, not the first few of each kind.
      ...(opts.verbose || opts.lint) && { verbose: true },
    },
    output,
    language: Object.keys(language).length > 0 ? { less: language } : {},
  };

  return { configOptions, filePath, sourceOptions: resolveSourceOptions(opts) };
}

/**
 * A relative search path is looked up from the working directory, then from the
 * importing file's folder (what the compiler does with a relative one).
 * @param {string|string[]} [paths]
 */
function resolveSearchPaths(paths = []) {
  return [paths].flat().flatMap((dir) => path.isAbsolute(dir) ? [dir] : [path.resolve(dir), dir]);
}

/**
 * The options that add text around the entry source: `banner` and `globalVars`
 * before it, `modifyVars` after it (`prepareLessRootSource` in
 * `@jesscss/plugin-less`). They go in the per-render config, not the cached
 * compiler's, so a new set of variables never makes a new compiler.
 * @param {import('./index.cjs').LessRenderOptions} opts
 * @returns {{ less?: Record<string, unknown> }}
 */
function resolveSourceOptions(opts) {
  const less = {};
  if (opts.banner != null) {
    if (typeof opts.banner !== 'string') {
      throw new TypeError(`banner must be a string; got ${typeof opts.banner}`);
    }
    less.banner = opts.banner;
  }
  for (const key of ['globalVars', 'modifyVars']) {
    const vars = opts[key];
    if (vars == null) continue;
    if (typeof vars !== 'object' || Array.isArray(vars)) {
      throw new TypeError(`${key} must be an object of variable names to values; got ${Array.isArray(vars) ? 'an array' : typeof vars}`);
    }
    for (const [name, value] of Object.entries(vars)) {
      if (typeof value !== 'string' && typeof value !== 'number') {
        throw new TypeError(`${key}.${name} must be a string or a number; got ${value === null ? 'null' : typeof value}`);
      }
    }
    less[key] = vars;
  }
  return Object.keys(less).length > 0 ? { less } : {};
}

/**
 * The compiler's `prepareSource` hook: `banner`/`globalVars` before the entry
 * file, `modifyVars` after it. A diagnostic in the file still reports its
 * position in the file as written; one in the added text says so. With nothing
 * to add, the source is returned as-is so a render without these options parses
 * exactly as before.
 * @param {string} source
 * @param {{ language?: string, activeOptions: Record<string, unknown> }} context
 */
export function prepareEntrySource(source, context) {
  const prepared = prepareLessRootSource(source, context);
  return prepared.sourceOffset === 0 && prepared.source === source ? source : prepared;
}

/**
 * The compiler hooks the Node and browser builds share. The Less plugin is
 * rebuilt from the options resolved for each render (the caller's over a
 * `styles.config`), because it reads the URL options from its constructor.
 */
export function lessCompilerHooks() {
  const resolver = new LessPluginResolver();
  return {
    prepareSource: prepareEntrySource,
    normalizeConfiguredPlugin: (plugin, context) =>
      plugin.name === 'less' ? resolver.normalizeConfiguredPlugin(plugin, context) : plugin,
  };
}

/**
 * Stable compiler cache key for a Jess compiler configured from Less options.
 * @param {object} configOptions Jess compiler config
 * @returns {string}
 */
export function getCompilerCacheKey(configOptions) {
  return stableStringify(configOptions);
}

/**
 * Map Jess render result to Less-style result.
 * @param {import('./options.js').JessRenderResult} result Jess compiler result
 * @param {import('./index.cjs').LessRenderOptions} [options] Original Less options
 * @returns {import('./index.cjs').LessRenderResult}
 */
export function mapRenderResult(result, options) {
  const opts = options || {};
  /** @type {import('./index.cjs').LessRenderResult} */
  const out = {
    // `lint` only reports errors and warnings.
    css: opts.lint ? '' : result.css ?? '',
    imports: result.loadedUrls,
  };

  // Less 4.x returns the source map as `result.map` (a JSON string) when one was
  // requested; forward it so `less.render(src, { sourceMap: true })` behaves the
  // same. The compiler writes the `sourceMappingURL` annotation into `css` itself.
  if (result.map !== undefined && !opts.lint) {
    out.map = result.map;
  }

  // Structured Jess warnings (e.g. selector/parentless-ampersand). Exposed so
  // callers and tests can assert them, mirroring how errors surface.
  if (result.warnings && Array.isArray(result.warnings)) {
    out.warnings = result.warnings;
  }

  return out;
}

/**
 * A warning of `result.warnings` as one line, for a log.
 * @param {{ fix?: string, filePath?: string, line?: number, column?: number }} warning
 */
export function renderWarningMessage(warning) {
  const { fix, filePath, line, column } = warning;
  return [renderErrorMessage(warning), fix, filePath && `(${filePath}${line ? `:${line}:${column}` : ''})`].filter(Boolean).join(' ');
}

export default { createLessOptions, getCompilerCacheKey, lessCompilerHooks, mapRenderResult, prepareEntrySource };

/** What went wrong, then why (`Name not found: "@x" is undefined in this scope.`) and any note, each said once. */
export function renderErrorMessage(diagnostic) {
  const { message = 'Less render failed', reason, note } = diagnostic ?? {};
  // `Import "a" could not be loaded: <why>` already says why.
  const why = message.split(': ').slice(1).join(': ');
  let text = reason && !(why && reason.includes(why)) ? `${message.replace(/\.$/, '')}: ${reason}` : message;
  // `Plugin "a" uses b(), which is not supported`, with a reason that says it again and more.
  if (reason?.startsWith(message.split(',')[0])) text = reason;
  // The stack of a plugin's function stays on `jessErrors`.
  return note && !note.includes('\n    at ') ? `${text.replace(/\.$/, '')}. ${note}` : text;
}
