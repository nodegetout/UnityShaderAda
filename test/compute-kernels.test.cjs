const assert = require('node:assert/strict');
const {test} = require('node:test');
const {computeKernels, isKernelCompletion} = require('../out/computeKernels');

test('compute pragmas retain original kernel locations and complete only the kernel argument', () => {
    const source = [
        '// Comment continues \\',
        '#pragma kernel Hidden',
        '/* #pragma kernel Commented */',
        '#pragma kernel First FEATURE=1 OTHER_FEATURE',
        '#pragma kernel \\',
        ' Second',
        '#pragma kernel Fi\\',
        'rst DUPLICATE',
        '#pragma kernel /* ignored */ Last',
        '#pragma kernel',
    ].join('\r\n');
    assert.deepEqual(computeKernels(source), [
        {name: 'First', offset: source.indexOf('First')},
        {name: 'Second', offset: source.indexOf('Second')},
        {name: 'First', offset: source.indexOf('Fi\\')},
        {name: 'Last', offset: source.indexOf('Last')},
    ]);
    assert.ok(isKernelCompletion(source, source.indexOf('First') + 2));
    assert.ok(isKernelCompletion(source, source.indexOf('Second')));
    assert.ok(isKernelCompletion(source, source.indexOf('Last')));
    assert.ok(!isKernelCompletion(source, source.indexOf('FEATURE=1')));
    assert.ok(!isKernelCompletion(source, source.indexOf('ignored') + 1));
    assert.ok(!isKernelCompletion(source, source.indexOf('Hidden')));
    assert.ok(!isKernelCompletion(source, source.length));
});
