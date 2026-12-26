import * as vscode from 'vscode';
import { LanguageClient, TransportKind } from 'vscode-languageclient/node';

let client: LanguageClient | undefined;

export async function activate(context: vscode.ExtensionContext) {
    client = new LanguageClient('unityShaderAda', 'UnityShaderAda', {
        module: context.asAbsolutePath('out/server.js'),
        transport: TransportKind.ipc
    }, {
        documentSelector: ['shaderlab', 'hlsl'].map(language => ({ scheme: 'file', language }))
    });
    await client.start();
}

export async function deactivate() {
    await client?.stop();
}
