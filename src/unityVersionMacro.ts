// Unity documents YYYYMP for the legacy year-named releases and 6MMMPPPP
// for Unity 6. Shader compiler probes confirm the legacy patch clamp and
// continued fixed-width encoding in Unity 7 beta.
export function unityVersionMacro(version: string): string | undefined {
    const match = /^(\d{4})\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:[abfp][1-9]\d*)?$/.exec(version);
    if (!match || match[0] !== version) return;
    const [, family, minorText, patchText] = match;
    const year = Number(family);
    const minor = Number(minorText);
    const patch = Number(patchText);
    if (!Number.isSafeInteger(minor) || !Number.isSafeInteger(patch)) return;

    if (family === '6000' || family === '7000') {
        if (minor > 999 || patch > 9999) return;
        return family[0] + minorText.padStart(3, '0') + patchText.padStart(4, '0');
    }

    // Unity 2023.3 previews preceded the rename to Unity 6. They are not
    // covered by either release encoding.
    if (year < 2019 || year > 2023 || minor > 9 || (year === 2023 && minor > 2)) return;
    return family + minorText + Math.min(patch, 9);
}
