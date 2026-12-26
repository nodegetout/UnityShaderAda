import * as vscode from 'vscode';
import type {UnityLivePreview} from './unityLiveClient';

const meshCameraCommand = 'unityShaderAda.adjustUnityMeshPreviewCamera';

function escapeHtml(value: string) {
    return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function previewHtml(asset: string, pass: string, image?: UnityLivePreview, keywords: readonly string[] = [],
    status = 'The preview input changed. Run the preview command again.', inputLabel = 'White texture input',
    meshControls = false) {
    return `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>Unity Shader Preview</title>
<style>
  body { margin: 0; color: var(--vscode-editor-foreground); font-family: var(--vscode-font-family); }
  main { margin: 0 auto; padding: 24px; max-width: 720px; }
  h1 { font-size: 1.25rem; margin: 0 0 8px; overflow-wrap: anywhere; }
  p, figcaption { color: var(--vscode-descriptionForeground); overflow-wrap: anywhere; }
  figure { margin: 24px 0 0; }
  img { display: block; width: min(100%, 384px); height: auto; image-rendering: pixelated; }
  figcaption { margin-top: 8px; }
  a { color: var(--vscode-textLink-foreground); }
</style>
</head><body><main>
<h1>${escapeHtml(asset)}</h1>
<p>${escapeHtml([pass, ...keywords].join(' · '))}</p>
${image ? `<figure><img src="data:image/png;base64,${image.pngBase64}" width="${image.width}" height="${image.height}" alt="Rendered Unity shader">
<figcaption>${image.width} × ${image.height} pixels · ${escapeHtml(inputLabel)}</figcaption></figure>` :
    `<p>${escapeHtml(status)}</p>`}
${meshControls ? `<p><a href="command:${meshCameraCommand}">Adjust camera</a></p>` : ''}
</main></body></html>`;
}

export function unityShaderPreview(onClose: () => void) {
    let state: {panel: vscode.WebviewPanel; asset: string; pass: string; meshControls: boolean} | undefined;
    return {
        get open() { return state !== undefined; },
        show(asset: string, pass: string, image: UnityLivePreview, keywords: readonly string[] = [], reveal = true,
            inputLabel?: string, meshControls = false) {
            if (!reveal && !state) return;
            const panel = state?.panel ?? vscode.window.createWebviewPanel('unityShaderAda.shaderPreview',
                'Unity Shader Preview', {viewColumn: vscode.ViewColumn.Beside, preserveFocus: true},
                {enableCommandUris: [meshCameraCommand]});
            if (!state) panel.onDidDispose(() => { state = undefined; onClose(); });
            state = {panel, asset, pass, meshControls};
            panel.webview.html = previewHtml(asset, pass, image, keywords, undefined, inputLabel, meshControls);
            if (reveal) panel.reveal(undefined, true);
        },
        invalidate(status?: string) {
            if (state) state.panel.webview.html = previewHtml(state.asset, state.pass, undefined, [], status, undefined, state.meshControls);
        },
        dispose() { state?.panel.dispose(); }
    };
}
