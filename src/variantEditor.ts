import * as vscode from 'vscode';
import { LanguageClient } from 'vscode-languageclient/node';
import { configureInactiveBranchCommand, resetProjectVariantKeywordsCommand, setVariantKeywordCommand, PassOption, ShaderLocation, VariantBranchLocation,
    VariantKeywordChange, VariantSelection, VariantState, VariantTargetSelection, variantRequests,
    selectVariantTargetCommand as selectTargetCommand } from './variantProtocol';
import { graphicsApiLabels as apiLabels, graphicsApis, platformClasses, shaderStages } from './variantEnvironment';
import type { VariantCombinationCount } from './variantCombinations';
import { selectUnityMaterialCommand, selectUnityMaterialVariant } from './unityMaterialVariant';

const selectPassCommand = 'unityShaderAda.selectPassContext';
const selectComputeKernelCommand = 'unityShaderAda.selectComputeKernel';
const selectVariantCommand = 'unityShaderAda.selectVariant';
const showCombinationsCommand = 'unityShaderAda.showVariantCombinations';
const platformLabels = {desktop: 'Desktop', mobile: 'Mobile'};
const stageLabels = {
    vertex: 'Vertex', fragment: 'Fragment', compute: 'Compute',
    geometry: 'Geometry', hull: 'Hull', domain: 'Domain',
};
const countFormat = new Intl.NumberFormat('en-US');

function shaderEditor(editor?: vscode.TextEditor) {
    return editor?.document.uri.scheme === 'file' && ['shaderlab', 'UnityShader', 'hlsl'].includes(editor.document.languageId)
        ? editor : undefined;
}

function location(editor: vscode.TextEditor): ShaderLocation {
    return {uri: editor.document.uri.toString(), position: editor.selection.active};
}

function isComputeDocument(document: vscode.TextDocument) {
    return document.languageId === 'hlsl' && /\.compute$/i.test(document.uri.path);
}

function describeCombinations(count: VariantCombinationCount) {
    const product = count.capped ? '10³⁰' : countFormat.format(BigInt(count.declarationProduct));
    if (count.status === 'incomplete') {
        return 'Variant catalog incomplete. Known groups have ' +
            (count.capped ? 'a declaration product above ' : 'a declaration product of ') + product + '.';
    }
    if (count.status === 'upper-bound') {
        return count.capped ? 'The declaration upper bound exceeds ' + product + '. Some groups share keywords.'
            : 'Up to ' + product + ' declared combinations. Some groups share keywords.';
    }
    return (count.capped ? 'More than ' : '') + product + (product === '1' ? ' declared combination.' : ' declared combinations.');
}

