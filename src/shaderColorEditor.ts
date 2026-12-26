import * as vscode from 'vscode';
import {shaderColors} from './shaderColors';

export function setupShaderColorEditor(context: vscode.ExtensionContext) {
    const selector = ['shaderlab', 'UnityShader'].map(language => ({language}));
    context.subscriptions.push(vscode.languages.registerColorProvider(selector, {
        provideDocumentColors(document) {
            return shaderColors(document.getText()).map(({start, end, color}) =>
                new vscode.ColorInformation(new vscode.Range(document.positionAt(start), document.positionAt(end)),
                    new vscode.Color(color.red, color.green, color.blue, color.alpha)));
        },
        provideColorPresentations(color, {document, range}) {
            const values = [color.red, color.green, color.blue, color.alpha];
            if (values.some(value => !Number.isFinite(value) || value < 0 || value > 1)) return [];
            const source = document.getText();
            const start = document.offsetAt(range.start);
            const end = document.offsetAt(range.end);
            const current = shaderColors(source).find(tuple => tuple.start === start && tuple.end === end);
            if (!current) return [];

            const {red, green, blue, alpha} = current.color;
            const original = [red, green, blue, alpha];
            const formatted = values.map(value => String(Number(value.toFixed(6))));
            let replacement = source.slice(start, end);
            for (let index = current.channels.length - 1; index >= 0; index--) {
                if (values[index] === original[index]) continue;
                const channel = current.channels[index];
                replacement = replacement.slice(0, channel.start - start) + formatted[index] + replacement.slice(channel.end - start);
            }
            const label = '(' + formatted.join(', ') + ')';
            const presentation = new vscode.ColorPresentation(label);
            presentation.textEdit = vscode.TextEdit.replace(range, replacement);
            return [presentation];
        }
    }));
}
