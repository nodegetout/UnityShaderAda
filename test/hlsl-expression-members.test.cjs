const assert = require('node:assert/strict');
const {test} = require('node:test');
const {hlslEditorExpressionReader, hlslExpressionMemberAccess} = require('../out/hlslEditorExpressions');

function fixture(expressions, macros = []) {
    const active = {
        offset: 137,
        uri: 'file:///Expressions.hlsl',
        text: [
            '/* 🎨 expression types */',
            'float Probe() {',
            '    float2 v = float2(1, 2);',
            '    float4 wide = float4(1, 2, 3, 4);',
            '    float2x3 rows;',
            '    float3x2 columns;',
            '    float scalar = 1;',
            '    float2 values[2];',
            ...expressions.map(expression => '    ' + expression + ';'),
            '    return 0;',
            '}',
        ].join('\r\n'),
    };
    const issues = [];
    const reader = hlslEditorExpressionReader([active], active, [active], new Set(macros),
        undefined, undefined, issue => issues.push(issue));
    return {
        issues,
        read(expression) {
            const indentation = '\r\n    ';
            const match = active.text.indexOf(indentation + expression + ';');
            assert.notEqual(match, -1, expression);
            const start = active.offset + match + indentation.length;
            return reader.read(start, start + expression.length);
        },
        textAt({start, end}) {
            return active.text.slice(start - active.offset, end - active.offset);
        },
    };
}

test('reads truncated widths, broadcasts, ternary results and fractional indices', () => {
    const cases = [
        ['v + 1.0', 'float2'],
        ['wide * v', 'float2'],
        ['(rows + 1.0)[0]', 'float3'],
        ['(rows + 1.0)[0].z', 'float'],
        ['false ? v : 3.0', 'float2'],
        ['bool2(true, false) ? 3.0 : 7.0', 'float2'],
        ['bool2(true, false) ? v : float2(7, 8)', 'float2'],
        ['values[1.75].y', 'float'],
        ['values[-0.75].y', 'float'],
        ['v[1].xxx.y', 'float'],
    ];
    const input = fixture(cases.map(([expression]) => expression));
    for (const [expression, type] of cases) {
        const result = input.read(expression);
        assert.equal(result?.type?.type, type, expression);
        assert.equal(result.invalid, false, expression);
    }
    assert.deepEqual(input.issues, []);
});

test('diagnoses only known-invalid shapes and indices at their physical expressions', () => {
    const cases = [
        ['scalar[0]', 'hlsl-invalid-index', '0'],
        ['values[int2(0, 1)]', 'hlsl-invalid-index', 'int2(0, 1)'],
        ['values[2]', 'hlsl-invalid-index', '2'],
        ['values[-1]', 'hlsl-invalid-index', '-1'],
        ['rows[2]', 'hlsl-invalid-index', '2'],
        ['rows + columns', 'hlsl-arithmetic-shape', '+'],
        ['bool2(true, false) ? float3(1, 2, 3) : float3(4, 5, 6)', 'hlsl-condition-shape', 'bool2(true, false)'],
    ];
    const quiet = ['UnknownReceiver[2]', 'values[UnknownIndex]', 'values[MACRO_INDEX]'];
    const input = fixture([...cases.map(([expression]) => expression), ...quiet], ['MACRO_INDEX']);
    for (const [expression, code, span] of cases) {
        const previous = input.issues.length;
        const result = input.read(expression);
        assert.equal(result?.type, undefined, expression);
        assert.equal(result?.invalid, true, expression);
        assert.equal(input.issues.length, previous + 1, expression);
        assert.equal(input.issues[previous].code, code, expression);
        assert.equal(input.textAt(input.issues[previous]), span, expression);
    }
    const count = input.issues.length;
    for (const expression of quiet) {
        const result = input.read(expression);
        assert.equal(result?.type, undefined, expression);
        assert.ok(!result?.invalid, expression);
    }
    assert.equal(input.issues.length, count);
});

test('keeps UTF-16 receiver and selector offsets physical after a preceding expression', () => {
    const receiver = '(Scope::Build(float2(1, 2)) + 2.0)[0]';
    const segment = {offset: 211, text: '/* 🎨 */\r\nreturn 1.0 + ' + receiver + '.xy;'};
    const receiverStart = segment.offset + segment.text.indexOf(receiver);
    const start = receiverStart + receiver.length + 1;
    const access = hlslExpressionMemberAccess(segment, start + 1);
    assert.deepEqual(access, {
        receiverStart,
        receiverEnd: receiverStart + receiver.length,
        prefix: 'x',
        start,
        end: start + 2,
    });
});
