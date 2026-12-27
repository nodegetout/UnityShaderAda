import * as vscode from 'vscode';
import {generateHlslDocComment} from './hlslDocGeneration';

export function setupHlslDocEditor(context: vscode.ExtensionContext) {
    context.subscriptions.push(vscode.workspace.onDidChangeTextDocument(async event => {
        const {document, reason, contentChanges} = event;
        const editor = vscode.window.activeTextEditor;
        if (reason || !editor || editor.document !== document || document.uri.scheme !== 'file' ||
            !['hlsl', 'shaderlab', 'UnityShader'].includes(document.languageId) || editor.selections.length !== 1 ||
            contentChanges.length !== 1) return;
        const [change] = contentChanges;
        if (change.rangeLength || (change.text !== '/' && change.text !== '*')) return;
        const version = document.version;
        const update = generateHlslDocComment(document.getText(), change.rangeOffset + change.text.length,
            document.languageId !== 'hlsl');
        if (!update) return;
        const range = new vscode.Range(document.positionAt(update.start), document.positionAt(update.end));
        const applied = await editor.edit(builder => builder.replace(range, update.text), {undoStopBefore: false, undoStopAfter: true});
        if (!applied || document.version !== version + 1 || vscode.window.activeTextEditor !== editor || !editor.selection.isEmpty) return;
        const current = document.offsetAt(editor.selection.active);
        if (current < update.start || current > update.start + update.text.length) return;
        const cursor = document.positionAt(update.cursor);
        editor.selection = new vscode.Selection(cursor, cursor);
    }));
}
