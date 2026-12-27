const {spawnSync} = require('node:child_process');
const {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join, resolve} = require('node:path');

const [executable, version, noUpm, ...extra] = process.argv.slice(2);
if (!executable || !/^\d+\.\d+\.\d+[abfp]\d+$/.test(version ?? '') ||
    (noUpm !== undefined && noUpm !== '-noUpm') || extra.length) {
    throw new Error('Usage: node tests/unity-hlsl-named-types/run.cjs /path/to/Unity VERSION [-noUpm]');
}

const plainEnum = 'enum Palette { Red = 1, Green = 2 };';
const namespaceDefinition = `namespace TintSpace {
    static const float Shade = 1;
    struct Payload { float value; };
    float Read(Payload payload) { return payload.value; }
}`;
const cases = {
    Control: ['struct Payload { float value; };', 'Payload payload; payload.value = 1; return payload.value;'],
    BareEnum: [plainEnum, 'Palette color = Red; return (float)color;'],
    QualifiedEnum: [plainEnum, 'Palette color = Palette::Red; return (float)color;'],
    ScopedEnumClass: ['enum class Palette { Red = 1, Green = 2 };', 'Palette color = Palette::Red; return (float)color;'],
    ScopedEnumStruct: ['enum struct Palette { Red = 1, Green = 2 };', 'Palette color = Palette::Red; return (float)color;'],
    NamespaceGlobal: [namespaceDefinition, 'return TintSpace::Shade;'],
    NamespaceStruct: [namespaceDefinition, 'TintSpace::Payload payload; payload.value = 1; return TintSpace::Read(payload);'],
    NamespaceAlias: [namespaceDefinition + '\nnamespace Alternate = TintSpace;', 'return Alternate::Shade;'],
    StructTypedef: ['struct Payload { float value; };\ntypedef Payload PayloadAlias;', 'PayloadAlias payload; payload.value = 1; return payload.value;'],
    StructUsingAlias: ['struct Payload { float value; };\nusing PayloadAlias = Payload;', 'PayloadAlias payload; payload.value = 1; return payload.value;'],
    NamespacedTypedef: [namespaceDefinition + '\ntypedef TintSpace::Payload PayloadAlias;', 'PayloadAlias payload; payload.value = 1; return TintSpace::Read(payload);'],
};

function shaderSource(name, [declarations, body]) {
    return `Shader "Hidden/UnityShaderAda/NamedTypes/${name}" {
    SubShader {
        Pass {
            Name "ObserveNamedTypes"
            ZTest Always ZWrite Off Cull Off
            HLSLPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #pragma target 4.5
            #include "UnityCG.cginc"
            ${declarations}
            float Probe() { ${body} }
            float4 frag(v2f_img input) : SV_Target { return float4(0, Probe(), 0, 1); }
            ENDHLSL
        }
    }
    Fallback Off
}
`;
}

const temp = mkdtempSync(join(tmpdir(), 'ada-unity-hlsl-named-types-matrix-'));
const project = join(temp, 'project');
const assets = join(project, 'Assets');
const log = join(temp, 'Editor.log');

try {
    mkdirSync(join(project, 'ProjectSettings'), {recursive: true});
    mkdirSync(join(project, 'Packages'));
    mkdirSync(join(assets, 'Editor'), {recursive: true});
    writeFileSync(join(project, 'ProjectSettings', 'ProjectVersion.txt'), 'm_EditorVersion: ' + version + '\n');
    writeFileSync(join(project, 'Packages', 'manifest.json'), '{"dependencies":{}}\n');
    writeFileSync(join(project, 'NamedTypeCases.json'), JSON.stringify({names: Object.keys(cases)}));
    for (const [name, directives] of Object.entries(cases)) {
        writeFileSync(join(assets, name + '.shader'), shaderSource(name, directives));
    }
    copyFileSync(join(__dirname, 'NamedTypesSmoke.cs'), join(assets, 'Editor', 'NamedTypesSmoke.cs'));

    const args = [
        '-batchmode', '-projectPath', project,
        '-executeMethod', 'NamedTypesSmoke.Run', '-logFile', log,
        ...(noUpm ? ['-noUpm', '-quit'] : []),
    ];
    const child = spawnSync(resolve(executable), args, {stdio: 'inherit', timeout: 300000});
    if (child.error) throw child.error;
    if (child.status !== 0) throw new Error('Unity exited with ' + (child.status ?? child.signal));

    const lines = readFileSync(log, 'utf8').split(/\r?\n/);
    const expected = ['UNITY_NAMED_TYPES_DEVICE ' + version + ' Metal', 'UNITY_NAMED_TYPES_PASS ' + version];
    for (const marker of expected) {
        if (!lines.includes(marker)) throw new Error('Missing expected Unity result: ' + marker);
    }
    const rejected = new Map([
        ['BareEnum', 'enum'], ['QualifiedEnum', 'enum'], ['ScopedEnumClass', 'enum'],
        ['ScopedEnumStruct', 'enum'], ['NamespaceAlias', '='], ['StructUsingAlias', 'using'],
    ]);
    for (const name of Object.keys(cases)) {
        const prefix = 'UNITY_NAMED_TYPES_CASE ' + name + ' ';
        const results = lines.filter(line => line.startsWith(prefix));
        if (results.length !== 1)
            throw new Error('Missing or ambiguous result for ' + name + ': ' + results.join('; '));
        const token = rejected.get(name);
        if (token === undefined) {
            if (!results[0].endsWith(' error=False pixel=0,255,0,255'))
                throw new Error('Expected green pixel: ' + results[0]);
        } else {
            const diagnostic = 'UNITY_NAMED_TYPES_COMPILER ' + name + ' Error Metal ';
            if (!results[0].endsWith(' error=True') ||
                !lines.some(line => line.startsWith(diagnostic) && line.includes("unexpected token '" + token + "'")))
                throw new Error('Expected Metal compiler rejection at ' + token + ': ' + results[0]);
        }
    }
    for (const line of lines.filter(line => line.startsWith('UNITY_NAMED_TYPES_'))) console.log(line);
    rmSync(temp, {recursive: true, force: true});
} catch (error) {
    console.error('Test project and logs retained at ' + temp);
    throw error;
}
