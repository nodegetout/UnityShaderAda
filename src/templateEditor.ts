import * as vscode from 'vscode';
import { shaderTemplate, ShaderTemplateKind } from './shaderTemplates';

const choices: {label: string; description?: string; template: ShaderTemplateKind}[] = [
    {label: 'Built-in Unlit Shader', template: 'builtin-unlit'},
    {label: 'Built-in Surface Shader', template: 'builtin-surface'},
    {label: 'Built-in Image Effect Shader', description: 'Graphics.Blit', template: 'builtin-image-effect'},
    {label: 'URP Unlit Shader', template: 'urp-unlit'},
    {label: 'URP Full Screen Pass Shader', description: 'URP 14+', template: 'urp-fullscreen'},
    {label: 'HDRP Unlit Shader', template: 'hdrp-unlit'},
    {label: 'Compute Shader', template: 'compute'}
];

export function setupShaderTemplates(context: vscode.ExtensionContext) {
    context.subscriptions.push(vscode.commands.registerCommand('unityShaderAda.newShader', async (options?: {
        kind: ShaderTemplateKind;
        name?: string;
    }) => {
        const selected = options ? choices.find(choice => choice.template === options.kind)
            : await vscode.window.showQuickPick(choices, {placeHolder: 'Choose a Unity shader template'});
        if (!selected) return;
        const compute = selected.template === 'compute';
        const name = compute ? 'WriteIndex' : options?.name ?? await vscode.window.showInputBox({
            prompt: 'Enter the ShaderLab name',
            value: 'Custom/NewShader',
            validateInput(input) {
                try { shaderTemplate(selected.template, input); }
                catch (error) { return error instanceof Error ? error.message : 'Invalid Shader name.'; }
            }
        });
        if (name === undefined) return;
        const language = compute ? 'hlsl' : 'shaderlab';
        const doc = await vscode.workspace.openTextDocument({language, content: shaderTemplate(selected.template, name)});
        await vscode.window.showTextDocument(doc);
        return doc.uri;
    }));
}
