/**
 * Less.js v5 — powered by Jess
 *
 * This module provides a Less-compatible API backed by the Jess compiler.
 * It supports the same `less.render()` interface that Less 4.x users expect,
 * while delegating all parsing, evaluation, and output to Jess with the
 * `@jesscss/plugin-less` plugin.
 *
 * @module less
 */

import { readFileSync } from 'node:fs';
import { access } from 'node:fs/promises';
import path from 'node:path';
import { Compiler } from '@jesscss/compiler';
// ponytail: a namespace, so this file still loads with a Jess that has no
// `LessFileManager`. Make it a named import when the pinned Jess has it.
import * as lessCompat from '@jesscss/plugin-less-compat';
import { LessCompiler } from './less-compiler.js';
import { createLessOptions, getCompilerCacheKey, mapRenderResult, renderErrorMessage } from './options.js';
import { version } from './version.js';
import { logger } from './logger.js';
import { lesscHelper } from './lessc-helper.js';

const compilerCache = new Map();
const lessVersion = version.array;
const FileManager = lessCompat.LessFileManager;

function normalizeDiagnosticLines(lines, lineNumber, filePath) {
  if (Array.isArray(lines)) {
    return lines.map((line) => typeof line === 'string' ? line : String(line));
  }
  if (lines && typeof lines === 'object') {
    const current = Number(lineNumber) || 1;
    return [current - 1, current, current + 1]
      .filter((line) => line > 0 && Object.prototype.hasOwnProperty.call(lines, line))
      .map((line) => {
        const value = lines[line];
        return typeof value === 'string' ? value : String(value);
      });
  }
  if (typeof filePath === 'string') {
    try {
      const sourceLines = readFileSync(filePath, 'utf8').split(/\r?\n/);
      const current = Number(lineNumber) || 1;
      return [current - 1, current, current + 1]
        .filter((line) => line > 0 && line <= sourceLines.length)
        .map((line) => sourceLines[line - 1]);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function createRenderErrorFromJessDiagnostic(result, filePath) {
  const errors = result?.errors || [];
  const diagnostic = errors[0];
  // A position in text the compiler added (banner/globalVars/modifyVars) is
  // counted in the prepared text, not the file; the message says so, so a tool
  // that shows only message + filename:line does not point into the file.
  const { message, stack } = new Error(renderErrorMessage(diagnostic));
  // Not a native Error: `postMessage` copies only the message and stack of one,
  // so a build tool that compiles in a worker would lose the position.
  const error = Object.assign(Object.create(Error.prototype), { message, stack });

  error.fix = diagnostic?.fix;
  error.type = diagnostic?.phase || 'Syntax';
  error.filename = diagnostic?.filePath || filePath;
  error.line = diagnostic?.line || 1;
  error.column = diagnostic?.column || 1;
  error.extract = normalizeDiagnosticLines(diagnostic?.lines, error.line, error.filename);
  error.jessErrors = errors;
  error.jessWarnings = result?.warnings || [];

  return error;
}

/**
 * @param {object} configOptions
 */
function getCompiler(configOptions) {
  const cacheKey = getCompilerCacheKey(configOptions);
  let compiler = compilerCache.get(cacheKey);
  if (!compiler) {
    compiler = new LessCompiler(configOptions);
    compilerCache.set(cacheKey, compiler);
  }
  return compiler;
}

/**
 * Render Less source to CSS.
 *
 * @param {string} input - Less source string
 * @param {import('./index.cjs').LessRenderOptions} [options={}]
 * @param {Function} [callback] - Optional Node-style callback(err, result)
 * @returns {Promise<import('./index.cjs').LessRenderResult>}
 */
function render(input, options = {}, callback) {
  if (typeof options === 'function') {
    callback = options;
    options = {};
  }
  const promise = (async () => {
    const { configOptions, filePath, sourceOptions } = createLessOptions(options);
    const compiler = getCompiler(configOptions);

    const result = await compiler.renderToResult(
      { source: input, filePath, language: 'less', extension: '.less' },
      { ...configOptions, language: sourceOptions, suppressWarnings: true }
    );

    if (result.errors?.length) {
      throw createRenderErrorFromJessDiagnostic(result, filePath);
    }

    return mapRenderResult(result, options);
  })();

  if (callback) {
    promise.then(
      result => callback(null, result),
      err => callback(err)
    );
  }
  return promise;
}

/**
 * Render a Less file to CSS.
 *
 * @param {string} file - Absolute path, or relative to the working directory
 * @param {import('./index.cjs').LessRenderOptions} [options={}]
 * @returns {Promise<import('./index.cjs').LessRenderResult>}
 */
async function renderFile(file, options = {}) {
  const filePath = path.resolve(file);
  await access(filePath); // a missing entry rejects with ENOENT, not as a missing import
  const { configOptions, sourceOptions } = createLessOptions(options);
  const compiler = getCompiler(configOptions);

  const result = await compiler.renderToResult(filePath, { ...configOptions, language: sourceOptions, suppressWarnings: true });
  if (result.errors?.length) {
    throw createRenderErrorFromJessDiagnostic(result, filePath);
  }
  return mapRenderResult(result, { ...options, filename: filePath });
}

/**
 * COMPAT GAP (v5): the Less 4.x `less.functions` (custom-function registry via
 * `less.functions.functionRegistry.add/addMultiple`) and `less.tree` (node
 * constructors) are intentionally NOT present on the Jess-backed build. Jess
 * registers custom functions with `defineFunction(name, fn, opts)` supplied
 * through the compiler config/plugins, and its values are Jess nodes, not
 * `less.tree.*`. Providing these as throwing stubs would break feature-detection
 * (`if (less.functions)`), so they are left absent until a real compat surface
 * (registry -> defineFunction bridge + tree-node shims) is built. Tracked for
 * the broader Less-runner/API-parity work; see also test/less-test.js guards.
 *
 * @type {import('./index.cjs').LessStatic}
 */
const less = {
  version: lessVersion,
  render,
  renderFile,
  logger,
  lesscHelper,
  Compiler,
  FileManager,
};

export default less;
export { render, renderFile, logger, lesscHelper, Compiler, FileManager, lessVersion as version };
