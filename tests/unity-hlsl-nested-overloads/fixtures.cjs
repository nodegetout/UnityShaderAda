const {readFileSync} = require('node:fs');
const {join} = require('node:path');

const files = Object.fromEntries(
    ['NestedOverloads.hlsl', 'NestedOverloads.shader', 'NestedOverloads.compute'].map(name => [
        name, readFileSync(join(__dirname, 'Assets', name), 'utf8'),
    ]),
);

const negativeFiles = {};
const expectedAmbiguities = {};
for (const [caseName, functionName, expression] of [
    ['AmbiguousInner', 'Cross', 'Nested::Select(Nested::Cross(2.0f, 3.0f))'],
    ['AmbiguousOuter', 'Choose', 'Nested::Choose(Nested::Make(2.0f), Nested::Make(3.0f))'],
]) {
    for (const extension of ['shader', 'compute']) {
        const name = caseName + '.' + extension;
        const source = files['NestedOverloads.' + extension]
            .replace('Hidden/UnityShaderAda/NestedOverloads', 'Hidden/UnityShaderAda/' + caseName)
            .replace('Nested::Select(Nested::Make(2.0f)); // nested-scalar', expression + '; // nested-ambiguity');
        const line = source.split('\n').findIndex(text => text.endsWith('// nested-ambiguity')) + 1;
        if (line === 0) throw new Error('Could not replace the marked nested call in ' + name);
        negativeFiles[name] = source;
        expectedAmbiguities[name] = {functionName, line};
    }
}

module.exports = {files, negativeFiles, expectedAmbiguities};
