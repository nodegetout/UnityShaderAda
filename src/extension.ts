import * as vscode from 'vscode';
import { LanguageClient, TransportKind } from 'vscode-languageclient/node';

import { setupShaderTemplates } from './templateEditor';
import { setupShaderColorEditor } from './shaderColorEditor';
import { setupUnityDiagnostics } from './unityDiagnostics';
import { setupUnityLiveEditor } from './unityLiveEditor';
import { setupVariantEditor } from './variantEditor';
import { setupRenderDocFrameView } from './renderDocFrameView';
import { hdrpDeprecatedNotification } from './hdrpNotice';
import { setupHlslArgumentEditor } from './hlslArgumentEditor';

let client: LanguageClient | undefined;

export async function activate(context: vscode.ExtensionContext) {
    client = new LanguageClient('unityShaderAda', 'UnityShaderAda', {
        module: context.asAbsolutePath('out/server.js'),
        transport: TransportKind.ipc
    }, {
        documentSelector: ['shaderlab', 'UnityShader', 'hlsl', 'csharp'].map(language => ({ scheme: 'file', language })),
        synchronize: {configurationSection: ['unityShaderAda.includeSearchPaths', 'unityShaderAda.editorIncludes']}
    });
    const notified = new Set<string>();
    context.subscriptions.push(client.onNotification(hdrpDeprecatedNotification, ({ projectRoot }: { projectRoot: string }) => {
        if (notified.has(projectRoot)) return;
        notified.add(projectRoot);
        void vscode.window.showWarningMessage(
            'Unity 7 has deprecated HDRP. This project configures HDRP in Graphics or Quality settings: ' + projectRoot
        );
    }));
    await client.start();
    setupHlslArgumentEditor(context, client);
    setupVariantEditor(context, client);
    setupUnityDiagnostics(context, setupUnityLiveEditor(context, client));
    setupShaderTemplates(context);
    setupShaderColorEditor(context);
    setupRenderDocFrameView(context);
}

export async function deactivate() {
    await client?.stop();
}
