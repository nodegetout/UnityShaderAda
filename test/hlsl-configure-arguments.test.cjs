const assert = require('node:assert/strict');
const path = require('node:path');
const {test} = require('node:test');
const {hlslPrograms, hlslSignatureSelection} = require('../out/hlslFunctionIndex');
const {hlslChangeSignature} = require('../out/hlslChangeSignature');

const root = '/project/Assets';

function workspace(files) {
    const sources = new Map(Object.entries(files).map(([name, text]) => [path.join(root, name), text]));
    const inputs = {
        programs: [...sources].filter(([file]) => file.endsWith('.compute')).flatMap(([file, text]) => hlslPrograms(file, text)),
        async read(file) {
            const text = sources.get(file);
            return text === undefined ? undefined : {file, text, version: null};
        },
        async resolve(file, specifier) {
            const candidate = path.resolve(path.dirname(file), specifier);
            return sources.has(candidate) ? candidate : undefined;
        },
        cancelled: () => false,
        editorIncludes: false
    };
    return async (name, marker, markerOffset = 0, configure) => {
        const file = path.join(root, name);
        const text = sources.get(file);
        const offset = text.indexOf(marker);
        assert.notEqual(offset, -1, marker);
        const selection = hlslSignatureSelection({offset: 0, text}, offset + markerOffset);
        return selection ? hlslChangeSignature(selection.selection, selection.parameter, file, inputs, undefined,
            {configureArguments: configure}) : [];
    };
}

function apply(plan) {
    return Object.fromEntries(plan.files.map(({source, replacements}) => {
        let previousEnd = 0;
        let patched = '';
        for (const {start, end, text} of replacements) {
            assert.ok(previousEnd <= start && start <= end && end <= source.text.length);
            patched += source.text.slice(previousEnd, start) + text;
            previousEnd = end;
        }
        return [path.basename(source.file), patched + source.text.slice(previousEnd)];
    }));
}

async function configuration(files, marker = '0.25f') {
    const offers = [];
    await workspace(files)('Main.compute', marker, 0, offered => offers.push(offered));
    assert.equal(offers.length, 1);
    return offers[0];
}

test('configures different scoped values per call and remaps same-file sites before editing', async () => {
    const header = 'float Blend(float value);';
    const source = [
        '#include "Shared.hlsl"',
        '// 🎨 UTF-16 and CRLF',
        'void Origin() { Blend(float(1), 0.25f); }',
        'float Blend(float value) { return value; }',
        'void Later(float gain) { Blend(float(2)); }',
        'void Last(float offset) { Blend(float(3)); }'
    ].join('\r\n');
    const offer = await configuration({'Shared.hlsl': header, 'Main.compute': source});
    assert.deepEqual([offer.functionName, offer.name, offer.type], ['Blend', 'newParameter', 'float']);
    const expectedSites = ['Blend(float(2))', 'Blend(float(3))'];
    assert.deepEqual(offer.sites.map(site => ({
        text: site.source.text,
        start: site.start,
        call: site.source.text.slice(site.start, site.end),
        suggested: site.suggested
    })), expectedSites.map(call => ({text: source, start: source.indexOf(call), call, suggested: '0.25f'})));
    const result = await offer.configure(['gain * 2.0f', 'offset']);
    assert.ok(result.plan, result.message);
    assert.equal(result.plan.title, "Add parameter 'newParameter' with configured arguments");
    assert.deepEqual(apply(result.plan), {
        'Shared.hlsl': 'float Blend(float value, float newParameter);',
        'Main.compute': source.replace('float value)', 'float value, float newParameter)')
            .replace('Blend(float(2))', 'Blend(float(2), gain * 2.0f)')
            .replace('Blend(float(3))', 'Blend(float(3), offset)')
    });
    for (const values of [['gain'], ['offset', 'gain']]) {
        const rejected = await offer.configure(values);
        assert.ok(rejected.message);
        assert.equal(rejected.site, values.length === 1 ? undefined : 0);
    }
});

test('validates only stable expressions in the caller scope and preserves explicit conversions', async () => {
    const source = [
        '#define SCALE 2.0f',
        'float Blend(float value) { return value; }',
        'float Sample() { return 0; }',
        'void Origin() { Blend(float(1), 0.25f); }',
        'void Later(int gain, float2 vectorValue) {',
        '    { float gone = 1; }',
        '    Blend(float(2));',
        '    float after = 2;',
        '}'
    ].join('\n');
    const offer = await configuration({'Main.compute': source});
    for (const value of ['SCALE', 'Sample()', 'gain = 2', 'gain++', '++gain', 'vectorValue', 'gone', 'after',
        'gain /* hidden */', 'float2(gain, gain)', 'gain, gain', 'gain\n+ 2']) {
        const rejected = await offer.configure([value]);
        assert.ok(rejected.message, value);
        assert.equal(rejected.site, 0, value);
    }
    for (const [value, expected] of [['float(gain)', 'float(gain)'], ['gain', '(float)(gain)'], ['vectorValue.x', 'vectorValue.x']]) {
        const result = await offer.configure([value]);
        assert.ok(result.plan, result.message);
        assert.equal(apply(result.plan)['Main.compute'], source.replace('float value)', 'float value, float newParameter)')
            .replace('Blend(float(2))', `Blend(float(2), ${expected})`));
    }
});

test('preserves adjacent overloads with configured values of the selected parameter type', async () => {
    const source = [
        'float Blend(float value) { return value; }',
        'float Blend(uint value, uint other, uint last) { return 0; }',
        'void Origin() { Blend(float(1), 0.25f); }',
        'void Later(uint gain) { Blend(float(2)); Blend(7u, 8u, 9u); }'
    ].join('\n');
    const offer = await configuration({'Main.compute': source});
    assert.equal(offer.sites.length, 1);
    const result = await offer.configure(['gain']);
    assert.ok(result.plan, result.message);
    assert.equal(apply(result.plan)['Main.compute'], source.replace('float value)', 'float value, float newParameter)')
        .replace('Blend(float(2))', 'Blend(float(2), (float)(gain))'));
});

test('allows constants but rejects new variable reads beside an existing side effect', async () => {
    const source = [
        'float Blend(float value) { return value; }',
        'void Origin() { Blend(float(1), 0.25f); }',
        'void Later(float gain) { Blend(gain++); }'
    ].join('\n');
    const offer = await configuration({'Main.compute': source});
    const rejected = await offer.configure(['gain']);
    assert.ok(rejected.message);
    assert.equal(rejected.site, 0);
    const accepted = await offer.configure(['0.5f']);
    assert.ok(accepted.plan, accepted.message);
    assert.equal(apply(accepted.plan)['Main.compute'], source.replace('float value)', 'float value, float newParameter)')
        .replace('Blend(gain++)', 'Blend(gain++, 0.5f)'));
});
