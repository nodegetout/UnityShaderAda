const {mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {files, negativeFiles, macroFiles} = require('../unity-hlsl-nested-overloads/fixtures.cjs');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const version = process.env.ADA_UNITY_VERSION || '6000.7.1f1';
    if (!/^\d+\.\d+\.\d+[abfp]\d+$/.test(version)) throw new Error('Invalid Unity fixture version: ' + version);
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    const root = realpathSync(mkdtempSync(join(process.platform === 'darwin' ? '/tmp' : tmpdir(), 'ada-nested-')));
    const failures = [];
    const variants = process.env.ADA_HLSL_MACRO_ARGUMENTS === '1' ? [['macros', macroFiles]] :
        [['positive', files], ['ambiguous', {'NestedOverloads.hlsl': files['NestedOverloads.hlsl'], ...negativeFiles}]];
    try {
        for (const [name, sources] of variants) {
            const temp = join(root, name);
            const workspace = join(temp, 'project');
            for (const folder of ['Assets', 'ProjectSettings', 'Packages'])
                mkdirSync(join(workspace, folder), {recursive: true});
            for (const [asset, source] of Object.entries(sources))
                writeFileSync(join(workspace, 'Assets', asset), source);
            writeFileSync(join(workspace, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
            writeFileSync(join(workspace, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
            if (name === 'macros')
                writeFileSync(join(workspace, 'Assets', 'Variadic.compute'), [
                    '#pragma kernel Run', '#if 0', '#define INACTIVE(...) 0', '#endif',
                    '#define INVALID(first, ...) first', '[numthreads(1,1,1)] void Run() {}'
                ].join('\n'));
            const env = {...process.env, ADA_NESTED_OVERLOAD_CASE: name};
            try {
                await runLiveHost(workspace, 'hlsl-nested-overloads.cjs', extension, {temp, env});
            } catch (error) {
                console.error('ADA_CHECK ' + name + ' workspace failed', error);
                failures.push(name);
            }
        }
        if (failures.length) throw new Error('Nested overload regression failed in: ' + failures.join(', '));
    } finally {
        rmSync(root, {recursive: true, force: true, maxRetries: 3});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
