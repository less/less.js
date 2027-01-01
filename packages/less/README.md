<p align="center"><img src="http://lesscss.org/public/img/less_logo.png" width="264" height="117" alt="Less.js logo"></p>

<p align="center">
    <a href="https://github.com/less/less.js/actions?query=branch%3Amaster"><img src="https://github.com/less/less.js/actions/workflows/ci.yml/badge.svg?branch=master" alt="Github Actions CI"/></a>
    <a href="https://www.npmtrends.com/less"><img src="https://img.shields.io/npm/dm/less.svg?sanitize=true" alt="Downloads"></a>
    <a href="https://www.npmjs.com/package/less"><img src="https://img.shields.io/npm/v/less.svg?sanitize=true" alt="npm version" /></a>
</p>

# Less.js

> The dynamic stylesheet language. [lesscss.org](http://lesscss.org)

> [!IMPORTANT]
> This package README is for the Less 5 alpha. Less 5 is a new compiler, built
> on Jess, and is not yet a drop-in replacement for Less 4.x.
> It covers Node.js `less.render()`, `less.renderFile()`, and `lessc`, plus
> variables, arithmetic, mixins, imports, and nested-rule output. Source maps,
> URL rewriting, and `compress` now work through the `less.render()` API; the
> legacy plugin hooks are intentionally not carried over, apart from plugins that
> add functions or load imports. See the
> **[Less 5 feature status](V5-STATUS.md)** for the full list of what is
> implemented, in progress, and intentionally not.

Less extends CSS with variables, mixins, functions, nesting, and more — then compiles to standard CSS. Write cleaner stylesheets with less code.

```less
@primary: #4a90d9;

.button {
  color: @primary;
  &:hover {
    color: darken(@primary, 10%);
  }
}
```

## Install

```sh
npm install less@alpha
```

Vite and `less-loader` do not list Less 5 in their peer dependencies yet, so npm
stops with `ERESOLVE` when it installs them together. Tell npm to use your version
in `package.json`:

```json
{
  "overrides": {
    "vite": { "less": "$less" },
    "less-loader": { "less": "$less" }
  }
}
```

## Usage

### Node.js

Less 5 requires Node.js `^20.19.0 || >=22.12.0`.

```js
import less from 'less';

const output = await less.render('.class { width: (1 + 1) }');
console.log(output.css);
```

### Command Line

```sh
npx lessc styles.less styles.css
```

### Browser

Less 5 compiles at build time. Nothing is parsed or compiled in the browser in
production.

To change a variable while the page runs, name it in `@expose`. It becomes a CSS
custom property, and `vite-plugin-jess` or `rollup-plugin-jess` gives you a small
`set()` function for it (about 0.4 KB when CSS can do the calculations):

```less
@use "#less";
@expose brand;
@brand: #c00;
.button { color: @brand; border-color: @less.darken(@brand, 10%); }
```

```js
import { set } from './theme.less';
set({ brand: '#08f' });
```

For another bundler, ask `less.render()` for that script. It is a JavaScript module
that exports `set()`, and imports parts of `less`, so the bundler has to build it:

```js
const { css, js } = await less.render(source, { filename, js: true });
```

#### Development build

For development, the package ships a browser build, `dist/less-browser-dev.js`
(also what the unpkg / jsDelivr URL for `less` serves). It defines `window.less`
with the Less 4 browser API:

- it compiles the page's `<link rel="stylesheet/less" href="…">` and
  `<style type="text/less">` sheets once the DOM is ready, and injects the CSS
  as a `<style>` next to each one, keeping the sheet's `media`. A linked
  sheet's relative `url()`s resolve against the sheet, unless `rootpath` is set
  in `window.less` (then it applies to every sheet); `rewriteUrls: 'local'`
  rebases only `./` and `../` paths;
- the page stays hidden until its CSS is in, unless `async: true`;
- an error shows in the page with its file, line and source, until it is fixed.
  `errorReporting` can be `'console'` or a function instead;
- options come from a plain `window.less = { … }` object set before the script,
  and from `data-` attributes of the script tag and of each `<link>`:
  `data-global-vars='{"brand": "#c00"}'`;
- `less.watch()`, or `#!watch` at the end of the page's address, recompiles when a
  Less file or one it imports changes. `less.unwatch()` stops it, and `poll` sets
  how often it checks, in milliseconds;
- `functions`, `plugins` and `window.LESS_PLUGINS` add functions, which can return
  `new less.tree.Dimension(1, 'px')` and the other nodes of `less.tree`;
- `onReady: false` compiles nothing until the page calls `less.refresh()`;
- `less.render(input, options?, callback?)` compiles a string;
- `less.modifyVars(vars)` (and `less.refresh()`) recompile the page's sheets,
  replacing their CSS. A call before the DOM is ready applies to the first
  compile.

The `modifyVars` and `globalVars` options, and `less.modifyVars()`, work only in
this development build, not in production: using any of them warns once per
page. For values that change at runtime, use `@expose`.

Not carried over from the Less 4 browser build: `@plugin` in a page's stylesheet. Use
`plugins` or `functions`.

`@import` and `@compose` fetch the file from the server, relative to the sheet
they are written in. A web address, a JSON or JavaScript file and an npm package
cannot be loaded there.

```html
<link rel="stylesheet/less" href="styles.less">
<script src="https://unpkg.com/less@alpha"></script>
```

Any other browser use of `less` (a bundler resolving `import less from 'less'`
for the web, or a test runner with a DOM environment) gets a module whose
functions throw, saying so.

## Why Less?

- **Variables** — define reusable values once
- **Mixins** — reuse groups of declarations across rulesets
- **Nesting** — mirror HTML structure in your stylesheets
- **Functions** — transform colors, manipulate strings, do math
- **Imports** — split stylesheets into manageable pieces
- **Extend** — reduce output size by combining selectors

## Documentation

Full documentation, usage guides, and configuration options at **[lesscss.org](http://lesscss.org)**.

## Contributing

Less.js is open source. [Report bugs](https://github.com/less/less.js/issues), submit pull requests, or help improve the [documentation](https://github.com/less/less-docs).

See [CONTRIBUTING.md](https://github.com/less/less.js/blob/master/CONTRIBUTING.md) for development setup.

## License

Copyright (c) 2009-2025 [Alexis Sellier](http://cloudhead.io) & The Core Less Team
Licensed under the [Apache License](https://github.com/less/less.js/blob/master/LICENSE).
