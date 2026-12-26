import * as vscode from 'vscode';
import type {LanguageClient} from 'vscode-languageclient/node';
import {requestUnityLive} from './unityLiveClient';
import {liveShader, savedHash} from './unityLiveEditor';
import {variantRequests, VariantState} from './variantProtocol';

export const selectUnityMaterialCommand = 'unityShaderAda.selectUnityMaterialVariant';

export async function selectUnityMaterialVariant(editor: vscode.TextEditor, client: LanguageClient, materialPath?: string) {
    const start = {uri: editor.document.uri.toString(), position: editor.selection.active};
    const documentVersion = editor.document.version;
    const controller = new AbortController();
    try {
        const state = await client.sendRequest<VariantState>(variantRequests.state, start);
        if (!state.pass || !state.groups.length) {
            void vscode.window.showWarningMessage('Choose a shader Pass with explicit keyword groups.');
            return;
        }
        const uri = vscode.Uri.parse(state.pass.shaderUri);
        const {root, assetPath, doc} = await liveShader(uri);
        const version = doc.version;
        const sha = await savedHash(uri.fsPath);
        const result = await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification, title: 'Read selected Unity materials', cancellable: true
        }, async (_, token) => {
            const cancel = token.onCancellationRequested(() => controller.abort());
            try {
                return await requestUnityLive(root, {operation:'materials', assetPath, sourceSha256:sha}, {signal:controller.signal});
            } finally {
                cancel.dispose();
            }
        });
        if (!result.ok) throw new Error(result.error || 'Unity could not read the selected materials.');
        const materials = result.materials ?? [];
        if (!materials.length) {
            void vscode.window.showInformationMessage('Select a matching Material or a GameObject with a matching Renderer in Unity.');
            return;
        }
        const choices = materials.map(material => ({
            material, label: material.name || 'Material', description: material.assetPath || 'Scene material'
        }));
        const choice = materialPath !== undefined ? choices.find(item => item.material.assetPath === materialPath) :
            choices.length === 1 ? choices[0] : await vscode.window.showQuickPick(choices, {placeHolder: 'Select a Unity material'});
        if (!choice) return;
        if (editor.document.version !== documentVersion || doc.version !== version || doc.isDirty || await savedHash(uri.fsPath) !== sha)
            throw new Error('The shader source changed while reading the Unity material.');

        const applied = await client.sendRequest<{unresolved: string[]} | null>(variantRequests.selectMaterial, {
            ...start, passId: state.pass.id, keywords: choice.material.keywords
        });
        if (!applied) throw new Error('The selected Pass changed. Choose its material again.');
        if (applied.unresolved.length)
            throw new Error('The material does not select exactly one keyword for ' + applied.unresolved.join(', ') + '.');
        return choice.material;
    } catch (error) {
        if (controller.signal.aborted) return;
        const message = (error as NodeJS.ErrnoException).code === 'ENOENT'
            ? 'Open this project in Unity with the UnityShaderAda Live Testing package installed.'
            : error instanceof Error ? error.message : String(error);
        void vscode.window.showWarningMessage(message);
    }
}
