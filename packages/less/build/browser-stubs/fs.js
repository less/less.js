/**
 * Browser stub for `fs` / `node:fs` / `fs/promises`: a disk with no files.
 *
 * An `@import` is fetched (lib/browser-dev.js) and never reads the disk. What
 * else looks for a file (config discovery, `data-uri()`) finds none, and a read
 * of a named file says why.
 */
import { isBundled } from './module.js';

function unsupported() {
  throw new Error(
    'The browser build of Less cannot read files from disk. '
    + 'Use the Node build (`less`) for functions that read files.'
  );
}

export const existsSync = () => false;
export const statSync = (file) => isBundled(file) ? { isDirectory: () => false } : undefined;
export const lstatSync = statSync;
export const realpathSync = (file) => file;
export const readFile = async () => unsupported();
export const readFileSync = unsupported;

// Any other `fs` member throws the same error, so the surface is not enumerated.
const fs = new Proxy({ existsSync, statSync, lstatSync, realpathSync, readFile, readFileSync }, {
  get: (known, name) => known[name] ?? unsupported
});

export const promises = fs;
export default fs;
