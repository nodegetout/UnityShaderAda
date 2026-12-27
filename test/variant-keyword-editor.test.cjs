const assert = require('node:assert/strict');
const {test} = require('node:test');
const {applyVariantSkips, readVariantPragmas, selectedVariantMacros, variantGroupState} = require('../out/variantGroups');
const {variantKeywordGroups, variantKeywordStatus, variantKeywordTokens} = require('../out/variantKeywordTokens');

function groupsFor(source) {
    const {groups, skippedKeywords} = readVariantPragmas([source]);
    return applyVariantSkips(groups, skippedKeywords);
}

test('chooses in declaration order, keeps suppressed selections, and supports legacy and implicit choices', () => {
    const [required, optional, stripped] = groupsFor([
        '#pragma multi_compile FIRST SECOND THIRD',
        '#pragma multi_compile _ ZERO OTHER',
        '#pragma multi_compile REMOVED',
        '#pragma skip_variants REMOVED'
    ].join('\n'));
    const sameState = {active: 'FIRST', enabled: ['FIRST', 'SECOND'], implicit: false, suppressed: ['SECOND']};
    assert.deepEqual(variantGroupState(required, ['SECOND', 'FIRST', 'SECOND', 'UNKNOWN']), sameState);
    assert.deepEqual(variantGroupState(required, ['FIRST', 'SECOND']), sameState);
    assert.deepEqual(variantGroupState(required, 'THIRD'),
        {active: 'THIRD', enabled: ['THIRD'], implicit: false, suppressed: []});
    assert.deepEqual(variantGroupState(required, []), {active: 'FIRST', enabled: [], implicit: true, suppressed: []});
    assert.deepEqual(variantGroupState(optional, ''), {active: undefined, enabled: [], implicit: false, suppressed: []});
    assert.deepEqual(variantGroupState(optional, ['UNKNOWN']), {active: undefined, enabled: [], implicit: false, suppressed: []});
    assert.equal(stripped.stripped, true);
    assert.deepEqual(variantGroupState(stripped, ['REMOVED']), {active: undefined, enabled: [], implicit: false, suppressed: []});
});

test('unions active choices across groups and keeps a declaration status tied to its own group', () => {
    const source = [
        '#pragma multi_compile FIRST SHARED',
        '#pragma shader_feature_local _ SHARED SECOND GONE',
        '#pragma multi_compile GONE',
        '#pragma skip_variants GONE',
        '#if defined(FIRST) && SHARED',
        '#elif SECOND',
        '#ifdef GONE',
        '#endif',
        '#ifndef NOT_DECLARED',
        '#endif',
        '#endif'
    ].join('\n');
    const [first, second, third] = groupsFor(source);
    const selections = {[first.id]: ['SHARED', 'FIRST'], [second.id]: ['SECOND', 'SHARED']};
    assert.deepEqual([...selectedVariantMacros([first, second, third], selections)],
        [['FIRST', '1'], ['SHARED', '1']]);
    const tokens = variantKeywordTokens([{offset: 0, text: source}]);
    const occurrences = name => tokens.filter(token => token.name === name);
    const shared = occurrences('SHARED');
    assert.deepEqual(shared.map(token => variantKeywordGroups(token, [first, second, third]).map(group => group.id)),
        [[first.id], [second.id], [first.id, second.id]]);
    const statuses = name => occurrences(name).map(token => variantKeywordStatus(token, [first, second, third], selections));
    assert.deepEqual(statuses('SHARED'), ['suppressed', 'enabled', 'enabled']);
    assert.deepEqual(statuses('SECOND'), ['suppressed', 'suppressed']);
    assert.deepEqual(statuses('FIRST'), ['enabled', 'enabled']);
    assert.deepEqual(statuses('GONE'), ['stripped', 'stripped', 'stripped']);
    assert.deepEqual(statuses('NOT_DECLARED'), [undefined]);
    assert.deepEqual(occurrences('FIRST').map(token => variantKeywordStatus(token, [first, second, third], {})),
        ['implicit', 'implicit']);
    assert.deepEqual(occurrences('SECOND').map(token => variantKeywordStatus(token, [first, second, third], {})),
        ['disabled', 'disabled']);
});

