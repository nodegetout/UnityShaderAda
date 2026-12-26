const assert = require('node:assert/strict');
const {inflateSync} = require('node:zlib');

// Decode the center pixel of Unity's non-interlaced RGB8 or RGBA8 PNG without third-party dependencies.
function centerPixel(preview) {
    assert.equal(preview.width, 128);
    assert.equal(preview.height, 128);
    const png = Buffer.from(preview.pngBase64, 'base64');
    assert.ok(png.length <= 128 * 1024);
    assert.equal(png.subarray(0,8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16), 128);
    assert.equal(png.readUInt32BE(20), 128);
    assert.equal(png[24], 8);
    assert.ok(png[25] === 2 || png[25] === 6);
    const channels = png[25] === 2 ? 3 : 4;
    assert.equal(png[28], 0);

    const chunks = [];
    for (let offset = 8; offset < png.length;) {
        const count = png.readUInt32BE(offset);
        if (png.toString('ascii', offset + 4, offset + 8) === 'IDAT')
            chunks.push(png.subarray(offset + 8, offset + 8 + count));
        offset += 12 + count;
    }
    const stride = 128 * channels;
    const pixels = inflateSync(Buffer.concat(chunks), {maxOutputLength:128 * (stride + 1)});
    assert.equal(pixels.length, 128 * (stride + 1));
    let previous = Buffer.alloc(stride);
    for (let y = 0; y <= 64; y++) {
        const start = y * (stride + 1);
        const filter = pixels[start];
        const row = Buffer.alloc(stride);
        assert.ok(filter <= 4);
        for (let x = 0; x < stride; x++) {
            const left = x >= channels ? row[x - channels] : 0;
            const above = previous[x];
            const corner = x >= channels ? previous[x - channels] : 0;
            const p = left + above - corner;
            const pa = Math.abs(p - left), pb = Math.abs(p - above), pc = Math.abs(p - corner);
            const predictor = [0, left, above, (left + above) >>> 1,
                pa <= pb && pa <= pc ? left : pb <= pc ? above : corner][filter];
            row[x] = (pixels[start + 1 + x] + predictor) & 255;
        }
        previous = row;
    }
    const pixel = [...previous.subarray(64 * channels, 65 * channels)];
    if (channels === 3) pixel.push(255);
    return pixel;
}

module.exports = {centerPixel};
