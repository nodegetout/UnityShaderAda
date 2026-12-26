const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

const source = `Shader "Fixture/ForwardPlus" {
    SubShader {
        Tags { "RenderPipeline" = "UniversalPipeline" }
        Pass {
            HLSLPROGRAM
            #include "MissingFixture.hlsl"
            // #pragma multi_compile _ _FORWARD_PLUS
            #pragma multi_compile_fragment _ _FORWARD_PLUS
            #pragma shader_feature_local _FORWARD_PLUS
            ENDHLSL
        }
    }
    SubShader {
        Tags { "RenderPipeline" = "HDRenderPipeline" }
        Pass {
            HLSLPROGRAM
            #pragma multi_compile _ _FORWARD_PLUS
            ENDHLSL
        }
    }
}`;

const env = {...process.env};
delete env.ELECTRON_RUN_AS_NODE;
const code = env.VSCODE_EXECUTABLE || '/Applications/Visual Studio Code.app/Contents/MacOS/Code';
for (const [editor, packageVersion, warning] of [
    ['6000.0.0f1', '17.0.3', 0],
    ['6000.1.0f1', '17.1.2', 1]
]) {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ada-fp-'));
    const project = path.join(temp, 'project');

    function write(name, content) {
        const file = path.join(project, name);
        fs.mkdirSync(path.dirname(file), {recursive: true});
        fs.writeFileSync(file, content);
    }

    try {
        write('Assets/ForwardPlus.shader', source);
        write('ProjectSettings/ProjectVersion.txt', 'm_EditorVersion: ' + editor + '\n');
        write('Packages/packages-lock.json', JSON.stringify({
            dependencies: {
                'com.unity.render-pipelines.universal': {
                    source: 'registry', url: 'https://packages.unity.com', version: packageVersion
                }
            }
        }));
        const result = spawnSync(code, [
            '--user-data-dir=' + path.join(temp, 'profile'),
            '--extensions-dir=' + path.join(temp, 'extensions'),
            '--disable-updates', '--disable-extensions', '--disable-workspace-trust',
            '--extensionDevelopmentPath=' + path.resolve(__dirname, '../..'),
            '--extensionTestsPath=' + path.join(__dirname, 'forward-plus.cjs'), project
        ], {
            env: {...env, ADA_EXPECT_FORWARD_PLUS_WARNING: String(warning)},
            stdio: 'inherit', timeout: 120000
        });
        if (result.error) throw result.error;
        if (result.status !== 0) throw new Error('Failed matrix case: ' + editor + ' / ' + packageVersion);
        console.log('PASS ' + editor + ' / URP ' + packageVersion);
    } finally {
        fs.rmSync(temp, {recursive: true, force: true, maxRetries: 3});
    }
}
