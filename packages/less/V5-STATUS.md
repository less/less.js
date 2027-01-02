# Less 5 (alpha) — feature status

Less 5 is a from-scratch compiler (the [Jess](https://github.com/jesscss/jess)
engine) behind the same `less.render(input, options)` / `lessc` interface Less 4
users know. The tables below compare Less 4 with the current Less 5 alpha —
what's implemented, what's still in progress, and what will **intentionally
not** be carried over (with the reason).

> **Status:** alpha, published under the npm `alpha` dist-tag
> (`npm install less@alpha`). APIs and output may still change. This page is kept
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
| `:extend` | ✅ | ✅ | Not yet for a rule whose whole selector list comes from one variable: `@{list} { … }`. |
| Nested-rule output | ➖ | ✅ | Less 4 always flattened; Less 5 **preserves** authored nesting by default. |
| `collapseNesting` (flatten instead) | ➖ | ✅ | `false` (default) / `'native'` (matches nested output) / `'compact'` / `'concat'` (joins selectors as text, as Less 4 did). |
| `@media` query merging | ✅ | ❌ | Less 5 emits nested `@media` instead of rewriting to `@media (a) and (b)`. Browsers have nested `@media` far longer than native *selector* nesting, so nested output is safe — and merging can blow up combinatorially (each nested query multiplies out). |
| Inline JavaScript (backticks) | ✅ | ✅ | Deprecated, with a warning, and removed in a future version. Off unless `javascriptEnabled: true`, and needs `@jesscss/plugin-js` installed next to `less`. It cannot read your files, environment variables or the network. It can load JavaScript from a `node_modules` folder. Use `@use` with a JavaScript module instead. |
| Variable names that start with a digit (`@14px`) | ✅ | ✅ | Deprecated, with a warning, and removed in a future version. |
| A combinator at the end of a selector (`table > { thead {} }`) | ✅ | ✅ | Deprecated, with a warning, and removed in a future version. |
| `@name` in a custom property (`--x: @bg`) | ✅ | ❌ | It is text, as any other value there, with a warning. Write `--x: @{bg}`. |
| IE `progid:` / `filter` hacks | ✅ | ❌ | Removed. |

## Options (`less.render` API)

| Feature | Less 4 | Less 5 | Notes |
| --- | :---: | :---: | --- |
| `math` modes | ✅ | ✅ | `always` / `parens-division` (default) / `parens` (also `strict`, `strict-legacy`). With the default, only the division waits for parentheses, and the math on each side of a `/` is calculated: with `@s: 12px`, `@s*1.2/1.5` is `14.4px / 1.5`. Any other value is an error, as for the other mode options and `rewriteUrls`. |
| `moduleMode` | ➖ | ✅ | `auto` (default) / `modern`. `modern` puts every file in modern mode, where Less functions are imported with `@use`. |
| `unitMode` (formerly `strictUnits`) | ✅ | ✅ | `loose` (as Less 4) / `preserve` (default) / `strict`. |
| `strictMath` / `strictUnits` / `relativeUrls` | ✅ | ✅ | Old names: `true` means `math: 'parens'`, `unitMode: 'strict'` and `rewriteUrls: 'all'`. The first two warn; `relativeUrls` does not, because `less-loader` sets it. An explicit `math`, `unitMode` or `rewriteUrls` wins. |
| `dumpLineNumbers` / `strictImports` / `ieCompat` / `insecure` | ✅ | ✅ | Accepted with a deprecation warning, and no effect. |
| `paths` | ✅ | ✅ | A relative path, like a relative `filename`, is resolved from the working directory; a path is then also looked for beside the importing file. |
| `lint` | ✅ | ✅ | `lessc --lint` also runs Jess's lint rules, on the file and the project's own files it imports. In the API it reports errors and warnings only; `result.css` is empty. |
| `allowRemoteImports` | ➖ | ✅ | The hosts `https` imports may be downloaded from. Needs `@jesscss/plugin-remote-import` installed next to `less`. |
| Options in a `styles.config` file | ➖ | ✅ | An option passed to `less.render` or `lessc` wins over the same setting in the file, including its `compile` modes. |
| `result.imports` | ✅ | ✅ | Absolute paths of the files the render read: imports, modules, `@plugin` scripts, and files of `data-uri()` and `image-size()`. Not the entry file. |
| TypeScript types | ➖ | ✅ | Included, for `import` and `require`. |
| `compress` | ✅ | ✅ | Minified, but not byte-identical to Less 4 `-x` (nesting preserved by default). |
| Source maps (`sourceMap`) | ✅ | ✅ | `lessc` writes `sources` relative to the map. Returns `result.map`; annotation, inline data URI, `outputSourceFiles`, and the `rootpath`/`basepath`/`url` path variants all supported. |
| URL rewriting (`rewriteUrls` / `rootpath` / `urlArgs`) | ✅ | ✅ | Rewrites `url(...)` references. |
| `globalVars` / `modifyVars` / `banner` | ✅ | ✅ | `globalVars` and `banner` go before the entry file, `modifyVars` after it. Error positions count from the file as written; an error inside the added text says so. `lessc` takes them as `--global-var=NAME=VALUE` / `--modify-var=NAME=VALUE`. Supported in Node with no warning. In the browser only the development build has `globalVars` / `modifyVars`, and using them warns (see *Browser build*). |
| `processImports` | ✅ | ✅ | `false` drops Less `@import` rules instead of processing them; a plain CSS import (`.css`) stays as written. |
| `javascriptEnabled` | ✅ | ✅ | Turns on inline JavaScript, which is deprecated. `lessc` takes it as `--js`. |

## Plugins (`@plugin`)

| Feature | Less 4 | Less 5 | Notes |
| --- | :---: | :---: | --- |
| Function plugins (`functions.add`) | ✅ | ✅ | In the `plugins` option, `lessc --plugin`, or `@plugin` (needs `@jesscss/plugin-js` and Deno). |
| npm-package imports | ✅ | ✅ | Native via `@jesscss/plugin-node-modules` (the `less-plugin-npm-import` case). |
| Visitor / tree-visitor ABI, full `less.tree` | ✅ | ❌ | Intentional — the Less 4 tree is not the Less 5 AST; a translation layer isn't worth it. |
| Pre-processors (`addPreProcessor`) | ✅ | ❌ | Change the source before you pass it to Less. |
| Post-processors (`addPostProcessor`) | ✅ | ✅ | In the `plugins` option or `lessc --plugin`, such as `less-plugin-autoprefix`. Nested rules are flattened for them unless `collapseNesting` is set. Use `compress` to minify. |
| File-manager plugins (`pluginManager.addFileManager`) | ✅ | ✅ | In the `plugins` option or `lessc --plugin`; `less.FileManager` is the class they extend. Vite, `less-loader`, `less-plugin-npm-import` and `less-plugin-glob` load imports this way. |
| `@plugin (options)` + `registerPlugin` lifecycle | ✅ | ❌ | Deprecated Less 4 lifecycle; not built. |

## Imports, CLI & tooling

| Feature | Less 4 | Less 5 | Notes |
| --- | :---: | :---: | --- |
| Sibling / relative `@import` | ✅ | ✅ | |
| Remote (`http(s)`) imports | ✅ | ✅ | Off by default; `https` only, from the hosts in `allowRemoteImports`. |
| `@compose` stylesheet modules | ➖ | ✅ | Isolated, non-transitive modules with inferred or explicit namespaces, `as *`, and per-edge `with` or shared `set` configuration. See the [canonical Modules and Imports source](https://github.com/jesscss/jess/blob/dev/packages/docs/docs-content/docs/shared/02-Language/14-modules-and-imports.mdx). |
| `@use` functions and data | ➖ | ✅ | `@use "#less";` imports Less's functions as `@less.name()`, and a JSON file becomes a map. JavaScript modules need `@jesscss/plugin-js` and Deno. A file with `@use`, `@compose` or `@expose` is in modern mode, where Less functions must be imported. Less has no `as` for `@use` and no `@from`. |
| Changing variables in the browser (`@expose`) | ➖ | ✅ | The page gets plain CSS and a small generated `set()`, with no parser or compiler. `vite-plugin-jess` and `rollup-plugin-jess` add it. For another bundler, `less.render(source, { js: true })` returns it as `js`. `lessc` does not write it. |
| Development browser build (`window.less`) | ✅ | ✅ | **Development only.** `dist/less-browser-dev.js` (the unpkg / jsDelivr default) compiles the page's Less `<link>`s and `<style>`s, shows errors in the page, and has `less.watch()`, `less.refresh()`, `less.modifyVars()` and `less.render()`. Options come from `window.less = { … }` and `data-` attributes. `modifyVars` / `globalVars` warn once per page that they work only in this build. Not carried over: `@plugin` in a page's stylesheet (use `plugins` or `functions`). `@import` and `@compose` fetch files from the page's server; a web address, a JSON or JavaScript file and an npm package cannot be loaded. Production compiles ahead of time and uses `@expose` for values that change at runtime. Any other browser resolution of `less` (a bundler or a DOM test environment) throws on call. |
| `lessc` CLI (compile) | ✅ | ✅ | Compiles files. |
| `lessc` CLI **flags** for the newer options | ✅ | ✅ | `--compress`/`-x`, `--source-map[=file]` (+ `--source-map-inline` / `-include-source` / `-rootpath` / `-basepath` / `-url`), `--rewrite-urls` / `--rootpath` / `--url-args`, `--math`, `--unit-mode`, `--module-mode`, `--global-var` / `--modify-var`, `--lint`, `--plugin=NAME[=OPTIONS]` (plugins that add functions or file managers) and `--allow-remote-imports` are all wired, with the short forms `-m=`, `-ru=`, `-rp=`, `-sm=`, `-su=`, `-l`. `lessc --help` lists every flag. |
| `lessc -M` / `--depends` | ✅ | ✅ | Prints a makefile rule for the CSS file, listing the imported files. |
| Diagnostics (`file:line:column` + excerpt) | ➖ | ✅ | Precise diagnostics, not raw parser offsets. |

---

*Found a row that contradicts actual behavior? Please open an issue — a drift
between this page and the compiler is a bug.*
