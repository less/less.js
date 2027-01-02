/**
 * Types for `require('less')`; `index.d.ts` gives the same ones to `import`.
 */

export interface LessRenderOptions {
  /** The entry file's path. A relative one is resolved from the working directory. */
  filename?: string;
  /** Folders to look for imports in. A relative one is resolved from the working directory. */
  paths?: string | string[];
  /** Less plugins that add functions or file managers. A visitor or processor plugin is refused. */
  plugins?: unknown[];
  /** When math is computed. The default is `'parens-division'`. */
  math?: 0 | 1 | 2 | 3 | 'always' | 'parens-division' | 'parens' | 'strict' | 'strict-legacy';
  /** How math handles units. The default is `'preserve'`. */
  unitMode?: 'preserve' | 'strict' | 'loose';
  /**
   * How to flatten authored nesting. Less 5 keeps it by default (`false`).
   * `'native'` flattens as CSS nesting does, wrapping a parent list in `:is()`;
   * `'compact'` also folds descendant selectors into one `:is()`; `'concat'` joins
   * selectors as text, as Less 4 did. `true` is a deprecated alias for `'native'`.
   */
  collapseNesting?: boolean | 'native' | 'compact' | 'concat';
  /**
   * Whether Less functions need importing: `'auto'` (default) decides per file,
   * `'modern'` puts every file in modern mode (`@use "#less"`).
   */
  moduleMode?: 'auto' | 'modern';
  /**
   * Run inline JavaScript in backticks. Off by default, and needs `@jesscss/plugin-js`.
   * @deprecated Load a JavaScript module with `@use` instead.
   */
  javascriptEnabled?: boolean;
  /** Never run a script: a JavaScript file in `@use`, `@plugin` or inline JavaScript is an error. */
  disableScriptModules?: boolean;
  /** @deprecated Use `disableScriptModules`. */
  disablePluginRule?: boolean;
  /** Minified output. */
  compress?: boolean;
  /** Report errors and warnings only: `css` is empty. */
  lint?: boolean;
  /** A path put before every relative `url(...)` and every import left in the CSS. */
  rootpath?: string;
  /** Rewrite relative `url(...)`s in imported files. The default is `'off'`. */
  rewriteUrls?: boolean | 'all' | 'local' | 'off';
  /** A query string added to every `url(...)` that is not a `data:` URL. */
  urlArgs?: string;
  /** Hosts to download `https` imports from. Needs `@jesscss/plugin-remote-import`. */
  allowRemoteImports?: string[];
  /**
   * Make a source map, returned as `result.map`. The object form (or the flat
   * `sourceMap*` options) configures it.
   */
  sourceMap?: boolean | LessSourceMapOptions;
  sourceMapURL?: string;
  sourceMapFilename?: string;
  sourceMapFullFilename?: string;
  sourceMapRootpath?: string;
  sourceMapBasepath?: string;
  sourceMapFileInline?: boolean;
  sourceMapOutputFilename?: string;
  outputSourceFiles?: boolean;
  disableSourcemapAnnotation?: boolean;
  /**
   * Also return `result.js`, the script that sets the stylesheet's `@expose`d
   * variables in the page. The default is `false`.
   */
  js?: boolean;
  /** `false` drops Less `@import` rules instead of processing them; a plain CSS import stays. */
  processImports?: boolean;
  /** Text written before the entry file. */
  banner?: string;
  /** Variables declared before the entry file, so the file can read and override them. */
  globalVars?: Record<string, string | number>;
  /** Variables declared after the entry file, so they override the file's own. */
  modifyVars?: Record<string, string | number>;
  /** @deprecated Use `math: 'parens'`. */
  strictMath?: boolean;
  /** @deprecated Use `unitMode: 'strict'`. */
  strictUnits?: boolean;
  /** @deprecated Use `rewriteUrls: 'all'`. */
  relativeUrls?: boolean;
  /** @deprecated No effect. Use `sourceMap`. */
  dumpLineNumbers?: 'comments' | 'mediaquery' | 'all';
  /** @deprecated No effect. */
  strictImports?: boolean;
  /** @deprecated No effect. */
  ieCompat?: boolean;
  /** @deprecated No effect. */
  insecure?: boolean;
}

