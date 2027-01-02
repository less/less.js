// @ts-check
/** @import { EvalContext, CSSOutput } from './node.js' */
import Node from './node.js';
import Operation from './operation.js';
import Dimension from './dimension.js';
import Keyword from './keyword.js';
import Quoted from './quoted.js';

class Negative extends Node {
    get type() { return 'Negative'; }

    /** @param {Node} node */
    constructor(node) {
        super();
        this.value = node;
    }

    /**
     * @param {EvalContext} context
     * @param {CSSOutput} output
     */
    genCSS(context, output) {
        output.add('-');
        /** @type {Node} */ (this.value).genCSS(context, output);
    }

    /**
     * @param {EvalContext} context
     * @returns {Node}
     */
    eval(context) {
        if (context.isMathOn('*')) {
            return (new Operation('*', [new Dimension(-1), /** @type {Node} */ (this.value)], false)).eval(context);
        }
        const value = /** @type {Node} */ (this.value).eval(context);

        // A sign is not math: `-` in front of `-1px` is `1px`, where `--1px` is not valid CSS.
        if (value instanceof Dimension && /** @type {number} */ (value.value) < 0) {
            return new Dimension(-(/** @type {number} */ (value.value)), value.unit);
        }
        if (value instanceof Negative && (value.value instanceof Dimension || value.value instanceof Keyword)) {
            return value.value;
        }

        // As when math is on: a word or a string has no negative. An escaped string is written as it is,
        // and `-infinity` is CSS's own word in calc(), where `-pi` and `-e` are not.
        if ((value instanceof Keyword && !/^infinity$/i.test(/** @type {string} */ (value.value))) || (value instanceof Quoted && !value.escaped)) {
            throw { type: 'Operation', message: 'Operation on an invalid type' };
        }
        return new Negative(value);
    }
}

export default Negative;
