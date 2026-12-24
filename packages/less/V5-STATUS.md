# Less 5 (beta) — feature status

Less 5 is a from-scratch compiler (the [Jess](https://github.com/jesscss/jess)
engine) behind the same `less.render(input, options)` / `lessc` interface Less 4
users know. The tables below compare Less 4 with the current Less 5 beta —
what's implemented, what's still in progress, and what will **intentionally
not** be carried over (with the reason).

> **Status:** beta, published under the npm `beta` dist-tag
> (`npm install less@beta`). APIs and output may still change. This page is kept
> honest by the `packages/less` test suite — if a row here drifts from
> actual behavior, the suite fails.

The headline change: **Less 5 preserves your authored nesting by default** (it
emits nested CSS) instead of always flattening. Opt into flattened output with
`collapseNesting`.

**Legend:** ✅ supported · ⏳ in progress · ❌ not supported (by design) · ➖ not applicable

## Language & output

| Feature | Less 4 | Less 5 | Notes |
| --- | :---: | :---: | --- |
| Variables, mixins (guards, named args), operations, functions | ✅ | ✅ | The Less builtin function library is ported. |
| `:extend` | ✅ | ✅ | |
| Nested-rule output | ➖ | ✅ | Less 4 always flattened; Less 5 **preserves** authored nesting by default. |
| `collapseNesting` (flatten instead) | ➖ | ✅ | `false` (default) / `'native'` (specificity-faithful) / `'compact'`. |
| `@media` query merging | ✅ | ❌ | Less 5 emits nested `@media` instead of rewriting to `@media (a) and (b)`. Browsers have nested `@media` far longer than native *selector* nesting, so nested output is safe — and merging can blow up combinatorially (each nested query multiplies out). |
| Inline JavaScript (backticks) | ✅ | ❌ | Removed. Script modules are the planned replacement for computed values; they are tracked separately from stylesheet composition below. |
| IE `progid:` / `filter` hacks | ✅ | ❌ | Removed. |

## Options (`less.render` API)

| Feature | Less 4 | Less 5 | Notes |
| --- | :---: | :---: | --- |
| `math` modes | ✅ | ✅ | `always` / `parens-division` (default) / `parens`. |
| `moduleMode` | ➖ | ✅ | `auto` (default) / `modern`. `modern` puts every file in modern mode, where Less functions are imported with `@use`. |
| `unitMode` (formerly `strictUnits`) | ✅ | ✅ | `loose` / `preserve` (default) / `strict`. |
| `compress` | ✅ | ✅ | Minified, but not byte-identical to Less 4 `-x` (nesting preserved by default). |
| Source maps (`sourceMap`) | ✅ | ✅ | Returns `result.map`; annotation, inline data URI, `outputSourceFiles`, and the `rootpath`/`basepath`/`url` path variants all supported. |
| URL rewriting (`rewriteUrls` / `rootpath` / `urlArgs`) | ✅ | ✅ | Rewrites `url(...)` references. |
| `globalVars` / `modifyVars` / `banner` | ✅ | ✅ | `globalVars` and `banner` go before the entry file, `modifyVars` after it. Error positions count from the file as written; an error inside the added text says so. `lessc` takes them as `--global-var=NAME=VALUE` / `--modify-var=NAME=VALUE`. Supported in Node with no warning. In the browser only the development build has `globalVars` / `modifyVars`, and using them warns (see *Browser build*). |
| `processImports` | ✅ | ✅ | `false` drops Less `@import` rules instead of processing them; a plain CSS import (`.css`) stays as written. |
| `javascriptEnabled` | ✅ | ❌ | JavaScript evaluation is not supported. |

## Plugins (`@plugin`)

| Feature | Less 4 | Less 5 | Notes |
| --- | :---: | :---: | --- |
| Function plugins (`functions.add`) | ✅ | ✅ | Via the opt-in `@jesscss/plugin-less-compat` layer — the common `@plugin` shape. |
| npm-package imports | ✅ | ✅ | Native via `@jesscss/plugin-node-modules` (the `less-plugin-npm-import` case). |
| Visitor / tree-visitor ABI, full `less.tree` | ✅ | ❌ | Intentional — the Less 4 tree is not the Less 5 AST; a translation layer isn't worth it. |
| Pre-/post-processor hooks | ✅ | ❌ | Run PostCSS after Less; minification is native via `compress`. |
| File-manager hooks | ✅ | ❌ | The common case (npm import) is covered natively. |
| `@plugin (options)` + `registerPlugin` lifecycle | ✅ | ❌ | Deprecated Less 4 lifecycle; not built. |

## Imports, CLI & tooling

| Feature | Less 4 | Less 5 | Notes |
| --- | :---: | :---: | --- |
| Sibling / relative `@import` | ✅ | ✅ | |
| Remote (`http(s)`) imports | ✅ | ⏳ | Gated behind an explicit network policy; not on by default. |
| `@compose` stylesheet modules | ➖ | ✅ | Isolated, non-transitive modules with inferred or explicit namespaces, `as *`, and per-edge `with` or shared `set` configuration. See the [canonical Modules and Imports source](https://github.com/jesscss/jess/blob/dev/packages/docs/docs-content/docs/shared/02-Language/14-modules-and-imports.mdx). |
| `@use` functions and data | ➖ | ✅ | `@use "#less";` imports Less's functions as `@less.name()`, and a JSON file becomes a map. JavaScript modules need `@jesscss/plugin-js` and Deno. A file with `@use`, `@compose` or `@expose` is in modern mode, where Less functions must be imported. Less has no `as` for `@use` and no `@from`. |
| Changing variables in the browser (`@expose`) | ➖ | ✅ | The page gets plain CSS and a small generated `set()`, with no parser or compiler. Needs `vite-plugin-jess` or `rollup-plugin-jess`; without one, set the custom property yourself. |
| Development browser build (`window.less`) | ✅ | ✅ | **Development only**, a subset of the Less 4 browser API. `dist/less-browser-dev.js` (the unpkg / jsDelivr default) compiles the page's `<link rel="stylesheet/less">` / `<style type="text/less">` sheets (keeping `media`; a linked sheet's relative `url()`s resolve against the sheet unless `rootpath` is set in `window.less`, which then applies to every sheet, and `rewriteUrls: 'local'` rebases only `./` and `../` paths), reads options from `window.less = { … }`, and has `less.render()`, `less.refresh()` and `less.modifyVars()`. The `modifyVars` / `globalVars` options and `less.modifyVars()` warn once per page that they work only in this development build. Not carried over: `text/x-less`, `rel="stylesheet" type="text/less"`, `modifyVars()` adding to earlier calls (it replaces them), and `@import` inside page sheets. Production compiles ahead of time and uses `@expose` for values that change at runtime. Any other browser resolution of `less` (a bundler or a DOM test environment) throws on call. |
| `lessc` CLI (compile) | ✅ | ✅ | Compiles files. |
| `lessc` CLI **flags** for the newer options | ✅ | ✅ | `--compress`/`-x`, `--source-map[=file]` (+ `--source-map-inline` / `-include-source` / `-rootpath` / `-basepath` / `-url`), `--rewrite-urls` / `--rootpath` / `--url-args`, `--math`, `--global-var` / `--modify-var` are all wired. |
| Diagnostics (`file:line:column` + excerpt) | ➖ | ✅ | Precise diagnostics, not raw parser offsets. |

---

*Found a row that contradicts actual behavior? Please open an issue — a drift
between this page and the compiler is a bug.*
