const assert = require('node:assert/strict');
const {test} = require('node:test');
const {parseUnityShaderLog} = require('../out/unityShaderLog');

test('extracts source-located Unity shader diagnostics and deduplicates repeated reports', () => {
    const surface = "Shader error in 'Hidden/UnityShaderAssist/SurfaceSmoke': Surface shaders are no longer supported. Unity 6.7 is the last version that supports them. Please visit https://docs.unity3d.com/Manual/urp/urp-shaders/birp-urp-custom-shader-upgrade-guide.html for additional information. at Assets/Smoke.shader(6)";
    const text = [
        "Shader error in 'Hidden/UnityShaderAssist/SurfaceSmoke': Parse error: syntax error, unexpected '}' at line 14",
        surface,
        "Shader warning in 'Hidden/UnityShaderAssist/SurfaceSmoke': Both vertex and fragment programs must be present in a shader snippet. Excluding it from compilation. at line 5",
        surface,
        "Surface fixture compiler Warning: Surface shaders are deprecated. Unity 6.7 is the last version that supports them.",
        "Shader warning in 'Samples/One': declaration shadows a variable at Packages/com.example/Shader (Forward).hlsl:9:2 (on metal)",
        "Shader error in 'Samples/Two': error at token ')' at \"C:\\Work Space\\Assets\\Forward (Test).shader\"(18, 4) (on d3d11)",
        "Shader error in 'Samples/Two': error at token ')' at \"C:\\Work Space\\Assets\\Forward (Test).shader\"(18, 4) (on metal)",
        "Shader error in 'Samples/One': invalid line number at Assets/Foo.shader(0)",
        "Assets/Game.cs(1,1): error CS0000: unrelated script error",
    ].join('\r\n');
    const results = parseUnityShaderLog(text);
    assert.deepEqual(results, [
        {file:'Assets/Smoke.shader',line:6,message:surface.split(': ').slice(1).join(': ').split(' at Assets/')[0],severity:'error'},
        {file:'Packages/com.example/Shader (Forward).hlsl',line:9,column:2,message:'declaration shadows a variable',severity:'warning'},
        {file:'C:\\Work Space\\Assets\\Forward (Test).shader',line:18,column:4,message:"error at token ')'",severity:'error'},
    ]);
});
