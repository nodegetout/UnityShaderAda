const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'unityshaderada-vscode-'));
const project = path.join(temp, 'project');
const env = {...process.env};
const version = env.ADA_UNITY_VERSION;
const builtin = {
    symbol: 'UnityObjectToClipPos', call: 'UnityObjectToClipPos(p.xyz)',
    include: 'UnityCG.cginc', definition: 'UnityShaderUtilities.cginc'
};
const urp = {
    package: 'universal', version: env.ADA_URP_VERSION,
    symbol: 'TransformObjectToHClip', call: 'TransformObjectToHClip(p.xyz)',
    include: 'Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl',
    definition: 'SpaceTransforms.hlsl'
};
const hdrp = {
    package: 'high-definition', version: env.ADA_HDRP_VERSION,
    symbol: 'GetObjectAbsolutePositionWS', call: 'float4(GetObjectAbsolutePositionWS(), 1.0)',
    include: 'Packages/com.unity.render-pipelines.high-definition/Runtime/ShaderLibrary/ShaderVariables.hlsl',
    definition: 'ShaderVariablesFunctions.hlsl'
};
const pipeline = [hdrp, urp].find(item => item.version) || builtin;
const root = path.resolve(__dirname, '../..');
function write(name, content) {
    const file = path.join(project, name);
    fs.mkdirSync(path.dirname(file), {recursive:true});
    fs.writeFileSync(file, content);
}

