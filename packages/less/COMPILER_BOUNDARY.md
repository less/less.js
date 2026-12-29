# Compiler Boundary

`packages/less` does not depend on the batteries-included `jess` package.

The shared render engine lives in `@jesscss/compiler`. The Less package imports
that generic `Compiler`, supplies the Less plugin through `compile.plugins`, and
supplies resolver support with `@jesscss/plugin-node-modules`.

The boundary is:

- `@jesscss/compiler`: generic config, parse, render, diagnostics, plugin
  lifecycle, and result APIs for any stylesheet language plugin.
- `@jesscss/plugin-less`: Less parser/evaluator defaults, Less-specific
  behavior, and the caller's Less 4 plugins: the functions they add and the file
  managers that load imports.
- `@jesscss/plugin-less-compat`: the bridge that `@jesscss/plugin-less` runs those
  plugins with, and the `FileManager` class they extend.
- `less`: Less public API, `lessc`, option mapping, result/error mapping, and
  the Less-only plugin stack.
- `jess`: batteries-included Jess product package and CLI.

Release checks should prove `less` resolves `@jesscss/compiler` from the
registry package and does not install `jess` as a dependency.
