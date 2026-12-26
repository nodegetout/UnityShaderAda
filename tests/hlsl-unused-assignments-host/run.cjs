const {copyFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

async function main() {
    const output = process.env.ADA_UNUSED_ASSIGNMENTS_OUTPUT && realpathSync(process.env.ADA_UNUSED_ASSIGNMENTS_OUTPUT);
    if (output && readdirSync(output).length) throw new Error('Expected an empty output directory: ' + output);
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'ada-hlsl-unused-assignments-')));
    const extension = resolve(process.env.ADA_EXTENSION_ROOT || join(__dirname, '../..'));
    try {
        cpSync(join(__dirname, '../unity-hlsl-unused-assignments/Assets'), join(workspace, 'Assets'), {recursive: true});
        mkdirSync(join(workspace, 'ProjectSettings'));
        mkdirSync(join(workspace, 'Packages'));
        writeFileSync(join(workspace, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: 6000.7.1f1\n');
        writeFileSync(join(workspace, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
        writeFileSync(join(workspace, 'Assets', 'AssignmentControls.hlsl'), [
            'float Control(float input) {',
            '    float control = 0;',
            '    control = input;',
            '    return control;',
            '}',
            'float OneSided(float input, bool choose) {',
            '    float selected = input;',
            '    if (choose) { selected = 1.0; }',
            '    return selected;',
            '}',
            'float EarlyReturn(float input, bool leave) {',
            '    float selected = input;',
            '    if (leave) { return selected; }',
            '    selected = 1.0;',
            '    return selected;',
            '}',
            'float LoopCarried(float input, int count) {',
            '    float carried = input;',
            '    for (int step = 0; step < count; ++step) {',
            '        carried = carried + input;',
            '    }',
            '    return carried;',
            '}',
            'float Compound(float input) {',
            '    float accumulated = input;',
            '    accumulated += 1.0;',
            '    return accumulated;',
            '}',
            'float Swizzle(float input) {',
            '    float2 channels = float2(input, 0.0);',
            '    channels.y = 1.0;',
            '    return channels.x;',
            '}',
            '',
        ].join('\n'));
        await runLiveHost(workspace, 'hlsl-unused-assignments.cjs', extension);
        if (output) {
            for (const asset of ['UnusedAssignments.shader', 'UnusedAssignments.hlsl', 'UnusedAssignments.compute']) {
                copyFileSync(join(workspace, 'Assets', asset), join(output, asset));
            }
            console.log('Fixed shader files exported to ' + output);
        }
    } finally {
        rmSync(workspace, {recursive: true, force: true});
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
