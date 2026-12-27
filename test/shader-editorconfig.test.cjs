const {test} = require('node:test');
const assert = require('node:assert/strict');
const {mkdtemp, mkdir, rm, writeFile} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {shaderEditorConfig} = require('../out/shaderEditorConfig');

test('reads matching EditorConfig ancestors, root, globs, unset overrides and file defaults', async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'ada-editorconfig-'));
    try {
        const project = join(tmp, 'Project');
        const shaders = join(project, 'Assets', 'Shaders');
        await mkdir(shaders, {recursive: true});
        await writeFile(join(tmp, '.editorconfig'), '[*]\nindent_size = 9\nend_of_line = crlf\n');
        await writeFile(join(project, '.editorconfig'), [
            'root = true', '[*.{shader,compute,hlsl,hlsli}]', 'indent_style = space', 'indent_size = 2',
            'trim_trailing_whitespace = true', 'unity_shader_ada_space_around_assignment = true',
            '[Assets/**/Core[1-2].{hlsl,hlsli}]', 'indent_size = 5', 'unity_shader_ada_brace_style = ATTACH',
        ].join('\n'));
        await writeFile(join(shaders, '.editorconfig'), [
            '[*.compute]', 'indent_style = tab', 'indent_size = tab', 'tab_width = 3',
            'insert_final_newline = true', 'unity_shader_ada_preprocessor_style = flushLeft',
            '[Core1.hlsl]', 'trim_trailing_whitespace = unset', 'unity_shader_ada_space_around_assignment = unset',
            '[Core2.hlsli]', 'indent_size = nonsense', 'unity_shader_ada_brace_style = unknown',
        ].join('\n'));
        const result = await shaderEditorConfig(join(shaders, 'Core1.hlsl'));
        assert.equal(result.insertSpaces, true);
        assert.equal(result.tabSize, 5);
        assert.equal(result.braceStyle, 'attach');
        assert.equal(result.trimTrailingWhitespace, undefined);
        assert.equal(result.spaceAroundAssignment, undefined);
        assert.equal(result.newline, undefined);

        const invalid = await shaderEditorConfig(join(shaders, 'Core2.hlsli'));
        assert.equal(invalid.tabSize, undefined);
        assert.equal(invalid.braceStyle, undefined);
        assert.equal(invalid.spaceAroundAssignment, true);

        const kernel = await shaderEditorConfig(join(shaders, 'Kernel.compute'));
        assert.equal(kernel.insertSpaces, false);
        assert.equal(kernel.tabSize, 3);
        assert.equal(kernel.preprocessorStyle, 'flushLeft');
        assert.equal(kernel.insertFinalNewline, true);
        assert.equal(kernel.trimTrailingWhitespace, true);

        const shader = await shaderEditorConfig(join(project, 'Assets', 'Pass.shader'));
        assert.equal(shader.tabSize, 2);
        assert.equal(shader.newline, undefined);
        assert.equal(shader.braceStyle, undefined);
        const unrelated = await shaderEditorConfig(join(project, 'note.txt'));
        assert.ok(Object.values(unrelated).every(value => value === undefined));

        await writeFile(join(shaders, '.editorconfig'), '[*.compute]\nindent_size = 6\n');
        assert.equal((await shaderEditorConfig(join(shaders, 'Kernel.compute'))).tabSize, 6);
    } finally {
        await rm(tmp, {recursive: true, force: true});
    }
});
