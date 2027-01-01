import Quoted from '../tree/quoted.js';
import Anonymous from '../tree/anonymous.js';
import JavaScript from '../tree/javascript.js';

export default {
    e: function (str) {
        return new Quoted('"', str instanceof JavaScript ? str.evaluated : str.value, true);
    },
    escape: function (str) {
        const escapedValue = encodeURI(str.value).replace(/=/g, '%3D').replace(/:/g, '%3A').replace(/#/g, '%23').replace(/;/g, '%3B')
            .replace(/\(/g, '%28').replace(/\)/g, '%29');
        const escaped = new Anonymous(escapedValue);
        // Percent escapes are literal CSS, not Less source.
        escaped._preventReparse = escapedValue.includes('%');
        return escaped;
    },
    replace: function (string, pattern, replacement, flags) {
        let result = string.value;
        replacement = (replacement.type === 'Quoted') ?
            replacement.value : replacement.toCSS();
        result = result.replace(new RegExp(pattern.value, flags ? flags.value : ''), replacement);
        return new Quoted(string.quote || '', result, string.escaped);
    },
    '%': function (string /* arg, arg, ... */) {
        const args = Array.prototype.slice.call(arguments, 1);
        let i = 0;
        // Read the format string once, so that a `%` in an inserted value is never
        // mistaken for a placeholder.
        const result = string.value.replace(/%[sda%]/gi, token => {
            if (token === '%%') {
                return '%';
            }
            if (i >= args.length) {
                return token;
            }
            const arg = args[i++];
            const value = (arg.type === 'Quoted' && /s/i.test(token)) ? arg.value : arg.toCSS();
            return /[A-Z]$/.test(token) ? encodeURIComponent(value) : value;
        });
        return new Quoted(string.quote || '', result, string.escaped);
    }
};
