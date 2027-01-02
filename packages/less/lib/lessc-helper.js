/**
 * Helper functions for lessc CLI.
 * Adapted from lib.bak/less-node/lessc-helper.js.
 * @module less/lib/lessc-helper
 */

/** @type {Record<string, [number, number]>} */
const STYLES = {
  reset: [0, 0],
  bold: [1, 22],
  inverse: [7, 27],
  underline: [4, 24],
  yellow: [33, 39],
  green: [32, 39],
  red: [31, 39],
  grey: [90, 39],
};

const lesscHelper = {
  /** @param {string} str @param {string} style */
  stylize(str, style) {
    const s = STYLES[style] ?? STYLES.reset;
    return `\x1b[${s[0]}m${str}\x1b[${s[1]}m`;
  },

  printUsage() {
    console.log('usage: lessc [option option=parameter ...] <source> [destination]');
    console.log('');
    console.log('If source is set to `-\' (dash or hyphen-minus), input is read from stdin.');
    console.log('');
    console.log('options:');
    console.log('  -h, --help                            Print this message and exit.');
    console.log('  -v, --version                         Print the version number and exit.');
    console.log('  -I PATH, -IPATH                       Add an import search path.');
    console.log('  --include-path=PATHS                  Add import search paths, separated by `:\' (`;\' on Windows). `--include-path PATHS\' works too.');
    console.log('  -s, --silent                          Print no errors or warnings.');
    console.log('  --quiet                               Print no warnings.');
    console.log('  --verbose                             Print every warning, each with its line of source.');
    console.log('  --no-color                            Print without colors, as when the NO_COLOR environment variable is set.');
    console.log('  -l, --lint                            Check for mistakes, in the file and the files it imports; write no CSS.');
    console.log('  -M, --depends                         Print a makefile rule listing the imported files; write no CSS.');
    console.log('  -x, --compress                        Write minified CSS.');
    console.log('  --collapse-nesting[=MODE]             Flatten nested rules: native (default), compact, or concat (join as text, like Less 4).');
    console.log('  -m=MODE, --math=MODE                  Math mode: parens-division (default), always, or parens.');
    console.log('  --unit-mode=MODE                      Units in math: preserve (default), strict, or loose (Less 4 guessing).');
    console.log('  --js, --no-js                         Run inline JavaScript (deprecated; needs @jesscss/plugin-js).');
    console.log('  --disable-script-modules              Never run a script: @plugin, or a JavaScript file in @use, is an error.');
    console.log('  --module-mode=MODE                    Less functions: auto (default: per file), or modern (always imported with @use).');
    console.log('  --global-var=NAME=VALUE               Declare @NAME before the file (repeatable); the file can override it.');
    console.log('  --modify-var=NAME=VALUE               Declare @NAME after the file (repeatable); it overrides the file.');
    console.log('  --plugin=NAME[=OPTIONS]               Load less-plugin-NAME or NAME, a plugin that adds functions or file managers. --NAME[=OPTIONS] works too.');
    console.log('  --allow-remote-imports=HOSTS          Download https imports from these hosts (comma-separated, repeatable). Needs @jesscss/plugin-remote-import.');
    console.log('  -rp=PATH, --rootpath=PATH             Put PATH before url(...) and import references.');
    console.log('  -ru[=MODE], --rewrite-urls[=MODE]     Rewrite url(...) in imported files: all (default), local, or off.');
    console.log('  --url-args=ARGS                       Add ARGS (such as a cache-buster) to every url(...).');
    console.log('  --source-map[=FILE]                   Write a source map (to FILE, or <destination>.map by default).');
    console.log('  --source-map-inline                   Put the source map in the CSS instead of a file.');
    console.log('  --source-map-include-source           Put the source files in the map (sourcesContent).');
    console.log('  --source-map-rootpath=PATH            Put PATH before every source in the map.');
    console.log('  --source-map-basepath=PATH            Remove PATH from the front of every source in the map.');
    console.log('  --source-map-url=URL                  Use URL in the sourceMappingURL comment.');
    console.log('');
    console.log('deprecated options:');
    console.log('  -sm[=on|off], --strict-math[=on|off]  on is --math=parens; off is the default.');
    console.log('  -su[=on|off], --strict-units[=on|off] on is --unit-mode=strict; off is the default.');
    console.log('  --disable-plugin-rule                 Use --disable-script-modules.');
    console.log('  --line-numbers=TYPE                   No effect (comments, mediaquery or all). Use --source-map.');
    console.log('  --strict-imports                      No effect.');
    console.log('');
    console.log('Report bugs to: http://github.com/less/less.js/issues');
    console.log('Home page: <http://lesscss.org/>');
  },
};

export { lesscHelper };
export default lesscHelper;
