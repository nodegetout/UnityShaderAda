const assert = require('node:assert/strict');
const {test} = require('node:test');
const {unitySavedIncludeOwner} = require('../out/unitySavedInclude');
const {unitySavedPass} = require('../out/unitySavedPass');

test('only compiles a uniquely known include owner or its explicit Pass/Kernel context', () => {
    const pass = {id: 'shader#pass'};
    const kernel = {id: 'compute#kernel'};
    assert.equal(unitySavedIncludeOwner([]), undefined);
    assert.equal(unitySavedIncludeOwner([pass]), pass);
    assert.equal(unitySavedIncludeOwner([pass, kernel]), undefined);
    assert.equal(unitySavedIncludeOwner([pass, kernel], kernel.id), kernel);
    assert.equal(unitySavedIncludeOwner([pass], kernel.id), undefined);
});

test('a shared include cannot select an unrelated runtime Pass with a different name', () => {
    const active = {name: 'Active'};
    assert.equal(unitySavedPass([active], 'Inactive', true), undefined);
    assert.equal(unitySavedPass([active], 'active', true), active);
    assert.equal(unitySavedPass([active], undefined, true), active);
});
