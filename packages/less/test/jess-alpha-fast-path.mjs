import assert from 'node:assert/strict';

import { createLessOptions } from '../lib/options.js';

function pluginNames(configOptions) {
    return configOptions.compile.plugins.map(plugin => plugin.name);
}

{
    const { configOptions } = createLessOptions({});
    assert.deepEqual(pluginNames(configOptions), ['less']);
}

{
    const plugin = { install() {} };
    const { configOptions } = createLessOptions({ plugins: [plugin] });
    assert.deepEqual(pluginNames(configOptions), ['less']);
    assert.deepEqual(configOptions.compile.plugins[0].opts.plugins, [plugin], 'the Less plugin gets the caller\'s plugins');
}

console.log('Jess alpha plugin-configuration tests passed');
