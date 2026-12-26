export function isPreviewPng(encoded: string, width: number, height: number, maxBytes: number,
    colorTypes: readonly number[] = [0, 2, 4, 6]) {
    if (encoded.length > Math.ceil(maxBytes / 3) * 4) return false;
    const png = Buffer.from(encoded, 'base64');
    if (png.length < 45 || png.length > maxBytes || png.toString('base64') !== encoded ||
        png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' || png.readUInt32BE(8) !== 13 ||
        png.toString('latin1', 12, 16) !== 'IHDR' || png.readUInt32BE(16) !== width || png.readUInt32BE(20) !== height ||
        png[24] !== 8 || !colorTypes.includes(png[25]) ||
        png[26] !== 0 || png[27] !== 0 || png[28] !== 0 ||
        png.subarray(-12).toString('hex') !== '0000000049454e44ae426082') return false;
    let data = false;
    const end = png.length - 12;
    for (let offset = 33; offset < end;) {
        if (offset + 12 > end) return false;
        const size = png.readUInt32BE(offset);
        if (offset + 12 + size > end) return false;
        const type = png.toString('latin1', offset + 4, offset + 8);
        if (type === 'IHDR' || type === 'IEND') return false;
        if (size && type === 'IDAT') data = true;
        offset += 12 + size;
    }
    return data;
}
