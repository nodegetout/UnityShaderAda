const {test} = require('node:test');
const assert = require('node:assert/strict');
const {shaderReferences, canonicalUsePass} = require('../out/shaderReferences');

test('indexes scoped Shader and Pass names with exact UTF-16 ranges', () => {
    const source = `// 🧪 Fallback "Ignore"
Shader "Unity/Example" {
    Properties { _Texture ("Fallback", 2D) = "Property" {} }
    SubShader {
        UsePass "Other/Sub/forward"
        UsePass "Other/Sub/forward"
        Pass {
            Name "fOrWaRd"
            HLSLPROGRAM
            Name "Ignored"
            ENDHLSL
        }
        Pass { Name "FORWARD" }
    }
    Fallback "Other/Sub"
    Fallback Off
}`;
    const result = shaderReferences(source);
    const entries = records => records.map(record => [
        record.kind, record.name, source.slice(record.start, record.end)
    ]);
    assert.deepEqual(entries(result.declarations), [
        ['shader', 'Unity/Example', 'Unity/Example'],
        ['pass', 'Unity/Example/FORWARD', 'fOrWaRd'],
    ]);
    assert.deepEqual(entries(result.references), [
        ['usePass', 'Other/Sub/FORWARD', 'Other/Sub/forward'],
        ['usePass', 'Other/Sub/FORWARD', 'Other/Sub/forward'],
        ['fallback', 'Other/Sub', 'Other/Sub'],
    ]);
    assert.notEqual(result.references[0].start, result.references[1].start);
    assert.equal(canonicalUsePass('Case/Sensitive/pAsS'), 'Case/Sensitive/PASS');
});