try {
    write('Assets/Math.hlsl', 'float4 ApplyTransform(float4 p) { return p; }\n');
    if (env.ADA_HLSL_FUNCTION_TEST) {
        for (const name of ['ScalarConsumer.shader', 'VectorConsumer.shader', 'IndependentConsumer.shader',
            'Geometry/Color.hlsl', 'Geometry/Bridge.hlsl']) {
            write('Assets/' + name, fs.readFileSync(path.join(root, 'tests/unity-hlsl-function-rename/Assets', name), 'utf8'));
        }
    }
    if (env.ADA_HLSL_LOCAL_TEST) {
        for (const name of ['HlslLocalRename.shader', 'Shared.hlsl']) {
            write('Assets/' + name, fs.readFileSync(path.join(root, 'tests/unity-hlsl-local-rename/Assets', name), 'utf8'));
        }
        write('Assets/ExtraConsumer.compute', [
            '#pragma kernel Test RENAMED_BY_COMPUTE=1', '#include "Shared.hlsl"', 'RWStructuredBuffer<uint> Result;',
            '[numthreads(1, 1, 1)] void Test(uint3 id : SV_DispatchThreadID) {',
            '    uint oldIndex = id.x;', '    Result[oldIndex] = oldIndex;', '}', ''
        ].join('\n'));
        write('Assets/Ambiguous.hlsl', 'float Conditional(float value) {\n#if FEATURE\nreturn value;\n#else\nreturn value + 1;\n#endif\n}\n');
    }
    if (env.ADA_UNITY_MACRO_TEST) {
        write('Assets/UnityVersion.shader', [
            'Shader "Fixtures/UnityVersion" { SubShader { Pass { HLSLPROGRAM',
            '#if UNITY_VERSION >= 70000000',
            'float VersionTint() { return 0.7; }',
            '#elif UNITY_VERSION >= 60000000',
            'float VersionTint() { return 0.6; }',
            '#else',
            'float VersionTint() { return 0.2; }',
            '#endif',
            '// UNITY_VERSION in a comment',
            'float Frag() : SV_Target { return VersionTint(); }',
            'ENDHLSL } } }'
        ].join('\n'));
    }
    if (env.ADA_SHADERLAB_INSIGHT_TEST) {
        const base = fs.readFileSync(path.join(root, 'tests/unity-live-render/Assets/Preview.shader'), 'utf8');
        write('Assets/RenderState.shader', base
            .replace('    SubShader', '    Properties { _Tint("Blend", Color) = (1, 1, 1, 1) }\n    SubShader')
            .replace('            Name "PREVIEW"', [
                '            Name "PREVIEW"', '            Blend One Zero // keep destination',
                '            BlendOp Add', '            ColorMask RGBA',
                '            Stencil {', '                Ref 1', '                Comp Always',
                '                Pass Keep', '            }'
            ].join('\n')));
    }
    if (env.ADA_COLOR_TEST) {
        write('Assets/PropertyColors.shader', [
            'Shader "Fixtures/PropertyColors" {',
            '    Properties {',
            '        [MainColor] _Tint("Paint (🎨)", Color) = (1, /* green */ 0.5,',
            '            .25, 1)',
            '        [HDR] _Bright("Intensity", Color) = (4, 2, 0.5, 1)',
            '        _Vector("Offset", Vector) = (1, 0.5, 0.25, 1)',
            '    }',
            '    SubShader { Pass {',
            '        HLSLPROGRAM',
            '        #pragma vertex Vert',
            '        #pragma fragment Frag',
            '        float4 Vert(float4 p : POSITION) : SV_POSITION { return p; }',
            '        float4 _Tint;',
            '        float4 Frag() : SV_Target { return _Tint; }',
            '        ENDHLSL',
            '    } }',
            '}', ''
        ].join('\r\n'));
    }
    if (env.ADA_SIGNATURE_TEST) {
        write('Assets/Signatures.hlsl', [
            'float MixFixture(float a, float b) { return a+b; }',
            'float MixFixture(float a, float b, float c) { return a+b+c; }',
            'float InnerFixture(float a, float b) { return a+b; }'
        ].join('\n'));
        write('Assets/Calls.shader', 'Shader "Fixtures/Calls" { SubShader { Pass { HLSLPROGRAM\n#include "Signatures.hlsl"\nfloat Frag() : SV_Target { return MixFixture(1, InnerFixture(2, 3), 4); }\nENDHLSL } } }');
    }
    if (env.ADA_SHADER_NAMES_TEST) {
        write('Assets/Consumer.shader', 'Shader "Fixtures/Consumer" {\nSubShader { UsePass "Fixtures/Source/FORWARD" }\nFallback "Fixtures/Source"\n}\n');
        write('Assets/Source.shader', 'Shader "Fixtures/Source" { SubShader { Pass { Name "Forward" } } }');
    }
    if (env.ADA_COMPUTE_TEST) {
        write('Assets/KernelSmoke.compute', fs.readFileSync(path.join(root, 'tests/unity-compute-import/Assets/KernelSmoke.compute'), 'utf8'));
        write('Assets/Missing.compute', '  #pragma kernel Misspelled\n');
    }
    if (env.ADA_VARIANT_TEST) {
        const fixture = path.join(root, 'tests/unity-variant-import/Assets');
        for (const name of ['VariantSmoke.shader', 'Shared.hlsl'])
            write('Assets/' + name, fs.readFileSync(path.join(fixture, name), 'utf8'));
    }
    if (env.ADA_TARGET_TEST) {
        const shader = path.join(root, 'tests/unity-platform-stage-import/Assets/PlatformStage.shader');
        write('Assets/PlatformStage.shader', fs.readFileSync(shader, 'utf8'));
    }
    if (env.ADA_PREPROCESSOR_TEST) {
        write('Assets/Preprocessor.shader', `Shader "P0/Preprocessor" {
    CGINCLUDE
    #define ROOT_MACRO 1
    #define REMOVED 1
    ENDCG
    SubShader {
        Pass {
            CGPROGRAM
            #define LOCAL_FN(x) (x)
            #undef REMOVED
            #pragma shader_feature_local_fragment _ EFFECT_ON
            #if defined(EFFECT_ON)
            #define BRANCH_ONLY 1
            #endif
            float4 frag() : SV_Target {
                float local = LOCAL_FN(ROOT_MACRO);
                return local;
            }
            // ROOT_MACRO
            ENDCG
        }
        Pass {
            CGPROGRAM
            #pragma multi_compile _ OTHER_PASS
            #define OTHER_MACRO 1
            ENDCG
        }
    }
}`);
    }
    if (env.ADA_ENTRY_TEST) {
        write('Assets/Entries.hlsl', 'float4 included() : SV_Target { return 0; }\n');
        write('Assets/Passes.shader', `Shader "P0/TwoPasses" {
    SubShader {
        Pass { Name "First"
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment included
            #include "Entries.hlsl"
            float4 vert() : SV_POSITION { return 0; }
            ENDHLSL
        }
        Pass { Name "Second"
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment misspelled
            #include "Entries.hlsl"
            float4 vert() : SV_POSITION { return 1; }
            ENDHLSL
        }
    }
}`);
    }
    if (env.ADA_EXTERNAL_TEST) {
        write('Packages/com.example.math/Functions.hlsl', 'float4 ApplyMath(float4 p) { return p; }');
        write('../external/Bridge.hlsl', '#include "Packages/com.example.math/Functions.hlsl"\nfloat4 Bridge(float4 p) { return ApplyMath(p); }');
    }
    if (env.ADA_HOVER_TEST) write('ProjectSettings/GraphicsSettings.asset', 'GraphicsSettings:\n  m_CustomRenderPipeline: {fileID: 0}\n');
    if (env.ADA_SURFACE_TEST) write('Assets/Legacy.shader', 'Shader "Legacy" { SubShader {\nCGPROGRAM\n#pragma surface surf Standard\nstruct Input { float2 uv_MainTex; };\nvoid surf(Input IN, inout SurfaceOutputStandard o) { o.Albedo = 0.5; }\nENDCG\n} }');
    write('Assets/Example.shader', [
        'Shader "Example" { SubShader { Pass { HLSLPROGRAM', '#pragma vertex vert',
        '#include "Math.hlsl"', ...(version ? ['#include "' + pipeline.include + '"'] : []),
        'float4 vert(float4 p : POSITION) : SV_POSITION {',
        ...(version ? ['p = ' + pipeline.call + ';'] : []),
        'return ApplyTransform(p);', '}', 'ENDHLSL } } }'
    ].join('\n'));
    if (version) {
        write('ProjectSettings/ProjectVersion.txt', 'm_EditorVersion: ' + version);
        env.ADA_LIBRARY_SYMBOL = pipeline.symbol;
        env.ADA_LIBRARY_FILE = pipeline.definition;
        env.ADA_EDITOR_ROOT ||= '/Applications/Unity/Hub/Editor/' + version + '/';
    }
    if (pipeline.version) {
        const dependencies = {};
        for (const id of ['core', pipeline.package])
            dependencies['com.unity.render-pipelines.' + id] = {source:'builtin', version:pipeline.version};
        write('Packages/packages-lock.json', JSON.stringify({dependencies}));
    }
    if (env.ADA_UNITY_LANGUAGE_TEST) {
        const unityIntegration = path.join(temp, 'extensions', 'fixture.unity-language');
        fs.mkdirSync(unityIntegration, {recursive: true});
        fs.writeFileSync(path.join(unityIntegration, 'package.json'), JSON.stringify({
            name: 'unity-language', publisher: 'fixture', version: '1.0.0', engines: {vscode: '*'},
            contributes: {languages: [{id: 'UnityShader', extensions: ['.shader']}]}
        }));
        write('.vscode/settings.json', JSON.stringify({ 'files.associations': {'*.shader': 'UnityShader'} }));
    }
    delete env.ELECTRON_RUN_AS_NODE;
    const code = env.VSCODE_EXECUTABLE || '/Applications/Visual Studio Code.app/Contents/MacOS/Code';
    const testFiles = [
        [env.ADA_ENTRY_TEST, 'entries.cjs'],
        [env.ADA_EXTERNAL_TEST, 'external.cjs'],
        [env.ADA_HOVER_TEST, 'hover.cjs'],
        [env.ADA_SURFACE_TEST, 'surface.cjs'],
        [env.ADA_PREPROCESSOR_TEST, 'preprocessor-completion.cjs'],
        [env.ADA_VARIANT_TEST, 'variant-context.cjs'],
        [env.ADA_TARGET_TEST, 'variant-target.cjs'],
        [env.ADA_COMPUTE_TEST, 'compute.cjs'],
        [env.ADA_SHADER_NAMES_TEST, 'shader-names.cjs'],
        [env.ADA_SIGNATURE_TEST, 'signatures.cjs'],
        [env.ADA_HLSL_LOCAL_TEST, 'hlsl-local-rename.cjs'],
        [env.ADA_HLSL_FUNCTION_TEST, 'hlsl-function-rename.cjs'],
        [env.ADA_UNITY_MACRO_TEST, 'unity-version-macro.cjs'],
        [env.ADA_SHADERLAB_INSIGHT_TEST, 'shaderlab-insight.cjs'],
        [env.ADA_COLOR_TEST, 'property-colors.cjs'],
        [env.ADA_TEMPLATE_TEST, 'templates.cjs']
    ];
    const testFile = testFiles.find(([enabled]) => enabled)?.[1] ?? 'navigation.cjs';
    const result = spawnSync(code, [
        '--user-data-dir=' + path.join(temp, 'profile'), '--extensions-dir=' + path.join(temp, 'extensions'),
        '--disable-updates', ...(env.ADA_UNITY_LANGUAGE_TEST ? [] : ['--disable-extensions']), '--disable-workspace-trust',
        '--extensionDevelopmentPath=' + (env.ADA_EXTENSION_ROOT || root),
        '--extensionTestsPath=' + path.join(__dirname, testFile), project
    ], {env, stdio:'inherit', timeout:120000});
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
} finally {
    fs.rmSync(temp, {recursive:true, force:true, maxRetries:3});
}
