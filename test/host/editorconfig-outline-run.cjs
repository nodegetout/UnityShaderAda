const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const code = process.env.VSCODE_EXECUTABLE ||
    (process.platform === 'darwin' ? '/Applications/Visual Studio Code.app/Contents/MacOS/Code' : 'code');
const extension = resolve(process.argv[2] || join(__dirname, '../..'));
const unity = process.env.UNITY_EXECUTABLE;
const version = process.env.UNITY_EDITOR_VERSION || '6000.7.1f1';
const temp = mkdtempSync(join(tmpdir(), 'ada-editorconfig-outline-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const fixtures = join(__dirname, '../../tests/unity-hlsl-namespace-binding/Assets');
const log = join(temp, 'Editor.log');
const env = {...process.env};
delete env.ELECTRON_RUN_AS_NODE;

function run(executable, args, timeout) {
    const child = spawnSync(executable, args, {env, stdio: 'inherit', timeout});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error(executable + ' exited with ' + (child.status ?? child.signal));
}

function writeAsset(file, change) {
    const input = readFileSync(join(fixtures, file), 'utf8');
    const output = change(input);
    if (output === input) throw new Error('Expected a modified fixture for ' + file);
    writeFileSync(join(assets, file), output);
}

try {
    mkdirSync(assets, {recursive: true});
    writeFileSync(join(temp, '.editorconfig'), '[*]\nindent_size = 9\n');
    writeFileSync(join(project, '.editorconfig'), [
        'root = true', '[*.{shader,hlsl,compute}]', 'indent_style = space', 'indent_size = 2', 'end_of_line = lf',
        'insert_final_newline = true', 'trim_trailing_whitespace = true', 'unity_shader_ada_brace_style = allman',
        'unity_shader_ada_space_around_assignment = true', 'unity_shader_ada_tags_single_line = true', '',
    ].join('\n'));
    writeFileSync(join(assets, '.editorconfig'), [
        '[*.hlsl]', 'indent_size = 3', '[*.compute]', 'indent_style = tab', 'indent_size = tab', 'tab_width = 4',
        'end_of_line = crlf', 'insert_final_newline = false', 'unity_shader_ada_brace_style = attach', '',
    ].join('\n'));
    writeAsset('NamespaceBinding.shader', source => source
        .replace('    SubShader {', '    SubShader {\nTags {\n "RenderType"="Opaque"\n}')
        .replace('#include "NamespaceBindings.hlsl"', '#include "NamespaceBindings.hlsl"\n#define ADA_KEEP_VALUE(x) ( \\\n  (x) + 0)')
        .replace('float4 frag(', 'namespace FragmentTypes { typedef float Scalar; }\nfloat4 frag(')
        .replace('float observed = 2', 'FragmentTypes::Scalar observed=2')
        .replace('observed / 255.0', 'ADA_KEEP_VALUE(observed) / 255.0')
        .replace(/\n/g, '\r\n').trimEnd());
    writeAsset('NamespaceBinding.compute', source => source
        .replace('RWStructuredBuffer', 'namespace ComputeTypes\n{\ntypedef float Scalar;\n}\n\nRWStructuredBuffer')
        .replace('float observed = 2', 'ComputeTypes::Scalar observed=2')
        .replace(': SV_DispatchThreadID) {', ': SV_DispatchThreadID)\n{'));
    writeAsset('NamespaceBindings.hlsl', source => source
        .replace('namespace First {', 'namespace First {\ntypedef float FirstValue;')
        .replace('static const float Shade = 7;', 'static const FirstValue Shade=7;  ')
        .replace('struct Payload { float nestedValue;', 'typedef float NestedValue;\nstruct Payload { NestedValue nestedValue;')
        .replace('float NamespaceShade()', 'FirstValue NamespaceShade()').trimEnd());
    writeFileSync(join(assets, 'Range.hlsl'), 'void F() {\r\nif (true) {\r\nx=1;  \r\nx+=2;\r\n}\r\n}');

    run(code, [
        '--user-data-dir=' + join(temp, 'profile'), '--extensions-dir=' + join(temp, 'extensions'),
        '--disable-extensions', '--disable-updates', '--disable-workspace-trust',
        '--extensionDevelopmentPath=' + extension, '--extensionTestsPath=' + join(__dirname, 'editorconfig-outline.cjs'), project,
    ], 120000);

    if (unity) {
        mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
        mkdirSync(join(project, 'Packages'));
        mkdirSync(join(assets, 'Editor'));
        writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
        writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
        copyFileSync(join(fixtures, 'Editor/HlslNamespaceBindingSmoke.cs'), join(assets, 'Editor/HlslNamespaceBindingSmoke.cs'));
        run(unity, ['-batchmode', '-noUpm', '-quit', '-projectPath', project,
            '-executeMethod', 'HlslNamespaceBindingSmoke.Run', '-logFile', log], 300000);
        const output = readFileSync(log, 'utf8').split(/\r?\n/);
        for (const marker of [
            'UNITY_HLSL_NAMESPACE_BINDING_SHADER NamespaceBinding RGBA=56,255,0,255',
            'UNITY_HLSL_NAMESPACE_BINDING_COMPUTE ObserveNamespace value=59',
            'UNITY_HLSL_NAMESPACE_BINDING_PASS ' + version,
        ]) {
            if (!output.includes(marker)) throw new Error('Missing Unity result: ' + marker);
            console.log(marker);
        }
    }
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
