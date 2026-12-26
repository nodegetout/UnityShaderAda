const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const {cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {shaderTemplate} = require('../../out/shaderTemplates');

const [builtinEditor, srpEditor] = process.argv.slice(2).map(value => resolve(value));
if (!builtinEditor || !srpEditor) {
    console.error('Usage: node tests/unity-template-smoke/run.cjs UNITY_6_7 UNITY_7_BETA');
    process.exit(2);
}

const builtIn = [builtinEditor, '6000.7.1f1'];
const fixtures = [
    ['builtin-unlit', 'unity-import', 'Smoke.shader', 'Hidden/UnityShaderAssist/ImportSmoke', builtIn],
    ['builtin-surface', 'unity-surface-import', 'Smoke.shader', 'Hidden/UnityShaderAssist/SurfaceSmoke', builtIn],
    ['compute', 'unity-compute-import', 'KernelSmoke.compute', 'Generated/Compute', builtIn],
    ['urp-unlit', 'unity7-urp-import', 'UrpSmoke.shader', 'Hidden/UnityShaderAssist/UrpImportSmoke', [srpEditor]],
    ['hdrp-unlit', 'unity7-hdrp-import', 'HdrpSmoke.shader', 'Hidden/UnityShaderAssist/HdrpImportSmoke', [srpEditor]],
];
const temp = mkdtempSync(join(tmpdir(), 'ada-templates-'));

try {
    for (const [kind, fixture, asset, name, editor] of fixtures) {
        const staging = join(temp, fixture);
        cpSync(join(__dirname, '..', fixture), staging, {recursive: true});
        writeFileSync(join(staging, 'Assets', asset), shaderTemplate(kind, name));
        if (kind === 'compute') {
            const script = join(staging, 'Assets/Editor/ComputeSmoke.cs');
            const source = readFileSync(script, 'utf8');
            const updated = source
                .replace(/Verify\(shader, "FirstKernel", 1, 17\);\s+Verify\(shader, "SecondKernel", 2, 29\);/,
                    'Verify(shader, "WriteIndex", 1, 0);')
                .replace('shader.SetBuffer(kernel, "Output", buffer);', 'shader.SetBuffer(kernel, "Result", buffer);')
                .replace('buffer.SetData(values);', 'Array.Fill(values, uint.MaxValue);\n            buffer.SetData(values);');
            assert.ok(updated.includes('Verify(shader, "WriteIndex", 1, 0)') && updated.includes('"Result"') &&
                updated.includes('Array.Fill'), 'The Compute Shader fixture no longer matches the harness');
            writeFileSync(script, updated);
        }
        console.log('Testing generated template:', kind);
        const result = spawnSync(join(staging, 'run.sh'), editor, {stdio: 'inherit', timeout: 240000});
        if (result.error) throw result.error;
        assert.equal(result.status, 0, 'Unity smoke failed for ' + kind);
    }
} finally {
    rmSync(temp, {recursive: true, force: true});
}