test('uses physical UTF-16 ranges for declarations, continued conditions, and each source segment', () => {
    const segmentOne = [
        '// 🎨 #if COMMENTED',
        '  #pragma multi_compile _ ACTIVE \\',
        '      CONTINUED /* COMMENTED */',
        '#if defined(ACTIVE) && \\',
        '    CONTINUED /* defined(COMMENTED) */',
        '#elif defined CONTINUED',
        '#ifdef ACTIVE',
        '#endif',
        '#ifndef CONTINUED',
        '#endif',
        '#endif',
        '#define UNUSED ACTIVE',
        '// this comment continues \\',
        '#if COMMENTED',
        '#include "ACTIVE.hlsl"'
    ].join('\r\n');
    const segmentTwo = '#if OTHER\n#endif';
    const offsetOne = '// 🎨 earlier source\r\n'.length;
    const offsetTwo = offsetOne + segmentOne.length + 10;
    const tokens = variantKeywordTokens([{offset: offsetOne, text: segmentOne}, {offset: offsetTwo, text: segmentTwo}]);
    const expected = [
        ['ACTIVE', segmentOne.indexOf('ACTIVE')],
        ['CONTINUED', segmentOne.indexOf('CONTINUED')],
        ['ACTIVE', segmentOne.indexOf('ACTIVE)', segmentOne.indexOf('#if defined'))],
        ['CONTINUED', segmentOne.indexOf('CONTINUED /* defined')],
        ['CONTINUED', segmentOne.indexOf('CONTINUED\r\n#ifdef')],
        ['ACTIVE', segmentOne.indexOf('ACTIVE\r\n#endif')],
        ['CONTINUED', segmentOne.indexOf('CONTINUED\r\n#endif')]
    ];
    assert.deepEqual(tokens.map(({name, start, end}) => [name, start, end]), [
        ...expected.map(([name, offset]) => [name, offsetOne + offset, offsetOne + offset + name.length]),
        ['OTHER', offsetTwo + 4, offsetTwo + 9]
    ]);
    const [group] = groupsFor(segmentOne);
    assert.deepEqual(tokens.map(token => token.groupId),
        [group.id, group.id, undefined, undefined, undefined, undefined, undefined, undefined]);
});

test('ignores numeric and quoted lookalikes and maps split keywords across a physical splice', () => {
    const source = [
        '#pragma multi_compile _ FI\\',
        'RST xFF u QUOTED HIDDEN',
        '#if 0xFF && 1u && \'QUOTED\' && defined(FI\\',
        'RST)',
        '#endif',
        '// still a comment \\',
        '#if HIDDEN',
        '#endif'
    ].join('\r\n');
    const offset = '// 🎨 before the segment\r\n'.length;
    const tokens = variantKeywordTokens([{offset, text: source}]);
    const physicalSpelling = 'FI\\\r\nRST';
    const declarationStart = source.indexOf(physicalSpelling);
    const conditionStart = source.lastIndexOf(physicalSpelling);
    const [group] = groupsFor(source);
    assert.deepEqual(group.keywords, ['FIRST', 'xFF', 'u', 'QUOTED', 'HIDDEN']);
    assert.deepEqual(tokens.filter(token => !token.groupId).map(token => token.name), ['FIRST']);
    assert.deepEqual(tokens.filter(token => token.name === 'FIRST'), [
        {name: 'FIRST', start: offset + declarationStart, end: offset + declarationStart + physicalSpelling.length,
            groupId: group.id},
        {name: 'FIRST', start: offset + conditionStart, end: offset + conditionStart + physicalSpelling.length}
    ]);
});