export function setupVariantEditor(context: vscode.ExtensionContext, client: LanguageClient) {
    const shade = vscode.window.createTextEditorDecorationType({opacity: '0.48', isWholeLine: true});
    const keywordStyles = {
        enabled: vscode.window.createTextEditorDecorationType({fontWeight: 'bold', textDecoration: 'underline'}),
        implicit: vscode.window.createTextEditorDecorationType({textDecoration: 'underline dotted'}),
        disabled: vscode.window.createTextEditorDecorationType({opacity: '0.72'}),
        suppressed: vscode.window.createTextEditorDecorationType({textDecoration: 'line-through'}),
        stripped: vscode.window.createTextEditorDecorationType({opacity: '0.55', textDecoration: 'line-through'}),
        'outside-stage': vscode.window.createTextEditorDecorationType({opacity: '0.6'}),
        'stage-dependent': vscode.window.createTextEditorDecorationType({textDecoration: 'underline dotted'})
    };
    const passStatus = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 21);
    const variantStatus = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 20);
    passStatus.command = selectPassCommand;
    variantStatus.command = selectVariantCommand;
    let request: vscode.CancellationTokenSource | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let refreshVisible = false;

    function paintVariant(editor: vscode.TextEditor, state: VariantState) {
        editor.setDecorations(shade, state.inactive.map(range => new vscode.Range(
            range.start.line, range.start.character, range.end.line, range.end.character)));
        for (const [status, style] of Object.entries(keywordStyles)) {
            const hoverMessage = status === 'outside-stage' ? 'Outside the selected shader stage.' :
                status === 'stage-dependent' ? 'Visibility depends on the shader stage, graphics API or Unity version.' : undefined;
            editor.setDecorations(style, (state.keywords ?? []).filter(keyword => keyword.status === status).map(({range}) => ({
                range: new vscode.Range(range.start.line, range.start.character, range.end.line, range.end.character),
                hoverMessage
            })));
        }
    }

    async function refresh() {
        request?.cancel();
        request?.dispose();
        const editor = shaderEditor(vscode.window.activeTextEditor);
        if (!editor) {
            passStatus.hide();
            variantStatus.hide();
            return;
        }
        const current = new vscode.CancellationTokenSource();
        request = current;
        const target = location(editor);
        if (refreshVisible) {
            refreshVisible = false;
            for (const other of vscode.window.visibleTextEditors) {
                if (other === editor || !shaderEditor(other)) continue;
                const version = other.document.version;
                const caret = other.selection.active;
                void client.sendRequest<VariantState>(variantRequests.state, location(other), current.token).then(state => {
                    if (request === current && !current.token.isCancellationRequested &&
                        other.document.version === version && other.selection.active.isEqual(caret) &&
                        vscode.window.visibleTextEditors.includes(other)) paintVariant(other, state);
                }, error => {
                    if (!current.token.isCancellationRequested)
                        client.outputChannel.appendLine('Shader context could not be updated: ' + String(error));
                });
            }
        }
        try {
            const state = await client.sendRequest<VariantState>(variantRequests.state, target, current.token);
            if (request !== current || vscode.window.activeTextEditor !== editor || current.token.isCancellationRequested) return;
            paintVariant(editor, state);
            if (isComputeDocument(editor.document)) {
                passStatus.command = selectComputeKernelCommand;
                passStatus.text = '$(symbol-method) Kernel: ' + (state.pass?.kernelName ?? 'All');
                passStatus.tooltip = 'Choose the Compute Kernel used for macro and variant analysis';
                passStatus.show();
            } else if (editor.document.languageId === 'hlsl') {
                passStatus.command = selectPassCommand;
                passStatus.text = '$(symbol-file) ' + (state.pass?.kernelName ? 'Kernel: ' : 'Pass: ') + (state.pass?.label ?? 'Auto');
                passStatus.tooltip = state.reachable ? 'Choose a shader Pass or Compute Kernel that includes this file'
                    : 'The selected context has no definitely active include of this file in this variant';
                passStatus.show();
            } else {
                passStatus.hide();
            }
            if (state.pass) {
                const selected = state.groups.map(group =>
                    state.selections[group.id] ?? (group.allowsNone ? '' : group.keywords[0])).filter(Boolean);
                const target = [state.target?.graphicsApi && apiLabels[state.target.graphicsApi],
                    state.target?.platformClass && platformLabels[state.target.platformClass],
                    state.target?.stage && stageLabels[state.target.stage]].filter(Boolean);
                const rendererExcluded = state.rendererSupport === 'excluded';
                const label = rendererExcluded ? 'Renderer excluded' : state.incomplete ? 'Partial'
                    : state.analyzing ? selected.join(', ') || 'Default' : 'Static';
                const stripped = state.groups.some(group => group.stripped);
                const suppressed = Object.values(state.suppressedKeywords ?? {}).some(keywords => keywords.length);
                variantStatus.text = '$(symbol-keyword) Variant: ' + label +
                    (state.liveMacros?.length ? ' · Live Testing' : '') +
                    (stripped ? ' · Stripped' : '') +
                    (suppressed ? ' · Suppressed' : '') +
                    (target.length ? ' · ' + target.join(' / ') : '');
                const tooltip = rendererExcluded ? 'Compiler pragmas exclude the selected graphics API for this Pass.'
                    : state.incomplete
                    ? 'Some variant directives could not be evaluated. The editor keeps all source branches visible.'
                    : stripped ? 'At least one required keyword group has no compiled choices for this Pass.'
                    : 'Choose keywords for ' + state.pass.label;
                const lines = [tooltip];
                if (state.combinations) lines.push(describeCombinations(state.combinations));
                if (state.liveMacros?.length) lines.push('Editor preview macros', ...state.liveMacros.map(([name, value]) => name + ' = ' + value));
                variantStatus.tooltip = lines.join('\n');
                variantStatus.show();
            } else {
                variantStatus.hide();
            }
        } catch (error) {
            if (request === current && !current.token.isCancellationRequested)
                client.outputChannel.appendLine('Shader context could not be updated: ' + String(error));
        }
    }

    function schedule() {
        if (timer) clearTimeout(timer);
        request?.cancel();
        timer = setTimeout(() => void refresh(), 120);
    }

    function commandTarget(source?: ShaderLocation) {
        if (source) {
            const document = vscode.workspace.textDocuments.find(doc => doc.uri.toString() === source.uri);
            if (document && (source.version === undefined || document.version === source.version))
                return {document, target: source};
            return;
        }
        const editor = shaderEditor(vscode.window.activeTextEditor);
        return editor && {document: editor.document, target: location(editor)};
    }

    context.subscriptions.push(shade, ...Object.values(keywordStyles), passStatus, variantStatus,
        vscode.window.onDidChangeActiveTextEditor(schedule),
        vscode.window.onDidChangeTextEditorSelection(event => {
            if (event.textEditor === vscode.window.activeTextEditor) schedule();
        }),
        vscode.workspace.onDidChangeTextDocument(event => {
            if (['shaderlab', 'UnityShader', 'hlsl'].includes(event.document.languageId)) schedule();
        }),
        vscode.workspace.onDidChangeConfiguration(event => {
            if (event.affectsConfiguration('unityShaderAda.includeSearchPaths') || event.affectsConfiguration('unityShaderAda.editorIncludes')) {
                refreshVisible = true;
                schedule();
            }
        }),
        {dispose() { if (timer) clearTimeout(timer); request?.cancel(); request?.dispose(); }},
        vscode.commands.registerCommand(setVariantKeywordCommand, async (selection: VariantKeywordChange) => {
            if (!selection || !commandTarget(selection)) return false;
            const applied = await client.sendRequest<boolean>(variantRequests.setKeyword, selection);
            if (applied) schedule();
            return applied;
        }),
        vscode.commands.registerCommand(resetProjectVariantKeywordsCommand, async (selection?: ShaderLocation, source?: ShaderLocation) => {
            const context = commandTarget(source ?? selection);
            if (!context) return;
            const {document, target} = context;
            const count = await client.sendRequest<number | null>(variantRequests.resetProjectKeywords, {
                ...target, version: document.version
            });
            if (typeof count !== 'number') return;
            if (count) {
                refreshVisible = true;
                schedule();
            }
            if (!selection) {
                void vscode.window.showInformationMessage(count
                    ? `Reset keyword choices in ${count} shader ${count === 1 ? 'context' : 'contexts'}.`
                    : 'The project already uses its default variant keywords.');
            }
            return count;
        }),
        vscode.commands.registerCommand(selectPassCommand, async (selection?: {id?: string}) => {
            const editor = shaderEditor(vscode.window.activeTextEditor);
            if (!editor || editor.document.languageId !== 'hlsl') return;
            const uri = editor.document.uri;
            const workspace = vscode.workspace.getWorkspaceFolder(uri)
                ?? (vscode.workspace.workspaceFolders?.length === 1 ? vscode.workspace.workspaceFolders[0] : undefined);
            const passes = await vscode.window.withProgress({
                location: vscode.ProgressLocation.Notification, title: 'Finding include contexts', cancellable: true
            }, async (_progress, token) => {
                const pattern = workspace ? new vscode.RelativePattern(workspace, '**/{Assets,Packages}/**/*.{shader,compute}') : '**/*.{shader,compute}';
                const files = await vscode.workspace.findFiles(pattern, '**/{Library,Temp}/**', undefined, token);
                return client.sendRequest<PassOption[]>(variantRequests.passes, {
                    uri: uri.toString(), shaders: files.map(file => file.toString())
                }, token);
            }).then(value => value, error => {
                if (!(error instanceof vscode.CancellationError))
                    client.outputChannel.appendLine('Could not discover include contexts: ' + String(error));
                return undefined;
            });
            if (!passes) return;
            const choice = selection ?? await vscode.window.showQuickPick(
                [{label: 'Auto (standalone include)', id: undefined}, ...passes],
                {placeHolder: passes.length ? 'Choose the Pass or Kernel used to analyze this include' : 'No including Pass or Kernel found in Assets or Packages'});
            if (!choice) return;
            const selected = await client.sendRequest<boolean>(variantRequests.selectPass, {uri: uri.toString(), id: choice.id});
            schedule();
            return selected;
        }),
        vscode.commands.registerCommand(selectComputeKernelCommand, async (selection?: {name?: string}) => {
            const editor = shaderEditor(vscode.window.activeTextEditor);
            if (!editor || !isComputeDocument(editor.document)) return false;
            const uri = editor.document.uri.toString();
            if (!selection) {
                const names = await client.sendRequest<string[]>(variantRequests.computeKernels, {uri});
                selection = await vscode.window.showQuickPick([
                    {label: 'All kernels', name: undefined},
                    ...names.map(name => ({label: name, name}))
                ], {placeHolder: 'Select a Compute Kernel to analyze'});
                if (!selection) return false;
            }
            const selected = await client.sendRequest<boolean>(variantRequests.selectComputeKernel, {uri, name: selection.name});
            schedule();
            return selected;
        }),
        vscode.commands.registerCommand(configureInactiveBranchCommand, (source: VariantBranchLocation, selection?: VariantSelection) => {
            if (!source?.branch || !source.passId || !Number.isInteger(source.version)) return false;
            return vscode.commands.executeCommand(selectVariantCommand, selection, source);
        }),
        vscode.commands.registerCommand(selectVariantCommand, async (selection?: VariantSelection, source?: VariantBranchLocation) => {
            const context = commandTarget(source);
            if (!context) return false;
            const {document, target} = context;
            const apply = async (choice: VariantSelection) => {
                const selected = await client.sendRequest<boolean>(variantRequests.selectVariant, {...target, ...choice});
                schedule();
                return selected;
            };
            if (selection && !source) return apply(selection);
            const state = await client.sendRequest<VariantState>(variantRequests.state, target);
            if (source && !state.inactiveBranches?.some(branch =>
                branch.line === source.branch.line && branch.character === source.branch.character)) {
                if (!selection) void vscode.window.showInformationMessage('This branch is no longer inactive in its saved variant context.');
                return false;
            }
            if (selection) return apply(selection);
            if (!state.pass) {
                void vscode.window.showInformationMessage('Place the cursor in a shader program or choose a context for this include.');
                return;
            }
            const choices: (vscode.QuickPickItem & {mode?: 'static' | 'default'; groupId?: string; command?: string})[] = [
                {label: 'Static source', description: 'Show all branches', mode: 'static'},
                {label: 'Default variant', description: 'Reset keyword choices', mode: 'default'},
                {label: 'Reset project variant keywords', description: 'Restore default keywords across this project',
                    command: resetProjectVariantKeywordsCommand},
                {label: 'Select graphics API, platform or shader stage…', command: selectTargetCommand},
                ...(isComputeDocument(document) || state.pass.kernelName ? [] : [{label: 'Use selected Unity material…', command: selectUnityMaterialCommand}]),
                ...(state.combinations ? [{label: 'Show declared combinations', description: describeCombinations(state.combinations),
                    command: showCombinationsCommand}] : []),
                ...state.groups.map(group => {
                    const origin = state.origins?.[group.id];
                    const location = origin && vscode.workspace.asRelativePath(vscode.Uri.parse(origin.uri)) +
                        (origin.line === undefined ? '' : ':' + (origin.line + 1));
                    const stripped = group.removedKeywords.length ? 'Stripped: ' + group.removedKeywords.join(', ') : undefined;
                    const suppressed = state.suppressedKeywords?.[group.id];
                    return {
                        label: '#pragma ' + group.pragma + ' ' + [...group.keywords, ...group.removedKeywords].join(' '),
                        description: group.stripped ? 'No compiled choice'
                            : state.selections[group.id] || (group.allowsNone ? '(none)' : group.keywords[0]),
                        detail: [location, stripped, suppressed?.length ? 'Suppressed: ' + suppressed.join(', ') : undefined]
                            .filter(Boolean).join(' · '),
                        groupId: group.id
                    };
                })
            ];
            const choice = await vscode.window.showQuickPick(choices, {placeHolder: state.pass.label});
            if (!choice) return;
            if (choice.command) return vscode.commands.executeCommand(choice.command, undefined, target);
            if (choice.mode) return apply({mode: choice.mode});
            const group = state.groups.find(group => group.id === choice.groupId);
            if (!group) return;
            if (group.stripped) {
                void vscode.window.showInformationMessage('Every keyword in this group is stripped for the current Pass.');
                return;
            }
            const options = group.keywords.map(keyword => ({label: keyword, keyword}));
            if (group.allowsNone) options.unshift({label: '(none)', keyword: ''});
            const keyword = await vscode.window.showQuickPick(options, {placeHolder: 'Select one keyword for this group'});
            if (!keyword) return;
            return apply({groupId: group.id, keyword: keyword.keyword});
        }),
        vscode.commands.registerCommand(showCombinationsCommand, async (_selection?: undefined, source?: ShaderLocation) => {
            const context = commandTarget(source);
            const state = context && await client.sendRequest<VariantState>(variantRequests.state, context.target);
            if (!state?.combinations) {
                void vscode.window.showInformationMessage('Choose a shader Pass with declared variant groups.');
                return;
            }
            void vscode.window.showInformationMessage(describeCombinations(state.combinations));
            return state.combinations;
        }),
        vscode.commands.registerCommand(selectTargetCommand, async (selection?: VariantTargetSelection, source?: ShaderLocation) => {
            const context = commandTarget(source);
            if (!context) return;
            const {document, target} = context;
            if (!selection) {
                const state = await client.sendRequest<VariantState>(variantRequests.state, target);
                if (!state.pass) {
                    void vscode.window.showInformationMessage('Place the cursor in a shader program or choose a context for this include.');
                    return;
                }
                const choices: (vscode.QuickPickItem & {selection?: VariantTargetSelection})[] = [
                    {label: 'Graphics API', kind: vscode.QuickPickItemKind.Separator},
                    {label: 'Automatic', selection: {graphicsApi: null}, description: !state.target?.graphicsApi ? 'Current' : undefined},
                    ...graphicsApis.map(graphicsApi => ({
                        label: apiLabels[graphicsApi], selection: {graphicsApi},
                        description: state.target?.graphicsApi === graphicsApi ? 'Current' : undefined
                    })),
                    {label: 'Platform class', kind: vscode.QuickPickItemKind.Separator},
                    {label: 'Automatic', selection: {platformClass: null}, description: !state.target?.platformClass ? 'Current' : undefined},
                    ...platformClasses.map(platformClass => ({
                        label: platformLabels[platformClass], selection: {platformClass},
                        description: state.target?.platformClass === platformClass ? 'Current' : undefined
                    })),
                    {label: 'Shader stage', kind: vscode.QuickPickItemKind.Separator},
                    {label: 'Automatic', selection: {stage: null}, description: !state.target?.stage ? 'Current' : undefined},
                    ...shaderStages.filter(stage => (isComputeDocument(document) || Boolean(state.pass?.kernelName)) === (stage === 'compute')).map(stage => ({
                        label: stageLabels[stage], selection: {stage},
                        description: state.target?.stage === stage ? 'Current' : undefined
                    })),
                ];
                selection = (await vscode.window.showQuickPick(choices, {placeHolder: state.pass.label}))?.selection;
                if (!selection) return;
            }
            const applied = await client.sendRequest<boolean>(variantRequests.selectTarget, {...target, ...selection});
            schedule();
            return applied;
        }),
        vscode.commands.registerCommand(selectUnityMaterialCommand, async (selection?: {assetPath?: string}, source?: ShaderLocation) => {
            const context = commandTarget(source);
            if (!context) return;
            const selected = await selectUnityMaterialVariant(context.document, context.target, client, selection?.assetPath);
            if (selected) schedule();
            return selected;
        })
    );
    schedule();
}
