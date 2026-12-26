import * as vscode from 'vscode';
import type {UnityLivePreview} from './unityLiveClient';

function escapeHtml(value: string) {
    return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function previewHtml(asset: string, pass: string, image?: UnityLivePreview, keywords: readonly string[] = [],
    status = 'Shader or material changed. Run the preview command again.', materialAssetPath?: string) {
    return `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>Unity Shader Pass Preview</title>
<style>
  body { margin: 0; color: var(--vscode-editor-foreground); font-family: var(--vscode-font-family); }
  main { margin: 0 auto; padding: 24px; max-width: 720px; }
  h1 { font-size: 1.25rem; margin: 0 0 8px; overflow-wrap: anywhere; }
  p, figcaption { color: var(--vscode-descriptionForeground); overflow-wrap: anywhere; }
  figure { margin: 24px 0 0; }
  img { display: block; width: min(100%, 384px); height: auto; image-rendering: pixelated; }
  figcaption { margin-top: 8px; }
</style>
</head><body><main>
<h1>${escapeHtml(asset)}</h1>
<p>${escapeHtml([pass, ...keywords].join(' · '))}</p>
${image ? `<figure><img src="data:image/png;base64,${image.pngBase64}" width="${image.width}" height="${image.height}" alt="Rendered shader pass">
<figcaption>${image.width} × ${image.height} pixels · ${escapeHtml(materialAssetPath ?? 'White texture input')}</figcaption></figure>` :
    `<p>${escapeHtml(status)}</p>`}
</main></body></html>`;
}

export function unityShaderPreview(onClose: () => void) {
    let state: {panel: vscode.WebviewPanel; asset: string; pass: string} | undefined;
    return {
        get open() { return state !== undefined; },
        show(asset: string, pass: string, image: UnityLivePreview, keywords: readonly string[] = [], reveal = true,
            materialAssetPath?: string) {
            if (!reveal && !state) return;
            const panel = state?.panel ?? vscode.window.createWebviewPanel('unityShaderAda.shaderPreview',
                'Unity Shader Preview', {viewColumn: vscode.ViewColumn.Beside, preserveFocus: true});
            if (!state) panel.onDidDispose(() => { state = undefined; onClose(); });
            state = {panel, asset, pass};
            panel.webview.html = previewHtml(asset, pass, image, keywords, undefined, materialAssetPath);
            if (reveal) panel.reveal(undefined, true);
        },
        invalidate(status?: string) {
            if (state) state.panel.webview.html = previewHtml(state.asset, state.pass, undefined, [], status);
        },
        dispose() { state?.panel.dispose(); }
    };
}
