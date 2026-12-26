const assert = require('node:assert/strict');
const {test} = require('node:test');
const {computeKernelContexts, computeKernels, isKernelCompletion} = require('../out/computeKernels');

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

test('collects an independent macro context with original offsets for each kernel', () => {
    const source = [
        '// 🎨 ignored',
        '#pragma kernel \\',
        ' Fi\\',
        'rst FLAG SIZE=16 HEX=0xFFu ALIAS=SIZE',
        '#pragma kernel Second FLAG SIZE=-3 BIAS=.5f GAIN=1.2e-3',
        '#pragma kernel NoMacros',
        '#pragma /* spacing */ kernel Last /* fields */ ALTERNATE',
    ].join('\r\n');
    const contexts = computeKernelContexts(source);
    assert.deepEqual(contexts, [
        {name: 'First', offset: source.indexOf('Fi\\'), macros: new Map([
            ['FLAG', '1'], ['SIZE', '16'], ['HEX', '0xFFu'], ['ALIAS', 'SIZE'],
        ])},
        {name: 'Second', offset: source.indexOf('Second'), macros: new Map([
            ['FLAG', '1'], ['SIZE', '-3'], ['BIAS', '.5f'], ['GAIN', '1.2e-3'],
        ])},
        {name: 'NoMacros', offset: source.indexOf('NoMacros'), macros: new Map()},
        {name: 'Last', offset: source.indexOf('Last'), macros: new Map([['ALTERNATE', '1']])},
    ]);
    contexts[0].macros.set('SIZE', '22');
    assert.equal(contexts[1].macros.get('SIZE'), '-3');
});

test('omits ambiguous kernel declarations without suppressing their diagnostics', () => {
    const source = [
        '// continued comment \\',
        '#pragma kernel InComment',
        '/* #pragma kernel BlockComment */',
        '#pragma kernel Repeated FOO',
        '#ifdef PLATFORM',
        '#pragma kernel Repeated BAR',
        '#pragma kernel Conditional BAR',
        '#else',
        '#pragma kernel AlsoConditional BAR',
        '#endif',
        '#pragma kernel MalformedDuplicate FOO',
        '#pragma kernel MalformedDuplicate FOO=',
        '#pragma kernel BadName-nondelimited',
        '#pragma kernel DuplicateMacro FLAG FLAG=1',
        '#pragma kernel Complex VALUE=(1+2)',
        '#pragma kernel IncorrectNumber SUFFIX=4uuu',
        '#pragma kernel MissingValue MACRO=',
        '#pragma kernel Quoted MACRO="value"',
        '#pragma kernel InlineComment FLAG // Unity rejects the inline comment',
        '#pragma kernel Valid FLAG',
    ].join('\n');
    assert.deepEqual(computeKernelContexts(source), [
        {name: 'Valid', offset: source.indexOf('Valid'), macros: new Map([['FLAG', '1']])},
    ]);
    assert.deepEqual(computeKernels(source).map(kernel => kernel.name), [
        'Repeated', 'Repeated', 'Conditional', 'AlsoConditional', 'MalformedDuplicate',
        'MalformedDuplicate', 'BadName', 'DuplicateMacro', 'Complex', 'IncorrectNumber',
        'MissingValue', 'Quoted', 'InlineComment', 'Valid',
    ]);
});
