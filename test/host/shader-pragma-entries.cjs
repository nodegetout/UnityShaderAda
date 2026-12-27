const assert = require('node:assert/strict');
const {readFileSync, realpathSync} = require('node:fs');
const {setTimeout: delay} = require('node:timers/promises');
const vscode = require('vscode');

const label = item => typeof item.label === 'string' ? item.label : item.label.label;

function pragmaToken(doc, directive, token, occurrence = 0) {
    const lines = doc.getText().split('\n');
    const matches = lines.flatMap((line, index) => line.includes(directive) ? [index] : []);
    const line = matches[occurrence];
    assert.notEqual(line, undefined, directive + ' occurrence ' + occurrence);
    const column = lines[line].lastIndexOf(token);
    assert.ok(column >= 0, token);
    return new vscode.Range(line, column, line, column + token.length);
}

async function provider(command, doc, position) {
    const deadline = Date.now() + 8000;
    for (let attempt = 1; ; attempt++) {
        try {
            return await vscode.commands.executeCommand(command, doc.uri, position);
        } catch (error) {
            const cancelled = error instanceof vscode.CancellationError ||
                (error?.name === 'Canceled' && error?.message === 'Canceled') ||
                error?.message === 'Canceled: Canceled';
            if (!cancelled) throw error;
            if (attempt >= 4 || Date.now() >= deadline)
                throw new Error(command + ' canceled at ' + doc.fileName + ':' + (position.line + 1), {cause: error});
            await delay(125 * attempt);
        }
    }
}

async function expectDefinition(doc, range, target, name) {
    const locations = await provider('vscode.executeDefinitionProvider', doc, range.start.translate(0, 1)) ?? [];
    assert.equal(locations.length, 1, name);
    const [location] = locations;
    assert.equal(realpathSync(location.uri.fsPath), realpathSync(target.uri.fsPath));
    assert.equal(target.getText(location.range), name);
    assert.match(target.lineAt(location.range.start.line).text, new RegExp('\\b' + name + '\\('));
}

async function expectCompletion(doc, range, expected) {
    const items = (await provider('vscode.executeCompletionItemProvider', doc, range.start))?.items ?? [];
    const names = items.map(label);
    for (const name of expected) assert.ok(names.includes(name), name);
    assert.ok(items.every(item => item.kind === vscode.CompletionItemKind.Function), names.join(', '));
    for (const name of ['MaterialValue', 'Input', 'FEATURE_VALUE']) assert.ok(!names.includes(name), name);
}

async function expectMissing(doc, expected) {
    const key = range => [range.start.line, range.start.character, range.end.line, range.end.character].join(':');
    const wanted = expected.map(key).sort();
    const end = Date.now() + 10000;
    let diagnostics;
    let actual;
    do {
        diagnostics = vscode.languages.getDiagnostics(doc.uri).filter(item =>
            item.source === 'UnityShaderAda' && /Entry function not found/i.test(item.message));
        actual = diagnostics.map(item => key(item.range)).sort();
        if (JSON.stringify(actual) === JSON.stringify(wanted)) break;
        await delay(75);
    } while (Date.now() < end);
    assert.deepEqual(actual, wanted,
        doc.fileName + ': ' + diagnostics.map(item => doc.getText(item.range) + ' → ' + item.message).join(', '));
    for (const item of diagnostics) {
        assert.equal(item.severity, vscode.DiagnosticSeverity.Warning);
        assert.ok(item.message.includes(doc.getText(item.range)), item.message);
    }
}

exports.run = async () => {
    const root = vscode.workspace.workspaceFolders[0].uri;
    const open = file => vscode.workspace.openTextDocument(vscode.Uri.joinPath(root, 'Assets', file));
    const [surface, modifiers, stages] = await Promise.all([
        'SurfaceEntries.shader', 'SurfaceModifiers.cginc', 'StageEntries.shader',
    ].map(open));
    const files = [surface, modifiers, stages].map(doc => [doc, doc.version, readFileSync(doc.uri.fsPath)]);
    await vscode.workspace.getConfiguration('editor').update(
        'wordBasedSuggestions', 'off', vscode.ConfigurationTarget.Workspace);
    await vscode.extensions.getExtension('nodegetout.unity-shader-ada').activate();

    await vscode.window.showTextDocument(surface);
    const validSurface = '#pragma surface Paint Lambert vertex:Adjust finalcolor:Tint ';
    const vertex = pragmaToken(surface, validSurface, 'Adjust');
    const color = pragmaToken(surface, validSurface, 'Tint');
    await expectDefinition(surface, pragmaToken(surface, validSurface, 'Paint'), surface, 'Paint');
    await expectDefinition(surface, vertex, modifiers, 'Adjust');
    await expectDefinition(surface, color, modifiers, 'Tint');
    const callbackNames = ['Adjust', 'Tint', 'AdjustLocal', 'TintLocal'];
    await expectCompletion(surface, vertex, callbackNames);
    await expectCompletion(surface, color, callbackNames);
    const alpha = pragmaToken(surface, validSurface, 'fade');
    const alphaItems = (await provider('vscode.executeCompletionItemProvider', surface, alpha.start))?.items ?? [];
    assert.ok(!alphaItems.some(item => item.kind === vscode.CompletionItemKind.Function || callbackNames.includes(label(item))),
        'alpha: expects a Surface option value and should not offer shader functions');
    await expectMissing(surface, [
        pragmaToken(surface, 'vertex:Adjsut finalcolor:Tnit', 'Adjsut'),
        pragmaToken(surface, 'vertex:Adjsut finalcolor:Tnit', 'Tnit'),
        pragmaToken(surface, validSurface, 'Adjust', 1),
        pragmaToken(surface, validSurface, 'Tint', 1),
    ]);
    const otherOptions = ['Lambert', 'fade', 'deferred', 'keepalpha'];
    for (const name of otherOptions) {
        const range = pragmaToken(surface, validSurface, name);
        assert.deepEqual(await provider('vscode.executeDefinitionProvider', surface, range.start.translate(0, 1)) ?? [],
            [], 'Non-function Surface token ' + name);
    }

    await vscode.window.showTextDocument(stages);
    for (const [stage, name] of [['geometry', 'GeometryMain'], ['hull', 'HullMain'], ['domain', 'DomainMain']]) {
        const range = pragmaToken(stages, '#pragma ' + stage + ' ' + name, name);
        await expectDefinition(stages, range, stages, name);
    }
    const outOfScope = pragmaToken(stages, '#pragma geometry GeometryMain', 'GeometryMain', 1);
    await expectMissing(stages, [
        outOfScope,
        pragmaToken(stages, '#pragma hull HullMian', 'HullMian'),
        pragmaToken(stages, '#pragma domain DomainMian', 'DomainMian'),
    ]);
    assert.deepEqual(await provider('vscode.executeDefinitionProvider', stages, outOfScope.start.translate(0, 1)) ?? [], []);

    for (const [doc, version, original] of files) {
        assert.equal(doc.version, version);
        assert.equal(doc.isDirty, false);
        assert.deepEqual(readFileSync(doc.uri.fsPath), original);
    }
    console.log('ADA_CHECK Surface modifier and geometry/hull/domain pragma navigation, function completion, option exclusion and exact program-scoped warnings');
};
