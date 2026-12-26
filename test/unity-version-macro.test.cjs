const assert = require('node:assert/strict');
const {test} = require('node:test');
const {unityVersionMacro} = require('../out/unityVersionMacro');

test('maps supported Unity version families to the Shader compiler macro', () => {
    for (const [version, expected] of [
        ['2022.3.62f3','202239'], ['6000.7.1f1','60070001'], ['7000.0.0b2','70000000'],
        ['2019.4.41f1','201949'], ['2023.2.0a4','202320'],
        ['6000.2.3','60020003'], ['6000.2.1234f1','60021234'], ['7000.10.9p4','70100009']
    ]) assert.equal(unityVersionMacro(version), expected, version);
    for (const version of ['', 'Unity 6.7', '2023.3.0b1', '8000.0.0f1', '2018.4.1f1',
        '2022.10.1f1', '6000.1000.0f1', '7000.0.10000f1', '6000.0.0f1\n', '6000.1.2invalid']) {
        assert.equal(unityVersionMacro(version), undefined, version);
    }
});
