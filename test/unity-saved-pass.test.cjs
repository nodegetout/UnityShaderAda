const assert = require('node:assert/strict');
const {test} = require('node:test');
const {unitySavedPass} = require('../out/unitySavedPass');
const manifest = require('../package.json');

test('selects the sole Pass even if the Editor reports it as unnamed', () => {
    const unnamed = Object.freeze({name: '', index: 3});
    const only = Object.freeze({name: 'Forward', index: 0});
    assert.equal(unitySavedPass([unnamed]), unnamed);
    assert.equal(unitySavedPass([only]), only);
    assert.equal(unitySavedPass([]), undefined);
    assert.equal(unitySavedPass([], 'Forward'), undefined);
});

test('matches a unique named Pass case-insensitively without falling back to another Pass', () => {
    const forward = Object.freeze({name: 'FORWARD', index: 2});
    const shadow = Object.freeze({name: 'ShadowCaster', index: 4});
    const unnamed = Object.freeze({name: '', index: 1});
    const passes = Object.freeze([unnamed, forward, shadow]);
    assert.equal(unitySavedPass(passes, 'forward'), forward);
    assert.equal(unitySavedPass(passes, 'SHADOWCASTER'), shadow);
    for (const choice of [undefined, '', 'Missing', 'Sha', 'Forward '])
        assert.equal(unitySavedPass(passes, choice), undefined);
    assert.equal(unitySavedPass([forward, shadow, {name: 'forward', index: 7}], 'FORWARD'), undefined);
    assert.equal(unitySavedPass([{name: '', index: 1}, {name: '', index: 2}], ''), undefined);
});

test('automatic compilation is disabled by default and uses a resource-scoped boolean setting', () => {
    const entries = Array.isArray(manifest.contributes.configuration)
        ? manifest.contributes.configuration : [manifest.contributes.configuration];
    const config = entries.map(entry => entry.properties['unityShaderAda.compileOnSave']).find(Boolean);
    assert.equal(config.type, 'boolean');
    assert.equal(config.default, false);
    assert.equal(config.scope, 'resource');
});
