const {mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ada-include-guard-format-')));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    try {
        const assets = join(workspace, 'Assets');
        mkdirSync(assets);
        const guarded = [
            '// Shared include.',
            '#ifndef ADA_INCLUDE_GUARD_FIXTURE',
            ' #define ADA_INCLUDE_GUARD_FIXTURE',
            'CBUFFER_START(UnityPerMaterial)',
            'float4 _Tint;',
            'CBUFFER_END',
            ' #if defined(USE_ALT)',
            'float GetValue() {',
            'return 1;',
            '}',
            '   #else',
            'float GetValue() {',
            'return 0;',
            '}',
            ' #endif',
            '#endif // ADA_INCLUDE_GUARD_FIXTURE',
            ''
        ].join('\n');
        for (const extension of ['hlsl', 'cginc', 'hlsli', 'hlslinc']) {
            writeFileSync(join(assets, 'Guard.' + extension), guarded);
        }
        writeFileSync(join(assets, 'Partial.hlsl'), guarded + 'float OutsideGuard() { return 0; }\n');
        writeFileSync(join(assets, 'Ordinary.compute'), guarded.replace('#endif // ADA_INCLUDE_GUARD_FIXTURE',
            '#pragma kernel Main\n[numthreads(1, 1, 1)]\nvoid Main() {}\n#endif // ADA_INCLUDE_GUARD_FIXTURE'));
        await runLiveHost(workspace, 'include-guard-format.cjs', extension);
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
