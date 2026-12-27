import * as vscode from 'vscode';
import {formatShader, type FormatOptions} from './shaderFormat';
import {shaderEditorConfig, type ShaderFormatPreferences} from './shaderEditorConfig';
import {shaderTagsFormattingEdits} from './shaderTagsFormatting';

function explicitValue<T>(config: vscode.WorkspaceConfiguration, key: string): T | undefined {
    const setting = config.inspect<T>(key);
    return setting?.workspaceFolderLanguageValue ?? setting?.workspaceLanguageValue ?? setting?.globalLanguageValue ??
        setting?.workspaceFolderValue ?? setting?.workspaceValue ?? setting?.globalValue;
}

async function formatPreferences(document: vscode.TextDocument): Promise<ShaderFormatPreferences> {
    const scope = {uri: document.uri, languageId: document.languageId};
    const preferences = await shaderEditorConfig(document.uri.fsPath);
    const editor = vscode.workspace.getConfiguration('editor', scope);
    const files = vscode.workspace.getConfiguration('files', scope);
    const shader = vscode.workspace.getConfiguration('unityShaderAda.formatting', scope);
    const finalNewline = explicitValue<boolean>(files, 'insertFinalNewline');
    const newline = explicitValue<string>(files, 'eol');

    return {
        tabSize: preferences.tabSize === undefined ? undefined : explicitValue<number>(editor, 'tabSize') ?? preferences.tabSize,
        insertSpaces: preferences.insertSpaces === undefined ? undefined : explicitValue<boolean>(editor, 'insertSpaces') ?? preferences.insertSpaces,
        trimTrailingWhitespace: explicitValue<boolean>(files, 'trimTrailingWhitespace') ?? preferences.trimTrailingWhitespace,
        insertFinalNewline: finalNewline === undefined ? preferences.insertFinalNewline : finalNewline || undefined,
        newline: newline === undefined ? preferences.newline : newline === '\n' || newline === '\r\n' ? newline : undefined,
        tagsSingleLine: explicitValue<boolean>(shader, 'tagsSingleLine') ?? preferences.tagsSingleLine ?? shader.get('tagsSingleLine'),
        indentCbuffer: explicitValue<boolean>(shader, 'indentCbuffer') ?? preferences.indentCbuffer ?? shader.get('indentCbuffer'),
        indentIncludeGuard: explicitValue<boolean>(shader, 'indentIncludeGuard') ?? preferences.indentIncludeGuard ?? shader.get('indentIncludeGuard'),
        preprocessorStyle: explicitValue<FormatOptions['preprocessorStyle']>(shader, 'preprocessorStyle') ??
            preferences.preprocessorStyle ?? shader.get('preprocessorStyle'),
        braceStyle: explicitValue<FormatOptions['braceStyle']>(shader, 'braceStyle') ?? preferences.braceStyle ?? shader.get('braceStyle'),
        spaceAroundAssignment: explicitValue<boolean>(shader, 'spaceAroundAssignment') ??
            preferences.spaceAroundAssignment ?? shader.get('spaceAroundAssignment'),
    };
}

function changedLines(document: vscode.TextDocument, current: string, formatted: string, bounds: vscode.Range) {
    if (current === formatted) return [];
    const before = current.split(/\r\n|\n|\r/);
    const after = formatted.split(/\r\n|\n|\r/);
    if (before.length !== after.length) {
        const start = document.offsetAt(bounds.start);
        const end = document.offsetAt(bounds.end);
        return [vscode.TextEdit.replace(bounds, formatted.slice(start, formatted.length - (current.length - end)))];
    }

    const edits: vscode.TextEdit[] = [];
    for (const [line, original] of before.entries()) {
        const result = after[line];
        if (original === result) continue;
        let start = 0;
        while (start < original.length && original[start] === result[start]) start++;
        let beforeEnd = original.length;
        let afterEnd = result.length;
        while (beforeEnd > start && afterEnd > start && original[beforeEnd - 1] === result[afterEnd - 1]) {
            beforeEnd--;
            afterEnd--;
        }
        edits.push(vscode.TextEdit.replace(new vscode.Range(line, start, line, beforeEnd), result.slice(start, afterEnd)));
    }
    return edits;
}

async function formattingEdits(document: vscode.TextDocument, editorOptions: vscode.FormattingOptions,
    token: vscode.CancellationToken, selection?: vscode.Range): Promise<vscode.TextEdit[]> {
    const current = document.getText();
    const version = document.version;
    const preferences = await formatPreferences(document);
    if (token.isCancellationRequested || document.version !== version) return [];
    const shaderlab = document.languageId !== 'hlsl';
    const includeFile = !shaderlab && /\.(?:cginc|hlsli?|hlslinc)$/i.test(document.uri.fsPath);
    const startLine = selection && selection.start.line + Number(selection.start.character > 0);
    const endLine = selection && selection.end.line - Number(selection.end.character === 0 ||
        selection.end.character < document.lineAt(selection.end.line).text.length);
    if (selection && (selection.isEmpty || startLine! > endLine!)) return [];

    const start = startLine === undefined ? 0 : document.offsetAt(new vscode.Position(startLine, 0));
    const end = selection ? Math.min(document.offsetAt(new vscode.Position(endLine! + 1, 0)), document.offsetAt(selection.end)) : current.length;
    const bounds = new vscode.Range(document.positionAt(start), document.positionAt(end));
    const tags = shaderlab && preferences.tagsSingleLine ? shaderTagsFormattingEdits(current).filter(edit =>
        edit.start >= start && edit.end <= end) : [];
    let withTags = current;
    let removedLines = 0;
    for (const edit of tags.reverse()) {
        removedLines += document.positionAt(edit.end).line - document.positionAt(edit.start).line;
        withTags = withTags.slice(0, edit.start) + edit.text + withTags.slice(edit.end);
    }
    const currentNewline = document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
    const formatted = formatShader(withTags, {...preferences, shaderlab, startLine, includeFile, newline: currentNewline,
        tabSize: preferences.tabSize ?? editorOptions.tabSize, insertSpaces: preferences.insertSpaces ?? editorOptions.insertSpaces,
        endLine: endLine === undefined ? undefined : endLine - removedLines});
    const edits = changedLines(document, current, formatted, bounds);
    if (!selection && preferences.newline && preferences.newline !== currentNewline) {
        edits.push(vscode.TextEdit.setEndOfLine(preferences.newline === '\r\n' ? vscode.EndOfLine.CRLF : vscode.EndOfLine.LF));
    }
    return edits;
}

export function setupShaderFormatting(context: vscode.ExtensionContext) {
    const selector = ['shaderlab', 'UnityShader', 'hlsl'].map(language => ({scheme: 'file', language}));
    context.subscriptions.push(vscode.languages.registerDocumentFormattingEditProvider(selector,
        {provideDocumentFormattingEdits: (document, options, token) => formattingEdits(document, options, token)}),
    vscode.languages.registerDocumentRangeFormattingEditProvider(selector,
        {provideDocumentRangeFormattingEdits: (document, selection, options, token) => formattingEdits(document, options, token, selection)}));
}
