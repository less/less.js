// @ts-check
/** @import { EvalContext, CSSOutput, FileInfo, VisibilityInfo } from './node.js' */
import Node from './node.js';

class Anonymous extends Node {
    get type() { return 'Anonymous'; }

    /**
     * @param {string | null} value
     * @param {number} [index]
     * @param {FileInfo} [currentFileInfo]
     * @param {boolean} [mapLines]
     * @param {boolean} [rulesetLike]
     * @param {VisibilityInfo} [visibilityInfo]
     */
    constructor(value, index, currentFileInfo, mapLines, rulesetLike, visibilityInfo) {
        super();
        this.value = value;
        this._index = index;
        this._fileInfo = currentFileInfo;
        this.mapLines = mapLines;
        this.rulesetLike = (typeof rulesetLike === 'undefined') ? false : rulesetLike;
        /** @type {boolean} */
        this._preventReparse = false;
        this.allowRoot = true;
        this.copyVisibilityInfo(visibilityInfo);
    }

    /** @returns {Anonymous} */
    eval() {
        const anonymous = new Anonymous(/** @type {string | null} */ (this.value), this._index, this._fileInfo, this.mapLines, this.rulesetLike, this.visibilityInfo());
        anonymous._preventReparse = this._preventReparse;
        return anonymous;
    }

    /**
     * @param {Node} other
     * @returns {number | undefined}
     */
    compare(other) {
        return other.toCSS && this.toCSS(/** @type {EvalContext} */ ({})) === other.toCSS(/** @type {EvalContext} */ ({})) ? 0 : undefined;
    }

    /** @returns {boolean} */
    isRulesetLike() {
        return this.rulesetLike;
    }

    /**
     * @param {EvalContext} context
     * @param {CSSOutput} output
     */
    genCSS(context, output) {
        this.nodeVisible = Boolean(this.value);
        if (this.nodeVisible) {
            // The value can be a number or boolean, for example from inline JavaScript or
            // `each()`, but source map output only accepts strings.
            output.add(String(this.value), this._fileInfo, this._index, this.mapLines);
        }
    }
}

export default Anonymous;
