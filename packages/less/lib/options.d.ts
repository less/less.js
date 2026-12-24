/**
 * Options mapping between Less render options and Jess compiler config.
 */
import type { LessDiagnostic, LessRenderOptions, LessRenderResult } from './index.cjs';

export interface JessRenderResult {
  css?: string;
  map?: string;
  /** The files the imports read, without the entry file. */
  loadedUrls: string[];
  warnings?: LessDiagnostic[];
}

export function createLessOptions(options?: LessRenderOptions): {
  configOptions: object;
  filePath?: string;
  /** `banner`, `globalVars` and `modifyVars`, as the per-render `language` config. */
  sourceOptions: { less?: Record<string, unknown> };
};

export function lessCompilerHooks(): {
  prepareSource: typeof prepareEntrySource;
  normalizeConfiguredPlugin(plugin: object, context: object): object;
};

export function prepareEntrySource(
  source: string,
  context: { language?: string; activeOptions: Record<string, unknown> }
): string | { source: string; sourceOffset: number };

export function getCompilerCacheKey(configOptions: object): string;

export function mapRenderResult(
  result: JessRenderResult,
  options?: LessRenderOptions
): LessRenderResult;

export function renderErrorMessage(diagnostic?: LessDiagnostic): string;
