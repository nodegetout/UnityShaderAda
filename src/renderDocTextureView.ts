import {randomBytes} from 'node:crypto';
import * as vscode from 'vscode';
import {BoundTexture, RenderDocTexturePreview, RenderDocTextureSelection, renderDocPreviewMip} from './renderDocFrame';
import {RenderDocPixel} from './renderDocPixel';

interface TextureActions {
    select(selection: RenderDocTextureSelection): void;
    debug(x: number, y: number): void;
    sample(x: number, y: number, sample: number): Promise<RenderDocPixel | undefined>;
    close(): void;
}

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
  [hidden] { display: none; }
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
<form id="sampler" aria-label="GPU pixel">
<label id="sample-label" hidden>MSAA sample <input id="sample-index" type="number" min="0" max="0" step="1" value="0" required></label>
<button id="sample" type="submit" disabled>Read GPU pixel</button>
${image.outputAttachment ? '<button id="debug" type="button" disabled>Debug pixel</button>' : ''}
</form>
<output id="gpu-pixel" aria-live="polite"></output>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const image = document.getElementById('image');
  const debug = document.getElementById('debug');
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  const read = document.getElementById('sample');
  const sampleIndex = document.getElementById('sample-index');
  const gpu = document.getElementById('gpu-pixel');
  let x = 0, y = 0;
  let selected = false;
  function pixel(nextX, nextY) {
    x = Math.min(canvas.width - 1, Math.max(0, nextX));
    y = Math.min(canvas.height - 1, Math.max(0, nextY));
    const rgba = Array.from(ctx.getImageData(x, y, 1, 1).data);
    document.getElementById('pixel').textContent = '(' + x + ', ' + y + ') · PNG RGBA(' + rgba.join(', ') + ')' +
      (selected ? ' · Selected' : '');
  }
  function track(event) {
    const box = image.getBoundingClientRect();
    pixel(Math.floor((event.clientX - box.left) * canvas.width / box.width),
      Math.floor((event.clientY - box.top) * canvas.height / box.height));
  }
  function load() {
    if (!image.naturalWidth || !ctx) return;
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    ctx.drawImage(image, 0, 0);
    pixel(0, 0);
    if (debug) debug.disabled = false;
    read.disabled = false;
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
  document.getElementById('sampler').addEventListener('submit', event => {
    event.preventDefault();
    if (read.disabled) return;
    read.disabled = true;
    gpu.textContent = 'Reading GPU pixel…';
    vscode.postMessage({type: 'sample', nonce: '${nonce}', x, y, sample: sampleIndex.valueAsNumber});
  });
  window.addEventListener('message', event => {
    if (event.data?.type !== 'gpu-pixel' || event.data?.nonce !== '${nonce}') return;
    read.disabled = false;
    const reading = event.data.reading;
    if (!reading) {
      gpu.textContent = 'GPU pixel unavailable';
      return;
    }
    sampleIndex.max = String(reading.sampleCount - 1);
    document.getElementById('sample-label').hidden = reading.sampleCount === 1;
    const kind = reading.kind === 'float' ? 'float' : reading.kind === 'uint' ? 'unsigned integer' : 'signed integer';
    const channels = reading.values.map(value => Object.is(value, -0) ? '-0' : String(value));
    const location = 'GPU (' + reading.x + ', ' + reading.y + ') · ' + reading.format + ' · ' + kind;
    const sample = reading.sampleCount > 1 ? ' · Sample ' + reading.sample + ' / ' + (reading.sampleCount - 1) : '';
    gpu.textContent = location + sample + ' · [' + channels.join(', ') + ']';
  });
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
    let actions: TextureActions | undefined;
    return {
        show(texture: BoundTexture, image: RenderDocTexturePreview, callbacks: TextureActions) {
            if (!panel) {
                panel = vscode.window.createWebviewPanel('unityShaderAda.renderDocTexture', 'RenderDoc Texture',
                    {viewColumn: vscode.ViewColumn.Beside, preserveFocus: true}, {enableScripts: true, localResourceRoots: []});
                const listener = panel.webview.onDidReceiveMessage((message: unknown) => {
                    if (!message || typeof message !== 'object') return;
                    const input = message as {
                        type?: unknown; nonce?: unknown; mip?: number; slice?: number; x?: number; y?: number; sample?: number;
                    };
                    const currentNonce = nonce;
                    if (!actions || input.nonce !== currentNonce) return;
                    if (input.type === 'subresource' && Number.isSafeInteger(input.mip) && Number.isSafeInteger(input.slice))
                        actions.select({mip: input.mip, slice: input.slice});
                    if (typeof input.x !== 'number' || typeof input.y !== 'number' ||
                        !Number.isSafeInteger(input.x) || !Number.isSafeInteger(input.y)) return;
                    if (input.type === 'debug') actions.debug(input.x, input.y);
                    if (input.type === 'sample' && typeof input.sample === 'number' && Number.isSafeInteger(input.sample)) {
                        void actions.sample(input.x, input.y, input.sample).then(reading => {
                            if (nonce === currentNonce) void panel?.webview.postMessage({type: 'gpu-pixel', nonce, reading});
                        });
                    }
                });
                panel.onDidDispose(() => {
                    listener.dispose();
                    panel = undefined;
                    nonce = undefined;
                    actions = undefined;
                    callbacks.close();
                });
            }
            actions = callbacks;
            nonce = randomBytes(16).toString('hex');
            panel.webview.html = textureHtml(texture, image, nonce);
            panel.reveal(undefined, true);
        },
        dispose() { panel?.dispose(); }
    };
}
