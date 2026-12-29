/**
 * Browser stub for `module` / `node:module`: a `require` that has only the module
 * `@use "#less"` names, bundled here. Anything else would need `node_modules`.
 */
import * as lessFunctions from '@jesscss/fns/less';

const LESS_FUNCTIONS = '/@jesscss/fns/less.js';

/** @param {string} file */
export const isBundled = (file) => file === LESS_FUNCTIONS;

/** @param {string} id */
function unsupported(id) {
  throw new Error(`The browser build of Less cannot load "${id}": it has no Node modules or JavaScript files. Use the Node build (\`less\`).`);
}

export function createRequire() {
  return Object.assign((id) => isBundled(id) ? lessFunctions : unsupported(id), {
    resolve: (id) => id === '@jesscss/fns/less' ? LESS_FUNCTIONS : unsupported(id)
  });
}

export default { createRequire };
