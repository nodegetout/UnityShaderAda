import {randomBytes} from 'node:crypto';
import * as vscode from 'vscode';
import {RenderDocVertexPage, RenderDocVertexRequest} from './renderDocVertices';

export type RenderDocVertexSelection = Partial<Pick<RenderDocVertexRequest, 'instance' | 'view' | 'offset'>>;

function vertexHtml(page: RenderDocVertexPage, limit: number, instances: number, nonce: string) {
    const end = page.offset + page.rows.length;
    const rows = page.rows.map(row => `<tr><th scope="row">${row.element}</th>
${[row.index ?? '—', row.vertex, ...row.position].map(value => `<td>${value}</td>`).join('')}
<td><button type="button" data-element="${row.element}" aria-label="Debug vertex element ${row.element}">Debug</button></td></tr>`).join('');
    const navigation = `<button type="button" data-offset="${Math.max(0, page.offset - limit)}"${page.offset === 0 ? ' disabled' : ''}>Previous</button>
<button type="button" data-offset="${page.nextOffset ?? 0}"${page.nextOffset === null ? ' disabled' : ''}>Next</button>`;
    return `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'">
<title>RenderDoc Vertex Output</title>
<style nonce="${nonce}">
  body { margin: 0; color: var(--vscode-editor-foreground); font-family: var(--vscode-font-family); }
  main { padding: 24px; }
  h1 { margin: 0; font-size: 1.35rem; }
  form, nav { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-block: 14px; }
  label { display: flex; align-items: center; gap: 5px; }
  input { width: 7ch; padding: 4px; background: var(--vscode-input-background); color: var(--vscode-input-foreground); border: 1px solid var(--vscode-input-border, transparent); }
  button { padding: 5px 10px; border: 0; color: var(--vscode-button-foreground); background: var(--vscode-button-background); cursor: pointer; }
  button:disabled { opacity: .5; cursor: default; }
  .grid { overflow-x: auto; }
  table { border-collapse: collapse; width: 100%; font-family: var(--vscode-editor-font-family); }
  caption { text-align: left; padding-block: 8px; color: var(--vscode-descriptionForeground); }
  th, td { text-align: right; white-space: nowrap; padding: 6px 10px; }
  tbody tr:nth-child(odd) { background: var(--vscode-list-hoverBackground); }
</style></head><body><main>
<h1>VSOut Positions</h1>
<p>Event ${page.eventId} · Clip space · ${page.indexed ? 'Indexed' : 'Non-indexed'}</p>
<form id="selection">
<label>Instance <input id="instance" type="number" min="0" max="${instances - 1}" step="1" value="${page.instance}" required></label>
<label>View <input id="view" type="number" min="0" max="4294967295" step="1" value="${page.view}" required></label>
<button type="submit">Show</button></form>
<nav aria-label="Vertex pages">${navigation}</nav>
<div class="grid"><table>
<caption>${page.rows.length ? `Elements ${page.offset}–${end - 1} of ${page.total}` : `End of ${page.total} elements`}</caption>
<thead><tr>${['Element', 'Post-VS index', 'Post-VS vertex', 'X', 'Y', 'Z', 'W', 'Vertex shader']
        .map(label => `<th scope="col">${label}</th>`).join('')}</tr></thead>
<tbody>${rows}</tbody></table></div>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  document.getElementById('selection').addEventListener('submit', event => {
    event.preventDefault();
    vscode.postMessage({nonce: '${nonce}', instance: document.getElementById('instance').valueAsNumber,
      view: document.getElementById('view').valueAsNumber, offset: 0});
  });
  document.querySelectorAll('button[data-offset]').forEach(button => button.addEventListener('click', () => {
    vscode.postMessage({nonce: '${nonce}', instance: ${page.instance}, view: ${page.view}, offset: Number(button.dataset.offset)});
  }));
  document.querySelectorAll('button[data-element]').forEach(button => button.addEventListener('click', () => {
    vscode.postMessage({nonce: '${nonce}', element: Number(button.dataset.element)});
  }));
</script></main></body></html>`;
}

export function renderDocVertexView() {
    let panel: vscode.WebviewPanel | undefined;
    let nonce: string | undefined;
    let select: ((selection: RenderDocVertexSelection) => void) | undefined;
    let debug: ((element: number) => void) | undefined;
    return {
        show(page: RenderDocVertexPage, limit: number, instances: number,
            onSelect: (selection: RenderDocVertexSelection) => void, onDebug: (element: number) => void, onClose: () => void) {
            if (!panel) {
                panel = vscode.window.createWebviewPanel('unityShaderAda.renderDocVertices', 'RenderDoc Vertex Output',
                    {viewColumn: vscode.ViewColumn.Beside, preserveFocus: true}, {enableScripts: true, localResourceRoots: []});
                const listener = panel.webview.onDidReceiveMessage((message: unknown) => {
                    if (!message || typeof message !== 'object') return;
                    const {instance, view, offset, element, nonce: sender} =
                        message as RenderDocVertexSelection & {nonce?: unknown; element?: unknown};
                    if (sender !== nonce) return;
                    if (Number.isSafeInteger(instance) && Number.isSafeInteger(view) && Number.isSafeInteger(offset))
                        select?.({instance, view, offset});
                    if (typeof element === 'number' && Number.isSafeInteger(element)) debug?.(element);
                });
                panel.onDidDispose(() => {
                    listener.dispose();
                    panel = undefined;
                    nonce = undefined;
                    select = undefined;
                    debug = undefined;
                    onClose();
                });
            }
            select = onSelect;
            debug = onDebug;
            nonce = randomBytes(16).toString('hex');
            panel.webview.html = vertexHtml(page, limit, instances, nonce);
            panel.reveal(undefined, true);
        },
        dispose() { panel?.dispose(); }
    };
}
