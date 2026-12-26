// Reproduce a legacy Unity project with the actual Unity Registry package tarballs.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const assert = require('node:assert/strict');

const archives = process.argv.slice(2);
assert.equal(archives.length, 2, 'Pass URP 7.3.1 and Core 7.3.1 .tgz paths, in that order');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ada-urp7-'));
const project = path.join(temp, 'project');
const cache = path.join(project, 'Library/PackageCache');
const version = '7.3.1';

function write(name, content) {
    const file = path.join(project, name);
    fs.mkdirSync(path.dirname(file), {recursive: true});
    fs.writeFileSync(file, content);
}

try {
    const packageIds = ['universal', 'core'].map(id => 'com.unity.render-pipelines.' + id);
    for (const [index, id] of packageIds.entries()) {
        const destination = path.join(cache, id + '@' + version);
        fs.mkdirSync(destination, {recursive: true});
        const extraction = spawnSync('tar', ['-xf', archives[index], '-C', destination, '--strip-components=1'], {stdio: 'inherit'});
        if (extraction.error) throw extraction.error;
        assert.equal(extraction.status, 0);
        const pkg = JSON.parse(fs.readFileSync(path.join(destination, 'package.json'), 'utf8'));
        assert.equal(pkg.name, id);
        assert.equal(pkg.version, version);
    }
    write('ProjectSettings/ProjectVersion.txt', 'm_EditorVersion: 2019.4.41f2\n');
    write('Packages/manifest.json', JSON.stringify({dependencies: Object.fromEntries(packageIds.map(id => [id, version]))}));
    write('Assets/Math.hlsl', 'float4 ApplyTransform(float4 p) { return p; }\n');
    write('Assets/Example.shader', [
        'Shader "Example/LegacyURP" { SubShader {',
        'Tags { "RenderPipeline" = "UniversalPipeline" }',
        'Pass { HLSLPROGRAM',
        '#pragma vertex vert',
        '#pragma fragment frag',
        '#include "Math.hlsl"',
        '#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"',
        'float4 vert(float4 p : POSITION) : SV_POSITION {',
        '    return ApplyTransform(p) + TransformObjectToHClip(p.xyz);',
        '}',
        'float4 frag() : SV_Target { return 1; }',
        'ENDHLSL } } }'
    ].join('\n'));
    const env = {...process.env,
        ADA_LIBRARY_SYMBOL: 'TransformObjectToHClip',
        ADA_LIBRARY_FILE: 'SpaceTransforms.hlsl',
        ADA_EDITOR_ROOT: path.join(cache, packageIds[1] + '@' + version) + path.sep
    };
    delete env.ELECTRON_RUN_AS_NODE;
    const code = env.VSCODE_EXECUTABLE || '/Applications/Visual Studio Code.app/Contents/MacOS/Code';
    const result = spawnSync(code, [
        '--user-data-dir=' + path.join(temp, 'profile'), '--extensions-dir=' + path.join(temp, 'extensions'),
        '--disable-updates', '--disable-extensions', '--disable-workspace-trust',
        '--extensionDevelopmentPath=' + path.resolve(__dirname, '../..'),
        '--extensionTestsPath=' + path.join(__dirname, 'navigation.cjs'), project
    ], {env, stdio: 'inherit', timeout: 120000});
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
} finally {
    fs.rmSync(temp, {recursive: true, force: true, maxRetries: 3});
}
