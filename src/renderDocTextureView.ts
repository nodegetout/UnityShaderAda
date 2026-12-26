import {randomBytes} from 'node:crypto';
import * as vscode from 'vscode';
import {BoundTexture, RenderDocTexturePreview, RenderDocTextureSelection, renderDocPreviewMip} from './renderDocFrame';

function escapeHtml(value: string) {
    return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function textureHtml(texture: BoundTexture, image: RenderDocTexturePreview, nonce: string) {
    const mips = Array.from({length: Math.min(32, texture.mips)}, (_, mip) => mip)
        .filter(mip => renderDocPreviewMip(texture, mip));
    const label = escapeHtml(texture.name || texture.resourceId);
    const controls = mips.length > 1 || texture.arraySize > 1 ? `<form id="view" aria-label="Texture subresource">
<label>Mip <select id="mip">${mips.map(mip => `<option value="${mip}"${mip === image.mip ? ' selected' : ''}>${mip}</option>`).join('')}</select></label>
<label>Slice <input id="slice" type="number" min="0" max="${texture.arraySize - 1}" value="${image.slice}"${texture.arraySize === 1 ? ' readonly' : ''}></label>
<button type="submit">Show</button></form>` : '';
    return `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
<title>RenderDoc Texture</title>
<style nonce="${nonce}">
  body { margin: 0; color: var(--vscode-editor-foreground); font-family: var(--vscode-font-family); }
  main { margin: 0 auto; padding: 24px; max-width: 800px; }
  h1 { font-size: 1.25rem; margin: 0 0 8px; overflow-wrap: anywhere; }
  p { color: var(--vscode-descriptionForeground); overflow-wrap: anywhere; }
  form { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin: 16px 0; }
  label { display: flex; align-items: center; gap: 6px; }
  input, select { width: 70px; padding: 4px; background: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border, transparent); }
  button { padding: 5px 10px; border: none; color: var(--vscode-button-foreground); background: var(--vscode-button-background); cursor: pointer; }
  img { display: block; width: min(100%, 720px); height: auto; image-rendering: pixelated; }
  output { display: block; padding-top: 8px; font-family: var(--vscode-editor-font-family); }
</style></head><body><main>
<h1>${label}</h1>
<p>Event ${image.eventId} · ${image.width} × ${image.height} · ${escapeHtml(texture.format)} · Mip ${image.mip} · Slice ${image.slice}</p>
${controls}
<img id="image" width="${image.width}" height="${image.height}" src="data:image/png;base64,${image.pngBase64}" alt="${label} texture" tabindex="0">
<output id="pixel" aria-live="off"></output>
${image.outputAttachment ? '<button id="debug" type="button" disabled>Debug pixel</button>' : ''}
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const image = document.getElementById('image');
  const debug = document.getElementById('debug');
  const sample = document.createElement('canvas');
  const ctx = sample.getContext('2d', {willReadFrequently: true});
  let x = 0, y = 0;
  let selected = false;
  function pixel(nextX, nextY) {
    x = Math.min(sample.width - 1, Math.max(0, nextX));
    y = Math.min(sample.height - 1, Math.max(0, nextY));
    const rgba = Array.from(ctx.getImageData(x, y, 1, 1).data);
    document.getElementById('pixel').textContent = '(' + x + ', ' + y + ') · PNG RGBA(' + rgba.join(', ') + ')' +
      (selected ? ' · Selected' : '');
  }
  function track(event) {
    const box = image.getBoundingClientRect();
    pixel(Math.floor((event.clientX - box.left) * sample.width / box.width),
      Math.floor((event.clientY - box.top) * sample.height / box.height));
  }
  function load() {
    if (!image.naturalWidth || !ctx) return;
    sample.width = image.naturalWidth;
    sample.height = image.naturalHeight;
    ctx.drawImage(image, 0, 0);
    pixel(0, 0);
    if (debug) debug.disabled = false;
    image.addEventListener('pointermove', event => { if (!selected) track(event); });
    image.addEventListener('click', event => { selected = true; track(event); });
    image.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      selected = true;
      pixel(x + Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft'),
        y + Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp'));
    });
  }
  if (image.complete) load();
  else image.addEventListener('load', load, {once: true});
  if (debug) debug.addEventListener('click', () => vscode.postMessage({type: 'debug', nonce: '${nonce}', x, y}));
  const form = document.getElementById('view');
  if (form) {
    form.addEventListener('submit', event => {
      event.preventDefault();
      vscode.postMessage({type: 'subresource', nonce: '${nonce}', mip: Number(document.getElementById('mip').value),
        slice: Number(document.getElementById('slice').value)});
    });
  }
</script></main></body></html>`;
}

export function renderDocTextureView() {
    let panel: vscode.WebviewPanel | undefined;
    let nonce: string | undefined;
    let request: ((selection: RenderDocTextureSelection) => void) | undefined;
    let debug: ((x: number, y: number) => void) | undefined;
    return {
        show(texture: BoundTexture, image: RenderDocTexturePreview, onSelect: (selection: RenderDocTextureSelection) => void,
            onDebug: (x: number, y: number) => void, onClose: () => void) {
            if (!panel) {
                panel = vscode.window.createWebviewPanel('unityShaderAda.renderDocTexture', 'RenderDoc Texture',
                    {viewColumn: vscode.ViewColumn.Beside, preserveFocus: true}, {enableScripts: true, localResourceRoots: []});
                const listener = panel.webview.onDidReceiveMessage((message: unknown) => {
                    if (!message || typeof message !== 'object') return;
                    const input = message as {type?: unknown; nonce?: unknown; mip?: number; slice?: number; x?: unknown; y?: unknown};
                    if (input.nonce !== nonce) return;
                    if (input.type === 'subresource' && Number.isSafeInteger(input.mip) && Number.isSafeInteger(input.slice))
                        request?.({mip: input.mip, slice: input.slice});
                    if (input.type === 'debug' && typeof input.x === 'number' && typeof input.y === 'number' &&
                        Number.isSafeInteger(input.x) && Number.isSafeInteger(input.y)) debug?.(input.x, input.y);
                });
                panel.onDidDispose(() => {
                    listener.dispose();
                    panel = undefined;
                    nonce = undefined;
                    request = undefined;
                    debug = undefined;
                    onClose();
                });
            }
            request = onSelect;
            debug = image.outputAttachment ? onDebug : undefined;
            nonce = randomBytes(16).toString('hex');
            panel.webview.html = textureHtml(texture, image, nonce);
            panel.reveal(undefined, true);
        },
        dispose() { panel?.dispose(); }
    };
}
