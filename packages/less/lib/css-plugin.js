import { AbstractPlugin, parserDiagnostic } from '@jesscss/core';

/** Reads the `.css` file a `@compose "x.css"` names. The parser loads with the first one. */
export class CssPlugin extends AbstractPlugin {
  name = 'css';
  supportedExtensions = ['.css'];

  /** @type {typeof import('@jesscss/css-parser').parseRecovering | undefined} */
  #parse;

  /** @returns {Promise<void> | undefined} */
  loadParser() {
    return this.#parse
      ? undefined
      : import('@jesscss/css-parser').then(({ parseRecovering }) => {
        this.#parse = parseRecovering;
      });
  }

  /**
   * @param {string} filePath
   * @param {string} source
   */
  safeParse(filePath, source) {
    /** @param {unknown} error */
    const diagnostic = error => parserDiagnostic({ dialect: 'CSS', error, filePath, source });
    try {
      const { document, recovered } = this.#parse(source);
      return { document, errors: recovered.map(diagnostic), warnings: [] };
    } catch (error) {
      return { errors: [diagnostic(error)], warnings: [] };
    }
  }
}