export interface LessSourceMapOptions {
  /** The URL written in the `sourceMappingURL` comment. */
  sourceMapURL?: string;
  sourceMapFilename?: string;
  sourceMapFullFilename?: string;
  /** Put before every source path in the map. */
  sourceMapRootpath?: string;
  /** Removed from the front of every source path. The default is the entry file's folder. */
  sourceMapBasepath?: string;
  /** Put the map in the CSS as a `data:` URL. */
  sourceMapFileInline?: boolean;
  sourceMapOutputFilename?: string;
  /** Put the source files' text in the map. */
  outputSourceFiles?: boolean;
  disableSourcemapAnnotation?: boolean;
}

/** One error or warning from the compiler. */
export interface LessDiagnostic {
  code: string;
  phase: string;
  message: string;
  reason?: string;
  fix?: string;
  note?: string;
  filePath?: string;
  line: number;
  column: number;
}

export interface LessRenderResult {
  css: string;
  /** The source map as JSON text, when `sourceMap` is set. */
  map?: string;
  /**
   * A JavaScript module that exports `set()` and `vars()`, when `js` is set and the
   * stylesheet uses `@expose`. It has imports, so a bundler has to build it.
   */
  js?: string;
  /** Absolute paths of the files the render read: imports, modules, `@plugin` scripts, and files of `data-uri()` and `image-size()`. Not the entry file. */
  imports: string[];
  warnings?: LessDiagnostic[];
}

/** What `render` and `renderFile` reject with when a stylesheet has an error. */
export interface LessError extends Error {
  /** The phase that failed, such as `parse` or `eval`. */
  type: string;
  filename?: string;
  line: number;
  column: number;
  /** The source lines around the error. */
  extract?: string[];
  fix?: string;
  jessErrors: LessDiagnostic[];
  jessWarnings: LessDiagnostic[];
  /** The files that were loaded before the error. */
  imports: string[];
}

export type LessRenderCallback = (error: LessError | null, result?: LessRenderResult) => void;

export interface LessLogListener {
  error?(message: string): void;
  /** `warning` is the entry of `result.warnings` the message is the text of, for a warning about the stylesheet. */
  warn?(message: string, warning?: object): void;
  info?(message: string): void;
  debug?(message: string): void;
}

export interface LessLogger {
  error(message: string): void;
  warn(message: string, warning?: object): void;
  info(message: string): void;
  debug(message: string): void;
  addListener(listener: LessLogListener): void;
  removeListener(listener: LessLogListener): void;
}

/** What a file manager is told about an import. */
export interface LessLoadFileOptions {
  /** The folders to look for imports in. */
  paths?: readonly string[];
  /** The extension a name without one gets: `.less`. */
  ext?: string;
}

/** The file a file manager found. `filename` is also where the file's own imports start. */
export interface LessLoadedFile {
  filename: string;
  contents: unknown;
}

/**
 * Reads an imported file: from the importing folder, then from the `paths`. A
 * plugin extends it to load imports in its own way, and adds the result with
 * `pluginManager.addFileManager()`.
 */
export class FileManager {
  /** Whether to load this import. `filename` is as written; `currentDirectory` ends in a slash. */
  supports(filename: string, currentDirectory: string, options: LessLoadFileOptions, environment: object): boolean;
  /** Rejects when there is no such file; Less then looks for it itself. */
  loadFile(filename: string, currentDirectory: string, options?: LessLoadFileOptions, environment?: object): Promise<LessLoadedFile>;
  isPathAbsolute(filename: string): boolean;
  /** `path` with `ext` added, unless it already ends in an extension or has a query. */
  tryAppendExtension(path: string, ext: string): string;
}

export interface LessStatic {
  /** `[major, minor, patch]` */
  version: number[];
  render(input: string, callback: LessRenderCallback): Promise<LessRenderResult>;
  render(input: string, options?: LessRenderOptions, callback?: LessRenderCallback): Promise<LessRenderResult>;
  /** `file` is absolute, or relative to the working directory. */
  renderFile(file: string, options?: LessRenderOptions): Promise<LessRenderResult>;
  logger: LessLogger;
  lesscHelper: { stylize(text: string, style: string): string; printUsage(): void };
  /** The Jess compiler class; its types are in `@jesscss/compiler`. */
  Compiler: new (...args: never[]) => unknown;
  FileManager: typeof FileManager;
}

export const version: LessStatic['version'];
export const render: LessStatic['render'];
export const renderFile: LessStatic['renderFile'];
export const logger: LessStatic['logger'];
export const lesscHelper: LessStatic['lesscHelper'];
export const Compiler: LessStatic['Compiler'];

declare const less: LessStatic;
export default less;
