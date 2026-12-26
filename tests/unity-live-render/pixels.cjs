const assert = require('node:assert/strict');
const {inflateSync} = require('node:zlib');

// Decode the center pixel of Unity's non-interlaced RGBA8 PNG without third-party dependencies.
function centerPixel(preview) {
    assert.equal(preview.width, 128);
    assert.equal(preview.height, 128);
    const png = Buffer.from(preview.pngBase64, 'base64');
    assert.ok(png.length <= 128 * 1024);
    assert.equal(png.subarray(0,8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16), 128);
    assert.equal(png.readUInt32BE(20), 128);
    assert.equal(png[24], 8);
    assert.equal(png[25], 6);
    assert.equal(png[28], 0);

    const chunks = [];
    for (let offset = 8; offset < png.length;) {
        const count = png.readUInt32BE(offset);
        if (png.toString('ascii', offset + 4, offset + 8) === 'IDAT')
            chunks.push(png.subarray(offset + 8, offset + 8 + count));
        offset += 12 + count;
    }
    const stride = 128 * 4;
    const pixels = inflateSync(Buffer.concat(chunks), {maxOutputLength:128 * (stride + 1)});
    assert.equal(pixels.length, 128 * (stride + 1));
    let previous = Buffer.alloc(stride);
    for (let y = 0; y <= 64; y++) {
        const start = y * (stride + 1);
        const filter = pixels[start];
        const row = Buffer.alloc(stride);
        assert.ok(filter <= 4);
        for (let x = 0; x < stride; x++) {
            const left = x >= 4 ? row[x - 4] : 0;
            const above = previous[x];
            const corner = x >= 4 ? previous[x - 4] : 0;
            const p = left + above - corner;
            const pa = Math.abs(p - left), pb = Math.abs(p - above), pc = Math.abs(p - corner);
            const predictor = [0, left, above, (left + above) >>> 1,
                pa <= pb && pa <= pc ? left : pb <= pc ? above : corner][filter];
            row[x] = (pixels[start + 1 + x] + predictor) & 255;
        }
        previous = row;
    }
    return [...previous.subarray(64 * 4, 65 * 4)];
}

module.exports = {centerPixel};
