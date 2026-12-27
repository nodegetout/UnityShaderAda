import {createHash} from 'node:crypto';
import * as vscode from 'vscode';
import type {LanguageClient} from 'vscode-languageclient/node';
import {configureHlslArgumentsCommand, hlslArgumentRequests, type HlslArgumentChoices, type HlslArgumentOrigin,
    type HlslArgumentRequest, type HlslArgumentResult, type HlslArgumentSite} from './hlslArgumentProtocol';

interface ConfigureOptions {
    values: {uri: string; line: number; character: number; expression: string}[];
}

type ArgumentItem = vscode.QuickPickItem & ({action: 'apply' | 'all'} | {action: 'site'; index: number});

function siteLabel(site: HlslArgumentSite) {
    const file = vscode.workspace.asRelativePath(vscode.Uri.parse(site.uri));
    return `${file}:${site.position.line + 1}:${site.position.character + 1}`;
}

export function setupHlslArgumentEditor(context: vscode.ExtensionContext, client: LanguageClient) {
    context.subscriptions.push(vscode.commands.registerCommand(configureHlslArgumentsCommand,
        async (origin: HlslArgumentOrigin, options?: ConfigureOptions) => {
            try {
                const choices = await client.sendRequest<HlslArgumentChoices | null>(hlslArgumentRequests.prepare, origin);
                if (!choices) {
                    if (!options) void vscode.window.showWarningMessage('The source changed. Run Configure Arguments from the call again.');
                    return false;
                }
                const {fingerprint} = choices;
                const values = choices.sites.map(site => site.suggested);
                async function apply(): Promise<true | Exclude<HlslArgumentResult, {edit: unknown}>> {
                    const request: HlslArgumentRequest = {origin, fingerprint, values};
                    const result = await client.sendRequest<HlslArgumentResult>(hlslArgumentRequests.configure, request);
                    if (!('edit' in result)) return result;
                    const stale = {message: 'The source changed before VS Code could apply the edit.', stale: true as const};
                    const edit = await client.protocol2CodeConverter.asWorkspaceEdit(result.edit);
                    const sources = result.sources.map(source => ({...source, uri: vscode.Uri.parse(source.uri)}));
                    const disks = new Map<string, string>();
                    await Promise.all(sources.filter(source => source.version === null).map(async source => {
                        const bytes = await vscode.workspace.fs.readFile(source.uri);
                        disks.set(source.uri.toString(), createHash('sha256').update(Buffer.from(bytes).toString('utf8')).digest('hex'));
                    }));
                    const open = new Map(vscode.workspace.textDocuments.map(doc => [doc.uri.toString(), doc]));
                    for (const source of sources) {
                        const uri = source.uri.toString();
                        const doc = open.get(uri);
                        if ((doc?.version ?? null) !== source.version) return stale;
                        const digest = doc ? createHash('sha256').update(doc.getText()).digest('hex') : disks.get(uri);
                        if (digest !== source.digest) return stale;
                    }
                    return await vscode.workspace.applyEdit(edit) || stale;
                }
                if (options) {
                    if (!Array.isArray(options.values)) return false;
                    const updated = new Set<number>();
                    for (const override of options.values) {
                        const index = choices.sites.findIndex(site => site.uri === override.uri &&
                            site.position.line === override.line && site.position.character === override.character);
                        if (index < 0 || updated.has(index) || typeof override.expression !== 'string') return false;
                        values[index] = override.expression;
                        updated.add(index);
                    }
                    return await apply() === true;
                }
                const title = `Configure ${choices.functionName} parameter '${choices.name}' (${choices.type})`;
                for (;;) {
                    const items: ArgumentItem[] = [
                        {action: 'apply', label: '$(check) Apply changes'},
                        {action: 'all', label: 'Set one value for all calls'},
                        ...choices.sites.map((site, index) => ({
                            action: 'site' as const, index, label: siteLabel(site), description: values[index], detail: site.call
                        }))
                    ];
                    const selected = await vscode.window.showQuickPick(items, {title, matchOnDescription: true, matchOnDetail: true});
                    if (!selected) return false;
                    if (selected.action === 'apply') {
                        const result = await apply();
                        if (result === true) return true;
                        const site = result.site === undefined ? undefined : choices.sites[result.site];
                        void vscode.window.showWarningMessage(site ? `${siteLabel(site)} · ${result.message}` : result.message);
                        if (result.stale) return false;
                        continue;
                    }
                    const index = selected.action === 'site' ? selected.index : undefined;
                    const value = index === undefined ?
                        (values.every(item => item === values[0]) ? values[0] : '') : values[index];
                    const expression = await vscode.window.showInputBox({
                        title: index === undefined ? 'Set one value for all calls' : siteLabel(choices.sites[index]),
                        prompt: `Enter a ${choices.type} expression in scope at the call`,
                        value, valueSelection: [0, value.length],
                        validateInput: input => input.trim() && input.length <= 2048 && !/[\r\n]/.test(input) ?
                            undefined : 'Enter a single expression up to 2048 characters.'
                    });
                    if (expression === undefined) continue;
                    if (index === undefined) values.fill(expression);
                    else values[index] = expression;
                }
            } catch {
                if (!options) void vscode.window.showWarningMessage('Could not configure arguments. Run Configure Arguments from the call again.');
                return false;
            }
        }));
}
