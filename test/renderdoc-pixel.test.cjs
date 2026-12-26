const assert = require('node:assert/strict');
const {test} = require('node:test');
const {readPixel} = require('../out/renderDocPixel');

const dimensions = {width: 16, height: 8};
const request = {eventId: 301, resourceId: 'ResourceId::48', mip: 4, slice: 13, x: 15, y: 7};
const pixel = {...request, ...dimensions, sample: 0, sampleCount: 1, format: 'RGBA32F',
    kind: 'float', values: [0.125, 'NaN', 'Infinity', '-Infinity']};

test('reads float and integer pixels only from the requested preview subresource and sample', () => {
    assert.deepEqual(readPixel(pixel, request, dimensions), pixel);
    assert.notEqual(readPixel(pixel, request, dimensions).values, pixel.values);
    for (const [kind, values] of [['uint', [0, 0xffffffff]], ['sint', [-0x80000000, 0x7fffffff]]]) {
        const sampled = {...pixel, kind, values, sample: 63, sampleCount: 64};
        assert.deepEqual(readPixel(sampled, {...request, sample: 63}, dimensions), sampled);
    }
    const unicodeId = '光'.repeat(256);
    assert.equal(readPixel({...pixel, resourceId: unicodeId}, {...request, resourceId: unicodeId}, dimensions).resourceId, unicodeId);
});

test('rejects out-of-scope requests and divergent pixel response metadata', () => {
    for (const [field, value] of Object.entries({
        eventId: request.eventId + 1, resourceId: 'ResourceId::47', mip: 3, slice: 12, x: 14, y: 6,
        sample: 1, width: 17, height: 9, sampleCount: 65, format: '',
    })) {
        assert.throws(() => readPixel({...pixel, [field]: value}, request, dimensions), /Invalid RenderDoc texture pixel data/);
    }
    for (const badRequest of [
        {...request, eventId: 0}, {...request, resourceId: 'contains\0null'}, {...request, mip: 32},
        {...request, slice: -1}, {...request, x: 16}, {...request, y: 8}, {...request, sample: 64}, {...request, sample: null}, {...request, extra: true},
    ]) {
        assert.throws(() => readPixel(pixel, badRequest, dimensions), /Invalid RenderDoc texture pixel data/);
    }
    assert.throws(() => readPixel(pixel, request, {...dimensions, width: 0}), /preview width/);
    assert.throws(() => readPixel({...pixel, sample: 1}, {...request, sample: 1}, dimensions), /sampleCount/);
    assert.throws(() => readPixel({...pixel, extra: true}, request, dimensions), /response/);
});

test('rejects malformed pixel channel values', () => {
    for (const [kind, values] of [
        ['float', []], ['float', Array(1)], ['float', [1, 2, 3, 4, 5]], ['float', [Infinity]],
        ['float', ['nan']], ['float', [null]], ['uint', ['Infinity']], ['uint', [-1]],
        ['uint', [0x100000000]], ['sint', [1.5]], ['sint', [0x80000000]], ['sint', [-0x80000001]],
    ]) {
        assert.throws(() => readPixel({...pixel, kind, values}, request, dimensions), /values/);
    }
    assert.throws(() => readPixel({...pixel, kind: 'double'}, request, dimensions), /kind/);
});
