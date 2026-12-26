const assert = require('node:assert/strict');
const {test} = require('node:test');
const {visibleMacros} = require('../out/macroCompletion');

test('tracks definite macro names in source order without evaluating conditional branches', () => {
    assert.deepEqual(visibleMacros([
        '#define SHARED 1\n#define REMOVE 2\n#define MAY_REMOVE 3',
        '#undef REMOVE\r\n#define SUM(a, b) \\\r\n ((a) + (b))',
        '/*\n#define COMMENTED\n*/\n#define TEXT "#undef SHARED"\n' +
        '// continued comment \\\n#define COMMENTED_TOO\n' +
        '#if defined(CHOICE)\n#define VARIANT\n#ifndef SECOND\n#undef MAY_REMOVE\n#endif\n' +
        '#else\n#define OTHER_VARIANT\n#endif\n#define RESTORED\n'
    ]), ['SHARED', 'SUM', 'TEXT', 'RESTORED']);
    assert.deepEqual(visibleMacros(['#define NAME', '#undef NAME\n#define NAME(x) x']), ['NAME']);
    assert.deepEqual(visibleMacros(['#define NAME\n#if 0\n#define MISSING']), ['NAME']);
});
