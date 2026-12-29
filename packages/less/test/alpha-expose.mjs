/** `js: true` returns the script for a stylesheet's `@expose`d variables, and a bundler can build it with only `less` installed. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

import less from '../lib/index.js';

const EXPOSED = '@use "#less";\n@expose brand;\n@brand: #c00;\n.a { color: @brand; width: @less.lightness(@brand); }\n';

assert.deepEqual(Object.keys(await less.render(EXPOSED)).sort(), ['css', 'imports', 'warnings'], 'no script unless it is asked for');
assert.equal((await less.render('.a { b: c; }', { js: true })).js, undefined, 'no script without `@expose`');

const { css, js } = await less.render(EXPOSED, { js: true });
assert.match(css, /var\(--brand, #c00\)/);
assert.match(js, /export const set = /);
assert.doesNotMatch(js, /@jesscss/, 'imports nothing a project with `less` does not have');

const folder = mkdtempSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'expose-'));
try {
  writeFileSync(path.join(folder, 'theme.js'), js);
  const outfile = path.join(folder, 'out.mjs');
  await build({ entryPoints: [path.join(folder, 'theme.js')], bundle: true, format: 'esm', outfile, logLevel: 'error' });
  const { vars } = await import(pathToFileURL(outfile).href);
  const values = Object.entries(vars({ brand: '#08f' }));
  assert.deepEqual(values[0], ['--brand', '#08f']);
  assert.equal(values[1][1], '50%');
} finally {
  rmSync(folder, { recursive: true, force: true });
}

console.log('alpha-expose: ok');
