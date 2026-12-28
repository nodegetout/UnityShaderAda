import { readFile, realpath } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
    createConnection, ProposedFeatures, TextDocuments, TextDocumentSyncKind,
    Location, Range, CompletionItemKind, DiagnosticSeverity, DiagnosticTag,
    DocumentDiagnosticReportKind, CancellationToken, DidChangeWatchedFilesNotification,
    Position, TextDocumentEdit, TextEdit, ResponseError, ErrorCodes, LSPErrorCodes, MarkupKind, InsertTextFormat,
    SemanticTokensBuilder, SemanticTokenTypes, SemanticTokenModifiers, Diagnostic, CodeAction, CodeActionKind, CodeActionTriggerKind,
    CodeLens, CodeLensRefreshRequest
} from 'vscode-languageserver/node';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { canRenameShaderSource, indexShaderRefactoring, shaderUses, SourceSnapshot } from './shaderRefactorIndex';
import { renamedIdentity, sameShaderIdentity, shaderUseAt, ShaderUse } from './shaderRefactoring';
import {completeCsharpShaderPart, csharpShaderNameCompletion, encodeCsharpShaderName, renameCsharpShaderParts} from './csharpShaderNames';
import {csharpShaderProject, disposeCsharpShaderCompilers, matchesCsharpSource} from './csharpShaderProject';
import { activeHlslCallSite, cleanHlsl, hlslSignatures, hlslTokens, HlslSignatureSegment, makeHlslSignature } from './hlslSignatures';
import { hlslActiveSignature } from './hlslSignatureSelection';
import { scanHlslFunctionBindings } from './hlslFunctionBindings';
import { hlslMemberAccess, hlslMethodAt, HlslMemberAccess } from './hlslMembers';
import { hlslImplicitAccess } from './hlslMethodFields';
import { bindHlslMember, HlslMemberSource, type HlslCallTypeResolver, type HlslMemberTypeResolver } from './hlslMemberBindings';
import { hlslNumericShape, hlslSwizzleCompletions } from './hlslNumericTypes';
import { activeHlslIndexSite, hlslEditorExpressionReader, hlslExpressionMemberAccess } from './hlslEditorExpressions';
import { hlslResourceArgumentMismatch, hlslResourceIndex, hlslResourceMethod, hlslResourceMethods, hlslResourceParameterLabel,
    hlslResourceType, hlslResourceSampleMember, hlslResourceMethodNames, hlslResourceTypeNames } from './hlslResources';
import { hlslFieldSelection, indexHlslField } from './hlslMemberIndex';
import { hlslBuiltinAt, hlslBuiltinCompletions, hlslIntrinsic, hlslSemanticSpans, HlslBuiltinReference } from './hlslBuiltinReference';
import {hlslDocumentationAt} from './hlslDocumentation';
import {hlslQuickDeclaration} from './hlslQuickDocumentation';
import {hlslNamespaceAt, hlslNamespaceCompletion, hlslNamespaceScopes} from './hlslNamespaces';
import { lookupUnityShaderReference, suggestUnityShaderSpelling, UnityShaderReference } from './unityShaderReference';
import { hlslArgumentIssues } from './hlslBuiltinDiagnostics';
import { variantArgumentContexts } from './variantArgumentDiagnostics';
import { hlslLocalDiagnostics } from './hlslUnusedLocals';
import { inlineHlslLocal } from './hlslInlineLocal';
import { extractHlslLocal } from './hlslExtractLocal';
import { agreedVariantIssues, hlslVariantDiagnostics } from './hlslVariantDiagnostics';
import { hlslOutputArgumentIssues } from './hlslOutputDiagnostics';
import { hlslNumericIssues } from './hlslNumericDiagnostics';
import { invalidateShaderCatalog, isUnityProjectSource, LocatedShader, shaderCatalog, unityProjectFiles } from './shaderCatalog';
import { shaderReferences, shaderReferenceCompletion } from './shaderReferences';
import { computeKernelContexts, computeKernels, isKernelCompletion } from './computeKernels';
import { findLocalBinding, isHlslIdentifierForRename, renameLocalBinding, visibleSourceSymbols } from './sourceSymbols';
import { hlslRefactorContext, HlslSource } from './hlslRefactorMacros';
import { hlslFunctionSelection, hlslProgramCalls, hlslPrograms, hlslReturnTypeSelection, hlslSignatureSelection, indexHlslFunction,
    partialHlslFunctionSelection, type FunctionOccurrence } from './hlslFunctionIndex';
import { hlslChangeSignature } from './hlslChangeSignature';
import type { HlslArgumentConfiguration } from './hlslAddParameter';
import type { HlslSignaturePlan } from './hlslSignaturePlan';
import { configureHlslArgumentsCommand, hlslArgumentRequests, type HlslArgumentChoices, type HlslArgumentOrigin,
    type HlslArgumentRequest, type HlslArgumentResult } from './hlslArgumentProtocol';
import { analyzeVariant, inactiveVariantDirectives, type VariantAnalysis } from './variantAnalysis';
import { liveCommentMacros } from './liveCommentMacros';
import {applyKernelMacros, computeProgramContext, findPassContexts, includeOwnerPrograms, shaderPasses, ShaderPassContext} from './passContexts';
import {findComputedPassContexts} from './computedPassOwners';
import { applyVariantSkips, materialVariantSelections, readVariantPragmas, selectedVariantMacros, variantGroupState } from './variantGroups';
import { VariantKeywordPreferences, variantProjectScope } from './variantPreferences';
import { countVariantCombinations } from './variantCombinations';
import { readPassVariantGroups } from './variantPragmaIncludes';
import { configureInactiveBranchCommand, setVariantKeywordCommand, variantRequests, ShaderLocation, VariantBranchLocation,
    VariantKeywordChange, VariantSelection, VariantState, VariantTargetSelection, selectVariantTargetCommand,
    type IncludeCompileOwner } from './variantProtocol';
import {unitySavedIncludeOwner} from './unitySavedInclude';
import { variantKeywordGroups, variantKeywordStatus, variantKeywordTokens } from './variantKeywordTokens';
import { graphicsApiLabels, graphicsApis, platformClasses, shaderStages, unityShaderPrecisionModel, VariantEnvironment } from './variantEnvironment';
import { programCompletion } from './programCompletion';
import {hlslLogicalLinePrefix} from './hlslPragmaEntries';
import { compilerPragmaCompletion, compilerPragmaHover } from './compilerPragma';
import { declaredShaderKeywords } from './shaderKeywordCompletion';
import { unityVariadicMacroIssues, unknownMacro } from './preprocessor';
import { macroExpansionPreview } from './preprocessorMacros';
import { inCommentOrString, shaderKeywords } from './shaderCompletion';
import { shaderLabDocumentation } from './shaderLabDocumentation';
import { renderStateCompletion } from './shaderRenderStateCompletion';
import { createHdrpDeprecationNotifier, hdrpDeprecatedNotification } from './hdrpNotice';
import { shaderOutline } from './outline';
import {shaderSourceSuffix, shaderSourceSymbols} from './shaderSymbols';
import {buildHlslSymbolGraph, hlslGraphOccurrence, indexHlslSymbol, type HlslSymbolGraph} from './hlslSymbolGraph';
import { findWorkspaceShaderSymbols, invalidateShaderSymbolCatalog, workspaceShaderSymbols } from './shaderSymbolCatalog';
import { shaderDelimiterIssues } from './shaderDelimiterDiagnostics';
import { inactiveInAllSyntaxCopies, variantDelimiterIssues, variantSyntaxCopies,
    type VariantSyntaxCopy } from './variantSyntaxDiagnostics';
import { macEditorIncludes, windowsEditorIncludes } from './hub';
import { readPipelineContext } from './pipeline';
import { canCheckStaticEntries, shaderProgramEntries } from './entries';
import { agreedMissingEntries, variantEntryStates, type EntryLocation, type EntryState } from './variantEntryDiagnostics';
import { compatibilityIssues } from './compatibility';
import { enclosingWorkspace, findUnityProject, readEditorVersion, workspaceProjectFilesRequest } from './editor';
import { unityVersionMacro } from './unityVersionMacro';
import { analyzedShaderTargetPragmas, shaderTargetMacro, staticShaderTargetPragmas } from './shaderTarget';
import { shaderRendererSupport } from './shaderRenderer';
import { completeInclude } from './includeCompletion';
import { configuredIncludePaths, resolveInclude } from './includes';
import { regions, shaderProgramScopes, visibleSegments, functionOffset, withoutComments, Segment } from './shader';

const connection = createConnection(ProposedFeatures.all);
const documents = new TextDocuments(TextDocument);
connection.onShutdown(disposeCsharpShaderCompilers);
const warnAboutHdrp = createHdrpDeprecationNotifier(projectRoot => {
    void connection.sendNotification(hdrpDeprecatedNotification, {projectRoot});
});
function isShaderLab(doc: TextDocument): boolean {
    return doc.languageId === 'shaderlab' || doc.languageId === 'UnityShader';
}
function isCompute(doc: TextDocument) {
    return doc.languageId === 'hlsl' && /\.compute$/i.test(doc.uri);
}
function isCsharp(doc: TextDocument) {
    return doc.languageId === 'csharp';
}
const includes = /^\s*#\s*include(?:_with_pragmas)?\s*["<]([^">\r\n]+)[">]/gm;
const dynamicInclude = /^[ \t]*#\s*include(?:_with_pragmas)?\b[ \t]*(?![ \t]*["<])[A-Za-z_]/m;
const unityShaderSpellingCode = 'unity-shader-spelling';
const extractLocalKind = CodeActionKind.RefactorExtract + '.variable';
const changeSignatureKind = CodeActionKind.RefactorRewrite + '.signature';

let workspaceRoots: string[] = [];
let supportsWorkspaceFolders = false;
let workspaceProjectDiscovery: {expires: number; projects: Promise<{root: string; version: string}[]>} | undefined;
let supportsWatchers = false;
let supportsDiagnosticRefresh = false;
let supportsCodeLensRefresh = false;
let diagnosticContextRevision = 0;
let diagnosticRefreshTimer: ReturnType<typeof setTimeout> | undefined;
let branchLensRevision = 0;
let branchLensRefreshTimer: ReturnType<typeof setTimeout> | undefined;
const semanticKinds = {
    intrinsic: SemanticTokenTypes.function,
    semantic: SemanticTokenTypes.enumMember,
    unityGlobal: SemanticTokenTypes.variable,
    unityMacro: SemanticTokenTypes.macro
};
const semanticLegend = {tokenTypes: Object.values(semanticKinds), tokenModifiers: [SemanticTokenModifiers.defaultLibrary]};
connection.onInitialize(params => {
    supportsWorkspaceFolders = params.capabilities.workspace?.workspaceFolders === true;
    supportsWatchers = params.capabilities.workspace?.didChangeWatchedFiles?.dynamicRegistration === true;
    supportsDiagnosticRefresh = params.capabilities.workspace?.diagnostics?.refreshSupport === true;
    supportsCodeLensRefresh = params.capabilities.workspace?.codeLens?.refreshSupport === true;
    const folders = params.workspaceFolders?.map(folder => folder.uri) ?? (params.rootUri ? [params.rootUri] : []);
    workspaceRoots = folders.filter(uri => uri.startsWith('file:')).map(uri => fileURLToPath(uri));
    return {
        capabilities: {
            workspace: supportsWorkspaceFolders ? {workspaceFolders: {supported: true, changeNotifications: true}} : undefined,
            textDocumentSync: TextDocumentSyncKind.Incremental,
            definitionProvider: true, documentSymbolProvider: true, workspaceSymbolProvider: true, foldingRangeProvider: true,
            referencesProvider: true, renameProvider: {prepareProvider: true}, codeLensProvider: {},
            signatureHelpProvider: {triggerCharacters: ['(', ',', '['], retriggerCharacters: [',']},
            completionProvider: { triggerCharacters: ['"', '/', '\\', '.', ':'] }, hoverProvider: true,
            semanticTokensProvider: {legend: semanticLegend, full: true},
            codeActionProvider: {
                codeActionKinds: [CodeActionKind.QuickFix, CodeActionKind.RefactorInline, extractLocalKind, changeSignatureKind]
            },
            diagnosticProvider: { interFileDependencies: true, workspaceDiagnostics: false }
        }
    };
});

function diagnosticContextChanged() {
    diagnosticContextRevision++;
    branchLensContextChanged();
    if (!supportsDiagnosticRefresh || diagnosticRefreshTimer !== undefined) return;
    diagnosticRefreshTimer = setTimeout(() => {
        diagnosticRefreshTimer = undefined;
        void Promise.resolve(connection.languages.diagnostics.refresh()).catch(error => {
            connection.console.warn('Could not refresh shader diagnostics: ' + String(error));
        });
    }, 40);
}

function branchLensContextChanged() {
    branchLensRevision++;
    if (!supportsCodeLensRefresh || branchLensRefreshTimer !== undefined) return;
    branchLensRefreshTimer = setTimeout(() => {
        branchLensRefreshTimer = undefined;
        void connection.sendRequest(CodeLensRefreshRequest.type).catch(error => {
            connection.console.warn('Could not refresh shader branch hints: ' + String(error));
        });
    }, 40);
}

documents.onDidChangeContent(({document}) => {
    if (isShaderLab(document) || document.languageId === 'hlsl') branchLensContextChanged();
});

async function environment(doc: TextDocument, passFile?: string) {
    const directory = path.dirname(passFile ?? fileURLToPath(doc.uri));
    const project = await findUnityProject(directory);
    const workspaceRoot = enclosingWorkspace(directory, workspaceRoots);
    let scopeUri = passFile ? pathToFileURL(passFile).href : doc.uri;
    let root = project?.root ?? directory;
    let version = project?.version;
    // External includes opened by F12 may live outside the project's ancestor tree.
    if (!version && workspaceRoots.length === 1) {
        const workspaceVersion = await readEditorVersion(workspaceRoots[0]);
        if (workspaceVersion) {
            root = workspaceRoots[0];
            version = workspaceVersion;
            if (!workspaceRoot) scopeUri = pathToFileURL(root).href;
        }
    }
    const [configured, customPaths] = await connection.workspace.getConfiguration([
        {scopeUri, section: 'unityShaderAda.editorIncludes'},
        {scopeUri, section: 'unityShaderAda.includeSearchPaths'}
    ]);
    const editorIncludes = await editorIncludeDirectory(configured, version);
    const shaderPrecisionModel = version && /^(?:6000|7000)\./.test(version)
        ? unityShaderPrecisionModel(await readFile(path.join(root, 'ProjectSettings', 'ProjectSettings.asset'), 'utf8').catch(() => undefined))
        : undefined;
    return {root, version, editorIncludes, shaderPrecisionModel, includePaths: configuredIncludePaths(customPaths, version ? root : workspaceRoot ?? directory)};
}

async function editorIncludeDirectory(configured: unknown, version?: string) {
    if (typeof configured === 'string' && configured) return configured;
    if (!version) return;
    if (process.platform === 'darwin') return macEditorIncludes(version);
    if (process.platform === 'win32') return windowsEditorIncludes(version);
}

async function loadDocument(file: string) {
    const uri = pathToFileURL(file).href;
    const open = documents.get(uri);
    if (open) return open;
    try { return TextDocument.create(uri, 'hlsl', 0, await readFile(file, 'utf8')); }
    catch { return undefined; }
}

function at(doc: TextDocument, offset: number, length: number) {
    return Location.create(doc.uri, Range.create(doc.positionAt(offset), doc.positionAt(offset + length)));
}

const passOptions = new Map<string, Map<string, ShaderPassContext>>();
const selectedPasses = new Map<string, ShaderPassContext>();
const selectedComputeKernels = new Map<string, string>();
const variantSelections = new VariantKeywordPreferences();
const variantTargets = new Map<string, VariantEnvironment>();

const readSource = async (file: string) => (await loadDocument(file))?.getText();
const describePass = (pass: ShaderPassContext) => ({
    id: pass.id, label: pass.label, passName: pass.passName, kernelName: pass.kernelName, shaderUri: pathToFileURL(pass.file).href
});

function computePass(doc: TextDocument) {
    return computeProgramContext(fileURLToPath(doc.uri), doc.getText(), selectedComputeKernels.get(doc.uri));
}

async function currentPass(doc: TextDocument, offset: number) {
    if (!doc.uri.startsWith('file:')) return;
    if (isCompute(doc)) return computePass(doc);
    if (isShaderLab(doc)) {
        return shaderPasses(fileURLToPath(doc.uri), doc.getText()).find(pass => {
            const active = pass.segments[0];
            return active && offset >= active.offset && offset < active.offset + active.text.length;
        });
    }
    const saved = selectedPasses.get(doc.uri);
    if (!saved) {
        const text = doc.getText();
        if (doc.languageId === 'hlsl' && liveCommentMacros([{text, offset: 0}]).size)
            return hlslPrograms(fileURLToPath(doc.uri), text)[0];
        return;
    }
    const source = await readSource(saved.file);
    return source === undefined ? undefined : includeOwnerPrograms(saved.file, source).find(pass => pass.id === saved.id);
}

async function requestedPass(doc: TextDocument, request: ShaderLocation) {
    const pass = await currentPass(doc, doc.offsetAt(request.position));
    if (request.version !== undefined && doc.version !== request.version) return;
    if (request.passId !== undefined && pass?.id !== request.passId) return;
    return pass;
}

function passProject(pass: ShaderPassContext) {
    return variantSelections.project(pass.id) ?? variantProjectScope(pass.file, workspaceRoots);
}

function keywordSegments(doc: TextDocument, pass: ShaderPassContext) {
    const text = doc.getText();
    return isShaderLab(doc) ? pass.segments.map(segment => ({
        text: text.slice(segment.offset, segment.offset + segment.text.length), offset: segment.offset
    })) : [{text, offset: 0}];
}

async function keywordActions(doc: TextDocument, start: number, end: number, token: CancellationToken): Promise<CodeAction[]> {
    if (!doc.uri.startsWith('file:') || (!isShaderLab(doc) && doc.languageId !== 'hlsl')) return [];
    const text = doc.getText();
    const version = doc.version;
    const pos = doc.positionAt(start);
    // The declaration or reference must be part of a preprocessor directive.
    const directive = variantKeywordTokens([{text, offset: 0}]).find(word => word.start <= start && end <= word.end);
    if (!directive) return [];
    const pass = await currentPass(doc, start);
    const contexts = pass ? [pass] : isShaderLab(doc) ? shaderPasses(fileURLToPath(doc.uri), text).filter(context =>
        context.segments.some(segment => segment.offset <= start && end <= segment.offset + segment.text.length)) : [];
    const actions: CodeAction[] = [];
    for (const context of contexts) {
        const catalog = await variantCatalog(doc, context, token);
        if (doc.version !== version || token.isCancellationRequested) return [];
        if (catalog.incomplete) continue;
        const groups = variantKeywordGroups(directive, catalog.groups).filter(group => group.keywords.includes(directive.name));
        const selections = variantSelections.get(context.id) ?? {};
        for (const group of groups) {
            const state = variantGroupState(group, selections[group.id]);
            const enable = !state.enabled.includes(directive.name);
            const contextLabel = (groups.length > 1 ? ' · ' + group.pragma + ' ' + group.keywords.join(' ') : '') +
                (contexts.length > 1 ? ' · ' + context.label : '');
            const title = `${enable ? 'Enable' : 'Disable'} shader keyword '${directive.name}'` + contextLabel;
            const change: VariantKeywordChange = {
                uri: doc.uri, position: pass ? pos : doc.positionAt(context.offset), version, passId: context.id,
                groupId: group.id, keyword: directive.name, enable
            };
            actions.push({title, kind: CodeActionKind.QuickFix,
                command: {title, command: setVariantKeywordCommand, arguments: [change]}});
            if (state.suppressed.includes(directive.name)) {
                const title = `Make shader keyword '${directive.name}' active` + contextLabel;
                actions.push({title, kind: CodeActionKind.QuickFix, command: {
                    title, command: setVariantKeywordCommand, arguments: [{...change, enable: true, promote: true}]
                }});
            }
        }
    }
    return actions;
}

function isPreviewEnabled(doc: TextDocument, pass: ShaderPassContext, liveMacros: ReadonlyMap<string, string>) {
    const preferences = variantSelections.get(pass.id);
    return preferences !== null && (preferences !== undefined || !isShaderLab(doc) || liveMacros.size > 0);
}

function couldPreview(doc: TextDocument, pass: ShaderPassContext) {
    const preferences = variantSelections.get(pass.id);
    return preferences !== null && (preferences !== undefined || !isShaderLab(doc) || doc.getText().includes('//!'));
}

// Unity 2022.3.62f3 accepts Unity pragmas from ordinary project includes on Metal.
function legacyProjectInclude(env: Awaited<ReturnType<typeof environment>>) {
    return env.version?.startsWith('2022.3.') ? (file: string) =>
        isUnityProjectSource(env.root, file) || /^Library[\\/]PackageCache[\\/]/.test(path.relative(env.root, file)) : undefined;
}

async function variantCatalog(doc: TextDocument, pass: ShaderPassContext, token: CancellationToken, allVariants = false) {
    const env = await environment(doc, pass.file);
    const resolve = (file: string, specifier: string) => resolveInclude(specifier, file, env.root, env.editorIncludes, env.includePaths);
    const source = await readSource(pass.file);
    const segments = source === undefined ? pass.segments : pass.segments.map(segment => ({
        offset: segment.offset, text: source.slice(segment.offset, segment.offset + segment.text.length)
    }));
    const liveMacros = liveCommentMacros(segments);
    for (const name of pass.kernelMacros?.keys() ?? []) liveMacros.delete(name);
    if (env.version && /^2019\./.test(env.version)) {
        const sources = segments.map(segment => segment.text);
        const {groups, skippedKeywords, implicitKeywords} = readVariantPragmas(sources);
        const conditionalCompilerIncludes = sources.some(text => /^[ \t]*#[ \t]*if(?:def|ndef)?\b/m.test(text));
        return {env, resolve, groups: applyVariantSkips(groups, skippedKeywords), implicitKeywords, origins: {}, incomplete: false,
            targetPragmas: staticShaderTargetPragmas(sources), conditionalCompilerIncludes, legacyOrdinaryInclude: undefined,
            rendererPragmas: [], rendererOrderIncomplete: true, liveMacros};
    }
    const legacyOrdinaryInclude = legacyProjectInclude(env);
    const catalog = await readPassVariantGroups({file: pass.file, segments}, readSource, resolve,
        () => token.isCancellationRequested, {legacyOrdinaryInclude,
            initialMacros: !allVariants && isPreviewEnabled(doc, pass, liveMacros) ? liveMacros : undefined});
    const origins = Object.fromEntries(catalog.locations.filter(location => location.file !== pass.file)
        .map(location => [location.groupId, {uri: pathToFileURL(location.file).href, line: location.line}]));
    const {skippedKeywords, implicitKeywords} = readVariantPragmas(catalog.pragmaSources);
    return {env, resolve, groups: applyVariantSkips(catalog.groups, skippedKeywords), implicitKeywords, origins,
        incomplete: catalog.incomplete, targetPragmas: catalog.targetPragmas,
        conditionalCompilerIncludes: catalog.conditionalCompilerIncludes, legacyOrdinaryInclude,
        rendererPragmas: catalog.rendererPragmas, rendererOrderIncomplete: catalog.rendererOrderIncomplete, liveMacros};
}

async function preview(doc: TextDocument, offset: number, token: CancellationToken, forDiagnostics = false, standalone = false) {
    if (!standalone && !isCompute(doc) && !variantSelections.size && !selectedPasses.has(doc.uri) && !doc.getText().includes('//!')) return;
    const pass = await currentPass(doc, offset) ?? (standalone && doc.languageId === 'hlsl' &&
        doc.uri.startsWith('file:') && !selectedPasses.has(doc.uri) ? hlslPrograms(fileURLToPath(doc.uri), doc.getText())[0] : undefined);
    if (!pass || !couldPreview(doc, pass)) return;
    const catalog = await variantCatalog(doc, pass, token);
    if (!isPreviewEnabled(doc, pass, catalog.liveMacros)) return;
    const analyzed = await previewInPass(doc, offset, token, pass, catalog, forDiagnostics);
    return analyzed?.rendererSupport === 'excluded' ? undefined : analyzed;
}

function passVariantEnvironment(doc: TextDocument, pass: ShaderPassContext): VariantEnvironment {
    const target = variantTargets.get(pass.id) ?? {};
    return isCompute(doc) || pass.kernelName ? {...target, stage: 'compute'} : target;
}

async function previewInPass(doc: TextDocument, offset: number, token: CancellationToken, pass: ShaderPassContext,
    {groups, implicitKeywords, env, resolve, incomplete, legacyOrdinaryInclude, targetPragmas, conditionalCompilerIncludes,
        rendererPragmas, rendererOrderIncomplete, liveMacros}:
    Awaited<ReturnType<typeof variantCatalog>>, forDiagnostics = false) {
    if (incomplete || token.isCancellationRequested) return;
    const environment = {...passVariantEnvironment(doc, pass), shaderPrecisionModel: env.shaderPrecisionModel};
    const macros = selectedVariantMacros(groups, variantSelections.get(pass.id) ?? {}, environment, env.version);
    for (const name of implicitKeywords) if (!macros.has(name)) macros.set(name, unknownMacro);
    for (const [name, value] of liveMacros) macros.set(name, value);
    const compute = environment.stage === 'compute';
    const keywordMacros = new Map(macros);
    const targetModel = conditionalCompilerIncludes ? undefined : shaderTargetMacro(targetPragmas, keywordMacros, compute);
    if (targetModel !== undefined) macros.set('SHADER_TARGET', targetModel);
    applyKernelMacros(macros, pass);
    const version = env.version && unityVersionMacro(env.version);
    if (version) macros.set('UNITY_VERSION', version);
    const prelude = forDiagnostics && env.editorIncludes && /^CGPROGRAM\b/.test(pass.segments[0]?.text ?? '')
        ? ['HLSLSupport.cginc', 'UnityShaderVariables.cginc'] : [];
    const project = (read: typeof readSource) => analyzeVariant(pass, fileURLToPath(doc.uri), offset, macros, read,
        resolve, () => token.isCancellationRequested, environment, prelude, legacyOrdinaryInclude, undefined, true);
    // Resolve conditional pragmas before projecting code with the resulting model.
    // An unresolved target stays unknown during this first pass, including in any
    // condition that itself tests SHADER_TARGET.
    const needsProjection = !compute && targetModel === undefined &&
        (conditionalCompilerIncludes || targetPragmas.some(pragma => pragma.possible));
    const sources = new Map<string, Promise<string | undefined>>();
    const read: typeof readSource = needsProjection ? file => {
        let source = sources.get(file);
        if (!source) {
            source = readSource(file);
            sources.set(file, source);
        }
        return source;
    } : readSource;
    let analysis = await project(read);
    if (needsProjection && analysis.complete && !token.isCancellationRequested) {
        const model = shaderTargetMacro(analyzedShaderTargetPragmas(analysis), keywordMacros);
        if (model !== undefined) {
            macros.set('SHADER_TARGET', model);
            analysis = await project(read);
        }
    }
    const api = compute ? undefined : environment.graphicsApi;
    const rendererSupport = api && (analysis.complete
        ? shaderRendererSupport(analysis.rendererPragmas, api, env.version)
        : conditionalCompilerIncludes || rendererOrderIncomplete ? 'unknown'
            : shaderRendererSupport(rendererPragmas, api, env.version));
    return {analysis, env, api, rendererSupport, keywords: groups.flatMap(group => group.keywords)};
}

connection.onCodeLens(async ({textDocument}, token): Promise<CodeLens[]> => {
    const doc = documents.get(textDocument.uri);
    if (!doc || !doc.uri.startsWith('file:') || (!isShaderLab(doc) && doc.languageId !== 'hlsl')) return [];
    const version = doc.version;
    const revision = branchLensRevision;
    const passes = isShaderLab(doc) ? shaderPasses(fileURLToPath(doc.uri), doc.getText()) : [await currentPass(doc, 0)];
    const lenses: CodeLens[] = [];
    for (const pass of passes) {
        if (token.isCancellationRequested || doc.version !== version || branchLensRevision !== revision) return [];
        if (!pass || !couldPreview(doc, pass)) continue;
        const catalog = await variantCatalog(doc, pass, token);
        if (!isPreviewEnabled(doc, pass, catalog.liveMacros)) continue;
        const offset = pass.file === fileURLToPath(doc.uri) ? pass.offset : 0;
        const analyzed = await previewInPass(doc, offset, token, pass, catalog);
        if (!analyzed) continue;
        if (analyzed.rendererSupport === 'excluded' && analyzed.api) {
            const position = doc.positionAt(offset);
            lenses.push({range: Range.create(position, position), command: {
                title: `${graphicsApiLabels[analyzed.api]} excluded by renderer pragmas · Select graphics API`,
                command: selectVariantTargetCommand,
                arguments: [null, {uri: doc.uri, version, passId: pass.id, position}]
            }});
            continue;
        }
        const program = isShaderLab(doc) ? pass.segments[0] : undefined;
        for (const directive of inactiveVariantDirectives(analyzed.analysis)) {
            const branch = doc.positionAt(directive);
            const shared = program && (directive < program.offset || directive >= program.offset + program.text.length);
            const target: VariantBranchLocation = {
                uri: doc.uri, version, passId: pass.id, position: doc.positionAt(offset), branch
            };
            lenses.push({range: Range.create(branch, branch), command: {
                title: shared ? `Inactive in ${pass.label} · Configure variant` : 'Inactive in this variant · Configure variant',
                command: configureInactiveBranchCommand,
                arguments: [target]
            }});
        }
    }
    return token.isCancellationRequested || doc.version !== version || branchLensRevision !== revision ? [] : lenses;
});

connection.onRequest(variantRequests.passes, async ({uri, shaders}: {uri: string; shaders: string[]}, token) => {
    const doc = documents.get(uri);
    if (!doc || isShaderLab(doc)) return [];
    const env = await environment(doc);
    const candidates = shaders.filter(candidate => candidate.startsWith('file:')).map(candidate => fileURLToPath(candidate))
        .filter(file => {
            const relative = path.relative(env.root, file);
            return relative && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative) &&
                (!env.version || isUnityProjectSource(env.root, file));
        });
    const passes = await findComputedPassContexts(fileURLToPath(uri), candidates, readSource,
        (from, specifier) => resolveInclude(specifier, from, env.root, env.editorIncludes, env.includePaths),
        () => token.isCancellationRequested, {
            version: env.version,
            legacyOrdinaryInclude: legacyProjectInclude(env),
            selections: pass => variantSelections.get(pass.id) ?? {},
            environment: pass => passVariantEnvironment(doc, pass)
        });
    if (!token.isCancellationRequested) passOptions.set(uri, new Map(passes.map(pass => [pass.id, pass])));
    return passes.map(describePass);
});

connection.onRequest(variantRequests.selectPass, ({uri, id}: {uri: string; id?: string}) => {
    if (!id) {
        if (selectedPasses.delete(uri)) diagnosticContextChanged();
        return true;
    }
    const pass = passOptions.get(uri)?.get(id);
    if (!pass) return false;
    if (selectedPasses.get(uri)?.id !== id) {
        selectedPasses.set(uri, pass);
        diagnosticContextChanged();
    }
    return true;
});

connection.onRequest(variantRequests.includeCompileOwner, async ({uri, version}: {uri: string; version: number}, token): Promise<IncludeCompileOwner | null> => {
    const doc = documents.get(uri);
    if (!doc || !uri.startsWith('file:') || !/\.(?:cginc|hlsl|hlslinc|hlsli|glslinc)$/i.test(fileURLToPath(uri))) return null;
    const selected = selectedPasses.get(uri);
    const cancelled = () => token.isCancellationRequested || doc.version !== version || selectedPasses.get(uri)?.id !== selected?.id;
    const env = await environment(doc);
    const file = fileURLToPath(uri);
    if (cancelled() || !env.version || !isUnityProjectSource(env.root, file)) return null;
    const candidates = selected ? [selected.file] : await unityProjectFiles(env.root, env.editorIncludes, /\.(?:shader|compute)$/i);
    const assets = candidates.filter(candidate => /^Assets[\\/]/.test(path.relative(env.root, candidate)));
    const snapshots = new Map<string, Promise<Buffer | undefined>>();
    const snapshot = (name: string) => {
        const existing = snapshots.get(name);
        if (existing) return existing;
        const pending = readFile(name).catch(() => undefined);
        snapshots.set(name, pending);
        return pending;
    };
    const owners = await findComputedPassContexts(file, assets, async name => (await snapshot(name))?.toString('utf8'),
        (from, specifier) => resolveInclude(specifier, from, env.root, env.editorIncludes, env.includePaths), cancelled, {
            version: env.version,
            legacyOrdinaryInclude: legacyProjectInclude(env),
            selections: pass => variantSelections.get(pass.id) ?? {},
            environment: pass => passVariantEnvironment(doc, pass)
        });
    const owner = unitySavedIncludeOwner(owners, selected?.id);
    if (!owner || cancelled()) return null;
    const data = await snapshot(owner.file);
    if (!data || cancelled()) return null;
    const catalog = owner.kernelName === undefined ? await variantCatalog(doc, owner, token) : undefined;
    if (cancelled()) return null;
    const keywords = catalog && !catalog.incomplete ? [...selectedVariantMacros(catalog.groups, variantSelections.get(owner.id) ?? {}).keys()] : undefined;
    return {...describePass(owner), sourceSha256: createHash('sha256').update(data).digest('hex'), explicit: selected !== undefined, keywords};
});

connection.onRequest(variantRequests.computeKernels, ({uri}: {uri: string}) => {
    const doc = documents.get(uri);
    if (!doc || !isCompute(doc)) return [];
    return computeKernelContexts(doc.getText()).map(kernel => kernel.name);
});

connection.onRequest(variantRequests.selectComputeKernel, ({uri, name}: {uri: string; name?: string}) => {
    const doc = documents.get(uri);
    if (!doc || !isCompute(doc)) return false;
    if (name === undefined) {
        if (selectedComputeKernels.delete(uri)) diagnosticContextChanged();
        return true;
    }
    if (!computeKernelContexts(doc.getText()).some(kernel => kernel.name === name)) return false;
    if (selectedComputeKernels.get(uri) !== name) {
        selectedComputeKernels.set(uri, name);
        diagnosticContextChanged();
    }
    return true;
});

connection.onRequest(variantRequests.state, async (request: ShaderLocation, token): Promise<VariantState> => {
    const doc = documents.get(request.uri);
    const empty = {groups: [], selections: {}, analyzing: false, reachable: true, inactive: []};
    if (!doc) return empty;
    const offset = doc.offsetAt(request.position);
    const version = doc.version;
    const revision = branchLensRevision;
    const pass = await requestedPass(doc, request);
    if (!pass) return empty;
    const catalog = await variantCatalog(doc, pass, token);
    const remembered = variantSelections.get(pass.id) ?? {};
    const selections: Record<string, string> = {};
    const suppressedKeywords: Record<string, string[]> = {};
    for (const group of catalog.groups) {
        const choice = remembered[group.id];
        if (choice === undefined) continue;
        const state = variantGroupState(group, choice);
        if (state.active && !state.implicit) selections[group.id] = state.active;
        else if (group.allowsNone) selections[group.id] = '';
        if (state.suppressed.length) suppressedKeywords[group.id] = state.suppressed;
    }
    const analyzed = isPreviewEnabled(doc, pass, catalog.liveMacros)
        ? await previewInPass(doc, offset, token, pass, catalog) : undefined;
    if (request.version !== undefined && (doc.version !== version || branchLensRevision !== revision || token.isCancellationRequested))
        return empty;
    const environment = passVariantEnvironment(doc, pass);
    const rendererSupport = analyzed?.rendererSupport;
    const projected = rendererSupport === 'excluded' ? undefined : analyzed;
    return {
        pass: describePass(pass), groups: catalog.groups, origins: catalog.origins, incomplete: catalog.incomplete,
        combinations: catalog.groups.length || catalog.incomplete ? countVariantCombinations(catalog.groups, !catalog.incomplete) : undefined,
        selections, target: variantTargets.get(pass.id),
        rendererSupport,
        analyzing: projected !== undefined,
        liveMacros: projected && catalog.liveMacros.size ? Array.from(catalog.liveMacros) : undefined,
        reachable: projected === undefined || projected.analysis.active !== undefined,
        inactive: (projected?.analysis.active?.inactive ?? []).map(range =>
            Range.create(doc.positionAt(range.start), doc.positionAt(range.end))),
        inactiveBranches: request.passId && projected ? inactiveVariantDirectives(projected.analysis).map(offset => doc.positionAt(offset)) : undefined,
        keywords: projected ? variantKeywordTokens(keywordSegments(doc, pass)).flatMap(keyword => {
            const status = variantKeywordStatus(keyword, catalog.groups, remembered, environment, catalog.env.version);
            return status ? [{range: sourceRange(doc, keyword), status}] : [];
        }) : undefined,
        suppressedKeywords,
    };
});

connection.onRequest(variantRequests.setKeyword, async (request: VariantKeywordChange, token) => {
    const doc = documents.get(request.uri);
    if (!doc || !Number.isInteger(request.version) || !request.passId || typeof request.enable !== 'boolean') return false;
    const pass = await requestedPass(doc, request);
    if (!pass) return false;
    const catalog = await variantCatalog(doc, pass, token);
    if (catalog.incomplete || token.isCancellationRequested) return false;
    const group = catalog.groups.find(candidate => candidate.id === request.groupId && candidate.keywords.includes(request.keyword));
    if (!group) return false;
    const project = await passProject(pass);
    if (!await requestedPass(doc, request) || token.isCancellationRequested) return false;
    const selections = variantSelections.get(pass.id) ?? {};
    const state = variantGroupState(group, selections[group.id]);
    const enabled = new Set(state.enabled);
    if (request.promote) {
        if (!request.enable || !state.suppressed.includes(request.keyword)) return false;
        for (const keyword of group.keywords.slice(0, group.keywords.indexOf(request.keyword))) enabled.delete(keyword);
    }
    if (request.enable) enabled.add(request.keyword);
    else enabled.delete(request.keyword);
    variantSelections.set(pass.id, project, {...selections, [group.id]: [...enabled]});
    diagnosticContextChanged();
    return true;
});

connection.onRequest(variantRequests.selectVariant, async (request: ShaderLocation & VariantSelection, token) => {
    const doc = documents.get(request.uri);
    if (!doc) return false;
    const version = doc.version;
    const pass = await requestedPass(doc, request);
    if (!pass) return false;
    const location = {...request, version, passId: pass.id};
    if (request.mode) {
        if (request.mode !== 'static' && request.mode !== 'default') return false;
        const project = await passProject(pass);
        if (!await requestedPass(doc, location) || token.isCancellationRequested) return false;
        if (request.mode === 'static') variantTargets.delete(pass.id);
        variantSelections.set(pass.id, project, request.mode === 'static' ? null : {});
        diagnosticContextChanged();
        return true;
    }
    const catalog = await variantCatalog(doc, pass, token);
    if (token.isCancellationRequested) return false;
    const group = catalog.groups.find(group => group.id === request.groupId);
    const keyword = request.keyword;
    if (!group || keyword === undefined || (!group.keywords.includes(keyword) && !(group.allowsNone && keyword === '')))
        return false;
    const project = await passProject(pass);
    if (!await requestedPass(doc, location) || token.isCancellationRequested) return false;
    variantSelections.set(pass.id, project, {...variantSelections.get(pass.id), [group.id]: keyword});
    diagnosticContextChanged();
    return true;
});

connection.onRequest(variantRequests.selectTarget, async (request: ShaderLocation & VariantTargetSelection, token) => {
    const doc = documents.get(request.uri);
    if (!doc) return false;
    const version = doc.version;
    const pass = await requestedPass(doc, request);
    if (!pass) return false;
    const {graphicsApi, stage, platformClass} = request;
    if ((graphicsApi != null && !graphicsApis.includes(graphicsApi)) ||
        (platformClass != null && !platformClasses.includes(platformClass)) ||
        (stage != null && (!shaderStages.includes(stage) || ((isCompute(doc) || pass.kernelName) && stage !== 'compute')))) return false;
    const project = await passProject(pass);
    if (!await requestedPass(doc, {...request, version, passId: pass.id}) || token.isCancellationRequested) return false;
    const target = variantTargets.get(pass.id);
    const updated = {
        graphicsApi: graphicsApi === undefined ? target?.graphicsApi : graphicsApi ?? undefined,
        stage: stage === undefined ? target?.stage : stage ?? undefined,
        platformClass: platformClass === undefined ? target?.platformClass : platformClass ?? undefined,
    };
    if (updated.graphicsApi || updated.stage || updated.platformClass) {
        variantTargets.set(pass.id, updated);
        if (!variantSelections.get(pass.id)) variantSelections.set(pass.id, project, {});
    } else {
        variantTargets.delete(pass.id);
    }
    diagnosticContextChanged();
    return true;
});

connection.onRequest(variantRequests.selectMaterial, async (request: ShaderLocation & {
    passId: string; keywords: string[];
}, token) => {
    const doc = documents.get(request.uri);
    if (!doc || isCompute(doc) || !Array.isArray(request.keywords) ||
        !request.keywords.every(keyword => typeof keyword === 'string')) return;
    const version = doc.version;
    const pass = await requestedPass(doc, request);
    if (!pass || pass.kernelName) return;
    const {groups, incomplete} = await variantCatalog(doc, pass, token);
    if (incomplete || token.isCancellationRequested) return;
    if (!groups.length) return;
    const enabled = new Set(request.keywords);
    const stripped = new Set<string>();
    for (const group of groups) {
        for (const keyword of group.removedKeywords) {
            if (group.stripped || enabled.has(keyword)) stripped.add(keyword + ' (stripped)');
        }
    }
    if (stripped.size) return {unresolved: [...stripped]};
    const {selections, unresolved} = materialVariantSelections(groups, request.keywords);
    if (!unresolved.length) {
        const project = await passProject(pass);
        if (!await requestedPass(doc, {...request, version, passId: pass.id}) || token.isCancellationRequested) return;
        variantSelections.set(pass.id, project, selections);
        diagnosticContextChanged();
    }
    return {unresolved};
});

connection.onRequest(variantRequests.resetProjectKeywords, async (request: ShaderLocation, token) => {
    const doc = documents.get(request.uri);
    if (!doc || !doc.uri.startsWith('file:') || !Position.is(request.position)) return;
    const version = doc.version;
    if (request.version !== undefined && request.version !== version) return;
    const pass = await requestedPass(doc, request);
    if (request.passId && !pass) return;
    const project = await (pass ? passProject(pass) : variantProjectScope(fileURLToPath(doc.uri), workspaceRoots));
    const current = await requestedPass(doc, {...request, version, passId: pass?.id});
    if (token.isCancellationRequested || doc.version !== version || current?.id !== pass?.id) return;
    const count = variantSelections.resetProject(project);
    if (count) diagnosticContextChanged();
    return count;
});

async function projectShaders(root: string, editorIncludes?: string) {
    const open = documents.all().filter(doc => doc.uri.startsWith('file:') && isShaderLab(doc))
        .map(doc => ({file: fileURLToPath(doc.uri), source: doc.getText()}));
    return shaderCatalog(root, editorIncludes, open);
}

async function shaderDeclarationLocation(declaration: LocatedShader) {
    const file = await loadDocument(declaration.file);
    return file && at(file, declaration.start, declaration.end - declaration.start);
}

connection.onDidChangeWatchedFiles(event => {
    const topologyChanged = event.changes.some(change => /\/ProjectSettings\/ProjectVersion\.txt$/i.test(change.uri));
    const packageChanged = event.changes.some(change => /\/Packages\/(?:manifest|packages-lock)\.json$/i.test(change.uri));
    if (topologyChanged) workspaceProjectDiscovery = undefined;
    if (topologyChanged || packageChanged || event.changes.some(change => /\.shader$/i.test(change.uri))) {
        invalidateShaderCatalog();
    }
    if (topologyChanged || packageChanged || event.changes.some(change => shaderSourceSuffix.test(change.uri))) {
        invalidateShaderSymbolCatalog();
    }
    if (event.changes.some(change => /\/ProjectSettings\/ProjectSettings\.asset$/i.test(change.uri))) diagnosticContextChanged();
    branchLensContextChanged();
});
connection.onDidChangeConfiguration(diagnosticContextChanged);
connection.onInitialized(async () => {
    if (supportsWorkspaceFolders) {
        connection.workspace.onDidChangeWorkspaceFolders(({added, removed}) => {
            const dropped = new Set(removed.filter(folder => folder.uri.startsWith('file:')).map(folder => fileURLToPath(folder.uri)));
            const incoming = added.filter(folder => folder.uri.startsWith('file:')).map(folder => fileURLToPath(folder.uri));
            workspaceRoots = [...new Set([...workspaceRoots.filter(root => !dropped.has(root)), ...incoming])];
            workspaceProjectDiscovery = undefined;
            invalidateShaderCatalog();
            invalidateShaderSymbolCatalog();
            diagnosticContextChanged();
        });
    }
    if (supportsWatchers) {
        await connection.client.register(DidChangeWatchedFilesNotification.type, {
            watchers: [{globPattern: '**/*.{shader,compute,raytrace,hlsl,hlsli,hlslinc,cginc}'},
                {globPattern: '**/Packages/{manifest,packages-lock}.json'},
                {globPattern: '**/ProjectSettings/{ProjectVersion.txt,ProjectSettings.asset}'}]
        });
    }
});

async function discoverWorkspaceProjects(folders: readonly string[]) {
    const markerUris = await connection.sendRequest<string[]>(workspaceProjectFilesRequest, {}).catch(() => []);
    const roots = new Set(folders);
    for (const uri of markerUris) {
        if (!uri.startsWith('file:')) continue;
        const root = path.dirname(path.dirname(fileURLToPath(uri)));
        if (enclosingWorkspace(root, folders)) roots.add(root);
    }
    const projects = await Promise.all([...roots].sort().map(async root => {
        const version = await readEditorVersion(root).catch(() => undefined);
        return version ? [{root, version}] : [];
    }));
    return projects.flat();
}

connection.onWorkspaceSymbol(async ({query}, token) => {
    if (!workspaceRoots.length || token.isCancellationRequested) return [];
    if (!workspaceProjectDiscovery || workspaceProjectDiscovery.expires <= Date.now()) {
        workspaceProjectDiscovery = {expires: Date.now() + 30_000, projects: discoverWorkspaceProjects(workspaceRoots)};
    }
    const discovery = workspaceProjectDiscovery;
    const projects = await discovery.projects;
    if (token.isCancellationRequested || workspaceProjectDiscovery !== discovery) return [];
    const symbols = await Promise.all(projects.map(async ({root, version}) => {
        const configured = await connection.workspace.getConfiguration({
            scopeUri: pathToFileURL(root).href, section: 'unityShaderAda.editorIncludes'
        });
        const editorIncludes = await editorIncludeDirectory(configured, version);
        if (token.isCancellationRequested) return [];
        return workspaceShaderSymbols(root, editorIncludes, () => documents.all()
            .filter(document => document.uri.startsWith('file:'))
            .map(document => ({file: fileURLToPath(document.uri), document})));
    }));
    return token.isCancellationRequested || workspaceProjectDiscovery !== discovery ? []
        : findWorkspaceShaderSymbols(symbols.flat(), query);
});

async function target(doc: TextDocument, offset: number, token: CancellationToken) {
    const source = doc.getText();
    if (isCsharp(doc)) {
        const env = await environment(doc);
        if (!env.version) return;
        const uses = await csharpDocumentUses(doc, env.root, env.version, token);
        const reference = uses && shaderUseAt(uses, offset);
        if (!reference) return;
        const declarations = await projectShaders(env.root, env.editorIncludes);
        if (token.isCancellationRequested) return;
        const matches = declarations.filter(item => item.kind === 'shader' && item.name === reference.name);
        return (await Promise.all(matches.map(shaderDeclarationLocation))).filter(location => location !== undefined);
    }
    const isShader = isShaderLab(doc);
    if (isShader) {
        const reference = shaderReferences(source).references.find(reference => offset >= reference.start && offset <= reference.end);
        if (reference) {
            const env = await environment(doc);
            const declarations = await projectShaders(env.root, env.editorIncludes);
            if (token.isCancellationRequested) return;
            const kind = reference.kind === 'fallback' ? 'shader' : 'pass';
            const matches = declarations.filter(declaration => declaration.kind === kind && declaration.name === reference.name);
            const locations = await Promise.all(matches.map(shaderDeclarationLocation));
            return locations.filter(location => location !== undefined);
        }
    }
    const evaluated = await preview(doc, offset, token);
    const view = evaluated?.analysis.active;
    if (view?.inactive.some(range => offset >= range.start && offset < range.end)) return;
    const computedInclude = view?.computedIncludes.find(include => include.start <= offset && offset <= include.end);
    if (computedInclude && !token.isCancellationRequested)
        return Location.create(pathToFileURL(computedInclude.target).href, Range.create(0, 0, 0, 0));
    const segments = view?.segments ?? visibleSegments(source, offset, isShader);
    if (!segments.length) return;
    const symbolGraphs = await currentHlslSymbolGraphs(doc, offset, token);
    const direct = unambiguousHlslSite(symbolGraphs, fileURLToPath(doc.uri), offset);
    const symbol = direct ?? (hlslMacroReplacementAt(doc, offset)
        ? (await projectHlslSymbolBinding(doc, offset, token))?.selection : undefined);
    if (symbol) {
        const declaration = await loadDocument(symbol.declaration.file);
        if (declaration && !token.isCancellationRequested)
            return at(declaration, symbol.declaration.start, symbol.declaration.end - symbol.declaration.start);
    }
    const explicit = hlslMemberAccess(segments[0], offset);
    const method = !explicit && hlslMethodAt(segments[0], offset);
    const implicit = method && hlslImplicitAccess(method, offset);
    const member = explicit ?? (method && implicit && !implicit.shadowed &&
        method.owner.fields.some(field => field.name === implicit.name) ?
        {receiver: 'this', receiverOffset: offset, ...implicit} : undefined);
    if (member && member.start < member.end) {
        if (inCommentOrString(source.slice(segments[0].offset, offset))) return;
        const binding = await hlslMemberBinding(doc, segments, evaluated, member, token);
        const field = binding?.fields.find(field => field.name === source.slice(member.start, member.end));
        if (!binding || !field) return;
        const definition = await loadDocument(fileURLToPath(binding.uri));
        if (!definition || token.isCancellationRequested) return;
        return at(definition, field.start, field.end - field.start);
    }
    const local = await localShaderBinding(doc, offset, token, false);
    if (local) return at(doc, local.binding.declaration.start, local.binding.name.length);
    const env = evaluated?.env ?? await environment(doc, selectedPasses.get(doc.uri)?.file);
    const resolve = (file: TextDocument, spec: string) =>
        resolveInclude(spec, fileURLToPath(file.uri), env.root, env.editorIncludes, env.includePaths);

    for (const inc of segments[0].text.matchAll(includes)) {
        const start = segments[0].offset + inc.index! + inc[0].lastIndexOf(inc[1]);
        if (offset >= start && offset <= start + inc[1].length) {
            const file = await resolve(doc, inc[1]);
            return file ? Location.create(pathToFileURL(file).href, Range.create(0,0,0,0)) : undefined;
        }
    }
    let start = offset, end = offset;
    while (start > 0 && /\w/.test(source[start - 1])) start--;
    while (end < source.length && /\w/.test(source[end])) end++;
    const name = source.slice(start, end);
    if (!name || !segments[0].text.slice(start - segments[0].offset, end - segments[0].offset).trim()) return;
    if (/\.\s*$/.test(segments[0].text.slice(0, start - segments[0].offset))) return;
    const qualified = hlslNamespaceCompletion(source, end, segments[0]);
    if (qualified && !/^\s*\(/.test(source.slice(end))) return;
    const scoped = qualified || hlslNamespaceAt(hlslNamespaceScopes(segments[0]), offset).path;
    const semantic = await functionShaderBinding(doc, offset, token, false, undefined, undefined, evaluated?.analysis);
    if (semantic) {
        if (semantic.index.ambiguous) return [];
        const {source: snapshot, token: span} = semantic.index.definition;
        if (semantic.index.occurrences.some(item => item.source.file === semantic.file && item.token.start === semantic.selection.offset))
            return Location.create(semantic.uri(snapshot), sourceRange(semantic.document(snapshot), span));
        if (semantic.index.definition.kind === 'declaration' && semantic.index.definition.token.parameters.some(parameter =>
            parameter.qualifier === 'out' || parameter.qualifier === 'inout')) return [];
    }
    if (scoped) return [];
    if (view && evaluated) {
        for (const file of [view, ...evaluated.analysis.sources.filter(source => source !== view)]) {
            for (const segment of file.segments) {
                const position = functionOffset(segment, name);
                if (position === undefined) continue;
                const definition = await loadDocument(file.file);
                if (definition) return at(definition, position, name.length);
            }
        }
        return;
    }
    return (await findFunction(doc, segments, name, resolve, token)).location;
}

type Resolve = (document: TextDocument, specifier: string) => Promise<string | undefined>;

async function findFunction(document: TextDocument, segments: Segment[], name: string, resolve: Resolve,
    token: CancellationToken): Promise<{ location?: Location; incomplete: boolean }> {
    const visited = new Set([document.uri]);
    let incomplete = false;

    async function find(file: TextDocument, visible: Segment[]): Promise<Location | undefined> {
        if (token.isCancellationRequested) return;
        for (const segment of visible) {
            const pos = functionOffset(segment, name);
            if (pos !== undefined) return at(file, pos, name.length);
        }
        for (const segment of visible) {
            // The static resolver cannot evaluate a filename supplied by a macro.
            if (dynamicInclude.test(segment.text))
                incomplete = true;
            for (const inc of segment.text.matchAll(includes)) {
                if (token.isCancellationRequested) return;
                const resolved = await resolve(file, inc[1]);
                if (!resolved) {
                    incomplete = true;
                    continue;
                }
                const uri = pathToFileURL(resolved).href;
                if (visited.has(uri)) continue;
                visited.add(uri);
                const dep = await loadDocument(resolved);
                if (!dep) {
                    incomplete = true;
                    continue;
                }
                const location = await find(dep, visibleSegments(dep.getText(), 0, false));
                if (location) return location;
            }
        }
    }

    const location = await find(document, segments);
    return {location, incomplete};
}

interface ShaderRefactorRequest {
    textDocument: {uri: string};
    position: Position;
}

async function csharpDocumentUses(doc: TextDocument, root: string, version: string, token: CancellationToken) {
    const file = fileURLToPath(doc.uri);
    const source = doc.getText();
    const revision = doc.version;
    const project = await csharpShaderProject({root, version, file, drafts: currentDrafts()});
    if (token.isCancellationRequested || doc.version !== revision) return;
    if (!project) return shaderUses(file, source);
    return project.files.filter(result => matchesCsharpSource(result, source))
        .flatMap(result => result.uses.map((use): ShaderUse => ({kind: 'shader', ...use})));
}

async function shaderUse(request: ShaderRefactorRequest, token: CancellationToken) {
    const doc = documents.get(request.textDocument.uri);
    if (!doc || (!isShaderLab(doc) && !isCsharp(doc))) return;
    const source = doc.getText();
    const version = doc.version;
    const file = fileURLToPath(doc.uri);
    const offset = doc.offsetAt(request.position);
    if (isCsharp(doc)) {
        const env = await environment(doc);
        if (!env.version) return;
        const uses = await csharpDocumentUses(doc, env.root, env.version, token);
        if (doc.version !== version) return;
        const use = uses && shaderUseAt(uses, offset);
        if (use) return {doc, source, version, file, use};
        return;
    }
    const use = shaderUseAt(shaderUses(file, source), offset);
    if (use) return {doc, source, version, file, use};
}

const refactorError = (message: string) => new ResponseError(ErrorCodes.InvalidRequest, message);

function currentDrafts() {
    return documents.all().filter(doc => doc.uri.startsWith('file:') && (isShaderLab(doc) || isCsharp(doc)))
        .map(doc => ({file: fileURLToPath(doc.uri), text: doc.getText(), version: doc.version}));
}

function sourceRange(doc: TextDocument, span: {start: number; end: number}) {
    return Range.create(doc.positionAt(span.start), doc.positionAt(span.end));
}

async function localShaderBinding(doc: TextDocument, offset: number, token: CancellationToken, allContexts: boolean, inline = false) {
    if (!doc.uri.startsWith('file:') || (!isShaderLab(doc) && doc.languageId !== 'hlsl')) return;
    const source = doc.getText();
    const segments = visibleSegments(source, offset, isShaderLab(doc));
    const first = segments[0];
    if (!first) return;
    const program = {offset: first.offset, text: source.slice(first.offset, first.offset + first.text.length)};
    const scoped = hlslNamespaceAt(hlslNamespaceScopes(program), offset).segment;
    const segment = hlslMethodAt(scoped, offset)?.segment ?? scoped;
    if (!inline && !findLocalBinding(segment, offset)) return;
    const context = await localMacroContext(doc, offset, segments, token, allContexts);
    if (!context) return;
    const aliases = inline ? context.numericAliases : undefined;
    const binding = findLocalBinding(segment, offset, context.macros, aliases);
    const macros = aliases?.size ? new Set([...context.macros].filter(name => !aliases.has(name))) : context.macros;
    if (binding) return {segment, binding, ...context, macros};
}

async function projectPassesIncluding(file: string, env: Awaited<ReturnType<typeof environment>>,
    read: (file: string) => Promise<string | undefined>, resolve: (from: string, specifier: string) => Promise<string | undefined>,
    cancelled: () => boolean) {
    const suffix = /\.(?:shader|compute|raytrace)$/i;
    const files = new Set(await unityProjectFiles(env.root, env.editorIncludes, suffix));
    for (const draft of documents.all()) {
        if (!draft.uri.startsWith('file:')) continue;
        const draftFile = fileURLToPath(draft.uri);
        if (isUnityProjectSource(env.root, draftFile) && suffix.test(draftFile)) files.add(draftFile);
    }
    return findPassContexts(file, [...files], read, resolve, cancelled, (name, text) =>
        /\.(?:compute|raytrace)$/i.test(name) ? [{file: name, id: name, label: name, offset: 0,
            segments: visibleSegments(text, 0, false)}] : shaderPasses(name, text));
}

async function localMacroContext(doc: TextDocument, offset: number, segments: Segment[], token: CancellationToken,
    allContexts: boolean) {
    if (!doc.uri.startsWith('file:') || !segments.length) return;
    const source = doc.getText();
    const version = doc.version;
    const file = fileURLToPath(doc.uri);
    const first = segments[0];
    const env = await environment(doc, allContexts ? undefined : selectedPasses.get(doc.uri)?.file);
    const reads = new Map<string, string | undefined>([[file, source]]);
    const read = async (name: string) => {
        if (!reads.has(name)) reads.set(name, await readSource(name));
        return reads.get(name);
    };
    const resolutions = new Map<string, string | undefined>();
    const resolve = async (from: string, specifier: string) => {
        const key = from + '\0' + specifier;
        if (!resolutions.has(key)) resolutions.set(key, await resolveInclude(specifier, from, env.root, env.editorIncludes, env.includePaths));
        return resolutions.get(key);
    };
    const sources: HlslSource[] = [];
    const added = new Set<string>();
    function add(name: string, items: readonly Segment[]) {
        for (const item of items) {
            const key = name + '\0' + item.offset;
            if (added.has(key)) continue;
            added.add(key);
            const text = /^CG(?:PROGRAM|INCLUDE)\b/.test(item.text) && env.editorIncludes
                ? '#include "HLSLSupport.cginc"\n#include "UnityShaderVariables.cginc"\n' + item.text : item.text;
            sources.push({file: name, text});
        }
    }
    add(file, segments);
    const cancelled = () => token.isCancellationRequested || doc.version !== version;
    if (isShaderLab(doc) && /^\w+INCLUDE\b/.test(first.text)) {
        for (const pass of shaderPasses(file, source)) {
            if (pass.segments.some(item => item.offset === first.offset)) add(file, pass.segments);
        }
    } else if (!isShaderLab(doc) && /\.(?:cginc|hlsli?|hlslinc)$/i.test(file)) {
        if (allContexts && env.version && isUnityProjectSource(env.root, file)) {
            const contexts = await projectPassesIncluding(file, env, read, resolve, cancelled);
            for (const context of contexts) add(context.file, context.segments);
        } else {
            const pass = await currentPass(doc, offset);
            if (pass) add(pass.file, pass.segments);
        }
    }
    const context = await hlslRefactorContext(sources, read, resolve, cancelled);
    if (!context || cancelled()) return;
    return {...context, env, file, version};
}

async function shaderReferenceMatches(token: CancellationToken, target: Awaited<ReturnType<typeof shaderUse>>) {
    if (!target) return;
    const env = await environment(target.doc);
    if (!env.version) return;
    const index = await indexShaderRefactoring(env.root, env.editorIncludes, currentDrafts(),
        () => token.isCancellationRequested, target.use.kind === 'shader', env.version);
    if (token.isCancellationRequested || target.doc.version !== target.version) return;
    const matches = index.files.map(file => ({
        ...file, uses: file.uses.filter(use => sameShaderIdentity(use, target.use))
    })).filter(file => file.uses.length > 0);
    const declarations = matches.flatMap(file => file.uses.filter(use => use.declaration));
    return {target, env, index, matches, declarations};
}

async function hlslRefactorWorkspace(doc: TextDocument, segment: Segment, offset: number,
    token: CancellationToken, wholeProject: boolean, localOnly = false) {
    const source = doc.getText();
    const version = doc.version;
    const env = await environment(doc);
    const paths = new Map<string, Promise<string>>();
    const canonical = (file: string) => {
        if (!paths.has(file)) paths.set(file, realpath(file).catch(() => path.normalize(file)));
        return paths.get(file)!;
    };
    const root = await canonical(env.root);
    const file = await canonical(fileURLToPath(doc.uri));
    const open = new Map<string, TextDocument>();
    for (const candidate of documents.all()) {
        if (!candidate.uri.startsWith('file:') || (!isShaderLab(candidate) && candidate.languageId !== 'hlsl')) continue;
        const name = await canonical(fileURLToPath(candidate.uri));
        const duplicate = open.get(name);
        if (duplicate && duplicate.getText() !== candidate.getText()) return;
        open.set(name, candidate);
    }
    open.set(file, doc);
    const snapshots = new Map<string, Promise<SourceSnapshot | undefined>>([[file, Promise.resolve({file, text: source, version})]]);
    async function read(requested: string) {
        const name = await canonical(requested);
        if (!snapshots.has(name)) {
            const draft = open.get(name);
            const draftVersion = draft?.version ?? null;
            const text = draft ? Promise.resolve(draft.getText()) : readFile(name, 'utf8').catch(() => undefined);
            snapshots.set(name, text.then(value => value === undefined ? undefined :
                {file: name, text: value, version: draftVersion}));
        }
        return snapshots.get(name)!;
    }
    const resolutions = new Map<string, Promise<string | undefined>>();
    const resolve = (from: string, name: string) => {
        const id = from + '\0' + name;
        if (!resolutions.has(id)) resolutions.set(id, resolveInclude(name, from, root, env.editorIncludes, env.includePaths)
            .then(found => found ? canonical(found) : undefined));
        return resolutions.get(id)!;
    };
    const cancelled = () => token.isCancellationRequested || doc.version !== version;
    const activePrograms = hlslPrograms(file, source);
    const computeOrRay = /\.(?:compute|raytrace)$/i.test(file);
    let programs = activePrograms;
    if (!wholeProject && isShaderLab(doc)) {
        programs = activePrograms.filter(program => program.segments.some(item => item.offset === segment.offset));
    } else if (!wholeProject && !computeOrRay && selectedPasses.has(doc.uri)) {
        const pass = await currentPass(doc, offset);
        if (pass) programs = [pass];
    } else if (!localOnly && env.version && (wholeProject || !computeOrRay)) {
        const suffix = /\.(?:shader|compute|raytrace)$/i;
        const files = new Set(await Promise.all((await unityProjectFiles(root, env.editorIncludes, suffix)).map(canonical)));
        for (const name of open.keys()) if (isUnityProjectSource(root, name) && suffix.test(name)) files.add(name);
        programs = [];
        for (const name of files) {
            if (cancelled()) return;
            const snapshot = await read(name);
            if (snapshot) programs.push(...hlslPrograms(snapshot.file, snapshot.text));
        }
    }
    const uri = (snapshot: SourceSnapshot) => open.get(snapshot.file)?.uri ?? pathToFileURL(snapshot.file).href;
    const document = (snapshot: SourceSnapshot) => TextDocument.create(uri(snapshot), 'hlsl', snapshot.version ?? 0, snapshot.text);
    const unchanged = async () => {
        for (const promise of snapshots.values()) {
            if (cancelled()) return false;
            const snapshot = await promise;
            if (!snapshot) continue;
            const candidate = documents.get(uri(snapshot));
            if ((candidate?.version ?? null) !== snapshot.version) return false;
            if ((candidate ? candidate.getText() : await readFile(snapshot.file, 'utf8').catch(() => undefined)) !== snapshot.text)
                return false;
        }
        return !cancelled();
    };
    return {inputs: {programs, read, resolve, cancelled, editorIncludes: Boolean(env.editorIncludes), shaderPrecisionModel: env.shaderPrecisionModel},
        activePrograms, standaloneInclude: !isShaderLab(doc) && !computeOrRay, file, root, document, uri, unchanged};
}

function refactorSegment(doc: TextDocument, offset: number): Segment | undefined {
    if (!doc.uri.startsWith('file:') || (!isShaderLab(doc) && doc.languageId !== 'hlsl')) return;
    return visibleSegments(doc.getText(), offset, isShaderLab(doc))[0];
}

type SymbolGraphIo = {read: (file: string) => Promise<string | undefined>;
    resolve?: (from: string, specifier: string) => Promise<string | undefined>;
    cancelled: () => boolean};

async function programSymbolGraph(doc: TextDocument, pass: ShaderPassContext, token: CancellationToken,
    io: SymbolGraphIo, allVariants: boolean) {
    const catalog = await variantCatalog(doc, pass, token, allVariants);
    const environment = allVariants ? {} : variantTargets.get(pass.id) ?? {};
    const compute = /\.compute$/i.test(pass.file);
    const target: VariantEnvironment = {...environment, ...(compute ? {stage: 'compute' as const} : {}),
        shaderPrecisionModel: catalog.env.shaderPrecisionModel};
    const configured = !allVariants && isPreviewEnabled(doc, pass, catalog.liveMacros);
    const macros = configured ? selectedVariantMacros(catalog.groups, variantSelections.get(pass.id) ?? {}, target, catalog.env.version)
        : new Map(catalog.groups.flatMap(group => group.keywords.map(name => [name, unknownMacro] as const)));
    for (const name of catalog.implicitKeywords) if (!macros.has(name)) macros.set(name, unknownMacro);
    for (const [name, value] of catalog.liveMacros) {
        if (configured) macros.set(name, value);
        else if (allVariants) macros.set(name, unknownMacro);
    }
    const model = catalog.conditionalCompilerIncludes ? undefined : shaderTargetMacro(catalog.targetPragmas, macros, compute);
    if (model !== undefined) macros.set('SHADER_TARGET', model);
    applyKernelMacros(macros, pass);
    const version = catalog.env.version && unityVersionMacro(catalog.env.version);
    if (version) macros.set('UNITY_VERSION', version);
    const prelude = catalog.env.editorIncludes && /^CGPROGRAM\b/.test(pass.segments[0]?.text ?? '')
        ? ['HLSLSupport.cginc', 'UnityShaderVariables.cginc'] : [];
    return buildHlslSymbolGraph(pass, io.read, io.resolve ?? catalog.resolve, io.cancelled,
        {macros, environment: target, prelude, legacyOrdinaryPragmas: catalog.legacyOrdinaryInclude});
}

const symbolGraphCache = new Map<string, {revision: number; expires: number; result: Promise<HlslSymbolGraph>}>();

async function currentHlslSymbolGraphs(doc: TextDocument, offset: number, token: CancellationToken) {
    const segment = refactorSegment(doc, offset);
    if (!segment || token.isCancellationRequested) return [];
    const file = fileURLToPath(doc.uri);
    const program = await currentPass(doc, offset);
    const programs = program ? [program] : hlslPrograms(file, doc.getText())
        .filter(pass => pass.segments.some(item => item.offset === segment.offset));
    if (symbolGraphCache.size > 128) symbolGraphCache.clear();
    const revision = branchLensRevision;
    return Promise.all(programs.map(pass => {
        const key = JSON.stringify([doc.uri, doc.version, pass.id]);
        let entry = symbolGraphCache.get(key);
        if (!entry || entry.revision !== revision || entry.expires <= Date.now()) {
            const result = programSymbolGraph(doc, pass, token, {read: readSource,
                cancelled: () => branchLensRevision !== revision}, false);
            entry = {revision, expires: Date.now() + 1200, result};
            symbolGraphCache.set(key, entry);
        }
        return entry.result;
    }));
}

function unambiguousHlslSite(graphs: readonly HlslSymbolGraph[], file: string, offset: number) {
    const bindings = graphs.map(graph => hlslGraphOccurrence(graph, file, offset));
    const first = bindings[0];
    return first && bindings.every(binding => binding?.declaration.file === first.declaration.file &&
        binding.declaration.start === first.declaration.start) ? first : undefined;
}

function hlslMacroReplacementAt(doc: TextDocument, offset: number) {
    const cursor = doc.positionAt(offset);
    const text = doc.getText(Range.create(cursor.line, 0, cursor.line + 1, 0));
    const directive = /^[ \t]*#[ \t]*define[ \t]+[A-Za-z_]\w*(?:\([^()\r\n]*\))?[ \t]*/.exec(text);
    return Boolean(directive && directive[0].length <= cursor.character && !inCommentOrString(text.slice(0, cursor.character)));
}

async function projectHlslSymbolBinding(doc: TextDocument, offset: number, token: CancellationToken, newName?: string) {
    const segment = refactorSegment(doc, offset);
    if (!segment) return;
    const file = fileURLToPath(doc.uri);
    const selection = unambiguousHlslSite(await currentHlslSymbolGraphs(doc, offset, token), file, offset);
    if (selection?.declaration.local || !selection && !hlslMacroReplacementAt(doc, offset) || token.isCancellationRequested) return;
    const workspace = await hlslRefactorWorkspace(doc, segment, offset, token, true);
    if (!workspace) return;
    const {read, resolve, cancelled} = workspace.inputs;
    const canonicalSelection = selection && await read(selection.declaration.file);
    const preferred = selection && canonicalSelection &&
        {...selection, declaration: {...selection.declaration, file: canonicalSelection.file}};
    const graphs: HlslSymbolGraph[] = [];
    for (const program of workspace.inputs.programs) {
        if (cancelled()) return;
        const snapshot = await read(program.file);
        if (!snapshot) continue;
        const kernels = /\.compute$/i.test(program.file) ? includeOwnerPrograms(program.file, snapshot.text) : [];
        for (const context of kernels.length ? kernels : [program]) {
            graphs.push(await programSymbolGraph(doc, context, token, {read: async file => (await read(file))?.text,
                resolve, cancelled}, true));
        }
    }
    if (cancelled()) return;
    let index = indexHlslSymbol(graphs, workspace.file, offset, newName, preferred);
    if (!index && workspace.standaloneInclude) {
        for (const program of workspace.activePrograms) {
            graphs.push(await programSymbolGraph(doc, program, token, {read: async file => (await read(file))?.text,
                resolve, cancelled}, true));
        }
        index = indexHlslSymbol(graphs, workspace.file, offset, newName, preferred);
    }
    if (!index || cancelled()) return;
    const occurrences = [];
    for (const occurrence of index.occurrences) {
        const source = await read(occurrence.file);
        if (!source) return;
        occurrences.push({source, start: occurrence.start, end: occurrence.end,
            declaration: occurrence.file === occurrence.declaration.file && occurrence.start === occurrence.declaration.start});
    }
    let materialProperty = false;
    if (index.chosen.declaration.kind === 'variable') for (const graph of index.related) {
        if (!/\.shader$/i.test(graph.root)) continue;
        const root = await read(graph.root);
        if (root && shaderSourceSymbols(root.text, '.shader').some(symbol => symbol.kind === 'property' && symbol.name === index.chosen.name)) {
            materialProperty = true;
            break;
        }
    }
    return {...workspace, selection: index.chosen, occurrences, safe: index.safe, conflict: index.conflict, materialProperty};
}

async function functionShaderBinding(doc: TextDocument, offset: number, token: CancellationToken, wholeProject: boolean,
    newName?: string, signatureCursor?: number, projection?: VariantAnalysis) {
    const segment = refactorSegment(doc, offset);
    const selection = segment && (hlslFunctionSelection(segment, offset) ??
        (signatureCursor === undefined ? undefined : partialHlslFunctionSelection(segment, signatureCursor)));
    if (!segment || !selection) return;
    const workspace = await hlslRefactorWorkspace(doc, segment, offset, token, wholeProject);
    if (!workspace) return;
    const {file, inputs, standaloneInclude, activePrograms} = workspace;
    const ranked = {...inputs, rankOverloads: true, includeCandidates: signatureCursor !== undefined, projection};
    let index = await indexHlslFunction(selection, file, ranked, newName);
    if (!index && !projection && !inputs.cancelled() && standaloneInclude)
        index = await indexHlslFunction(selection, file, {...ranked, programs: activePrograms}, newName);
    if (!index || inputs.cancelled()) return;
    return {...workspace, selection, index};
}

async function analyzeSignatureActions(doc: TextDocument, start: number, end: number, token: CancellationToken,
    includeTypes = false) {
    const segment = refactorSegment(doc, start);
    if (!segment) return;
    const selected = hlslSignatureSelection(segment, start);
    const parameter = selected && end <= selected.selection.occurrence.token.list.slots[selected.parameter].end ? selected : undefined;
    const returned = includeTypes ? hlslReturnTypeSelection(segment, start) : undefined;
    const returnType = returned && end <= returned.range.end ? returned : undefined;
    if (!parameter && !returnType) return;
    const workspace = await hlslRefactorWorkspace(doc, segment, start, token, true);
    if (!workspace) return;
    const {file, inputs, standaloneInclude, activePrograms} = workspace;
    const fallback = standaloneInclude ? {...inputs, programs: activePrograms} : undefined;
    let configuration: HlslArgumentConfiguration | undefined;
    const plans = parameter ? await hlslChangeSignature(parameter.selection, parameter.parameter, file, inputs, fallback,
        {configureArguments: value => {configuration = value;}, parameterTypeChanges: includeTypes}) : [];
    if (returnType && !token.isCancellationRequested)
        plans.push(...await hlslChangeSignature(returnType.selection, undefined, file, inputs, fallback));
    if (token.isCancellationRequested) return;
    return {workspace, plans, configuration};
}

type SignatureWorkspace = NonNullable<Awaited<ReturnType<typeof hlslRefactorWorkspace>>>;

function signatureEdit(workspace: SignatureWorkspace, plan: HlslSignaturePlan) {
    return {documentChanges: plan.files.map(item => {
        const document = workspace.document(item.source);
        return TextDocumentEdit.create({uri: workspace.uri(item.source), version: item.source.version},
            item.replacements.map(edit => TextEdit.replace(sourceRange(document, edit), edit.text)));
    })};
}

function argumentChoices(workspace: SignatureWorkspace, configuration: HlslArgumentConfiguration): HlslArgumentChoices {
    const sites = configuration.sites.map(site => ({
        uri: workspace.uri(site.source),
        position: workspace.document(site.source).positionAt(site.start),
        call: site.source.text.slice(site.start, site.end).replace(/\s+/g, ' ').slice(0, 180),
        suggested: site.suggested
    }));
    const fingerprint = createHash('sha256').update(JSON.stringify([
        configuration.name, configuration.functionName, configuration.type, sites,
        configuration.sources.map(source => [source.file, source.text]).sort(([left], [right]) => left.localeCompare(right))
    ])).digest('hex');
    return {fingerprint, name: configuration.name, functionName: configuration.functionName, type: configuration.type, sites};
}

async function signatureActions(doc: TextDocument, start: number, end: number, token: CancellationToken): Promise<CodeAction[]> {
    const analysis = await analyzeSignatureActions(doc, start, end, token, true);
    if (!analysis) return [];
    const {workspace, plans, configuration} = analysis;
    if (!plans.length && !configuration) return [];
    const editable = new Set<string>();
    const files = [...plans.flatMap(plan => plan.files.map(edit => edit.source.file)),
        ...(configuration?.sources.map(source => source.file) ?? [])];
    for (const name of new Set(files)) {
        if (token.isCancellationRequested) return [];
        if (await canRenameShaderSource(workspace.root, name)) editable.add(name);
    }
    if (!await workspace.unchanged()) return [];
    const actions: CodeAction[] = plans.filter(plan => plan.files.every(item => editable.has(item.source.file))).map(plan => ({
        title: plan.title, kind: changeSignatureKind, edit: signatureEdit(workspace, plan)
    }));
    if (configuration?.sources.every(source => editable.has(source.file))) {
        const title = `Configure arguments for '${configuration.name}'`;
        actions.push({title, kind: changeSignatureKind,
            command: {title, command: configureHlslArgumentsCommand,
                arguments: [{uri: doc.uri, version: doc.version, position: doc.positionAt(start)} satisfies HlslArgumentOrigin]}});
    }
    return actions;
}

async function freshArgumentConfiguration(origin: HlslArgumentOrigin, token: CancellationToken) {
    if (typeof origin?.uri !== 'string' || !Position.is(origin.position) || !Number.isInteger(origin.version)) return;
    const doc = documents.get(origin.uri);
    if (!doc || doc.version !== origin.version) return;
    const offset = doc.offsetAt(origin.position);
    const data = await analyzeSignatureActions(doc, offset, offset, token);
    if (!data?.configuration) return;
    const {workspace, configuration} = data;
    for (const source of configuration.sources) {
        if (token.isCancellationRequested || !await canRenameShaderSource(workspace.root, source.file)) return;
    }
    if (await workspace.unchanged()) return {workspace, configuration, choices: argumentChoices(workspace, configuration)};
}

connection.onRequest(hlslArgumentRequests.prepare, async (origin: HlslArgumentOrigin, token) =>
    (await freshArgumentConfiguration(origin, token))?.choices ?? null);

connection.onRequest(hlslArgumentRequests.configure, async (request: HlslArgumentRequest, token): Promise<HlslArgumentResult> => {
    const stale = {message: 'The source changed. Run Configure Arguments from the call again.', stale: true as const};
    if (!request || !Array.isArray(request.values) || !request.values.every(value => typeof value === 'string'))
        return {message: 'Provide one expression for each call.'};
    const data = await freshArgumentConfiguration(request.origin, token);
    if (!data || data.choices.fingerprint !== request.fingerprint) return stale;
    const result = await data.configuration.configure(request.values);
    if (!('plan' in result)) return result;
    if (token.isCancellationRequested || !await data.workspace.unchanged()) return stale;
    return {edit: signatureEdit(data.workspace, result.plan), sources: data.configuration.sources.map(source => ({
        uri: data.workspace.uri(source), version: source.version,
        digest: createHash('sha256').update(source.text).digest('hex')
    }))};
});

async function fieldShaderBinding(doc: TextDocument, offset: number, token: CancellationToken, newName?: string) {
    const segment = refactorSegment(doc, offset);
    const selection = segment && hlslFieldSelection(segment, offset);
    if (!segment || !selection) return;
    const workspace = await hlslRefactorWorkspace(doc, segment, offset, token, true);
    if (!workspace) return;
    const {file, inputs, standaloneInclude, activePrograms} = workspace;
    let index = await indexHlslField(selection, file, inputs, newName);
    if (!index && !inputs.cancelled() && standaloneInclude)
        index = await indexHlslField(selection, file, {...inputs, programs: activePrograms}, newName);
    if (!index || inputs.cancelled()) return;
    return {...workspace, selection, index};
}

async function hlslSymbolEdits(workspace: NonNullable<Awaited<ReturnType<typeof hlslRefactorWorkspace>>>,
    occurrences: readonly {source: SourceSnapshot; start: number; end: number}[], newName: string, token: CancellationToken) {
    const grouped = new Map<string, TextDocumentEdit>();
    for (const {source, start, end} of occurrences) {
        if (token.isCancellationRequested) return;
        const uri = workspace.uri(source);
        if (!grouped.has(uri)) {
            if (!await canRenameShaderSource(workspace.root, source.file))
                throw refactorError('Rename would edit a read-only or external package: ' + path.basename(source.file));
            grouped.set(uri, TextDocumentEdit.create({uri, version: source.version}, []));
        }
        grouped.get(uri)!.edits.push(TextEdit.replace(sourceRange(workspace.document(source), {start, end}), newName));
    }
    if (!await workspace.unchanged()) throw refactorError('Shader sources changed during rename. Run rename again.');
    return {documentChanges: [...grouped.values()]};
}

connection.onReferences(async (request, token) => {
    const doc = documents.get(request.textDocument.uri);
    if (doc) {
        const offset = doc.offsetAt(request.position);
        const field = await fieldShaderBinding(doc, offset, token);
        if (field) return field.index.ambiguous ? [] : field.index.occurrences
            .filter(item => request.context.includeDeclaration || !item.declaration)
            .map(item => Location.create(field.uri(item.source), sourceRange(field.document(item.source), item)));
        const local = await localShaderBinding(doc, offset, token, true);
        if (local) {
            const {declaration, references} = local.binding;
            const spans = request.context.includeDeclaration ? [declaration, ...references] : references;
            return spans.map(span => Location.create(doc.uri, sourceRange(doc, span)));
        }
        const bound = await projectHlslSymbolBinding(doc, offset, token);
        if (bound) return bound.occurrences.filter(item => request.context.includeDeclaration || !item.declaration)
            .map(item => Location.create(bound.uri(item.source), sourceRange(bound.document(item.source), item)));
        const semantic = await functionShaderBinding(doc, offset, token, true);
        if (semantic) return semantic.index.ambiguous ? [] : semantic.index.occurrences
            .filter(item => request.context.includeDeclaration || item.kind !== 'declaration' || item.token.prototype)
            .map(item => Location.create(semantic.uri(item.source), sourceRange(semantic.document(item.source), item.token)));
    }
    const result = await shaderReferenceMatches(token, await shaderUse(request, token));
    if (!result || result.declarations.length !== 1) return [];
    return result.matches.flatMap(file => {
        const uri = pathToFileURL(file.file).href;
        const snapshot = TextDocument.create(uri, '', file.version ?? 0, file.text);
        return file.uses.filter(use => request.context.includeDeclaration || !use.declaration)
            .map(use => Location.create(uri, sourceRange(snapshot, use)));
    });
});

connection.onPrepareRename(async (request, token) => {
    const target = await shaderUse(request, token);
    if (target) {
        if (target.use.renameBlocked)
            throw refactorError('This Shader.Find argument cannot be safely edited in the available Unity compilation contexts.');
        const offset = target.doc.offsetAt(request.position);
        const part = target.use.parts?.find(part => part.start <= offset && offset <= part.end);
        return {range: sourceRange(target.doc, part ?? target.use), placeholder: target.use.kind === 'shader'
            ? target.use.name : target.source.slice(target.use.start, target.use.end)};
    }
    const doc = documents.get(request.textDocument.uri);
    if (!doc) return;
    const offset = doc.offsetAt(request.position);
    const field = await fieldShaderBinding(doc, offset, token);
    if (field) {
        if (field.index.ambiguous || !field.index.safe) return;
        for (const file of new Set(field.index.occurrences.map(item => item.source.file))) {
            if (token.isCancellationRequested || !await canRenameShaderSource(field.root, file)) return;
        }
        return {range: sourceRange(doc, field.selection), placeholder: field.selection.name};
    }
    const local = await localShaderBinding(doc, offset, token, true);
    if (local && await canRenameShaderSource(local.env.root, local.file) && doc.version === local.version)
        return {range: sourceRange(doc, local.binding.range), placeholder: local.binding.name};
    const bound = await projectHlslSymbolBinding(doc, offset, token);
    if (bound) {
        if (!bound.safe || bound.materialProperty) return;
        for (const file of new Set(bound.occurrences.map(item => item.source.file))) {
            if (token.isCancellationRequested || !await canRenameShaderSource(bound.root, file)) return;
        }
        return {range: sourceRange(doc, bound.selection), placeholder: bound.selection.name};
    }
    const semantic = await functionShaderBinding(doc, offset, token, true);
    if (semantic && !semantic.index.ambiguous && semantic.index.safe && await canRenameShaderSource(semantic.root, semantic.file))
        return {range: sourceRange(doc, semantic.selection.occurrence.token), placeholder: semantic.selection.name};
});

connection.onRenameRequest(async (request, token) => {
    const doc = documents.get(request.textDocument.uri);
    const shader = await shaderUse(request, token);
    if (doc && !shader) {
        if (isCsharp(doc)) return;
        const offset = doc.offsetAt(request.position);
        const field = await fieldShaderBinding(doc, offset, token, request.newName);
        if (field) {
            if (!isHlslIdentifierForRename(request.newName)) throw refactorError('Enter a valid HLSL identifier.');
            if (field.index.ambiguous || !field.index.safe)
                throw refactorError('Rename requires unambiguous field accesses in every including program.');
            if (field.index.conflict) throw refactorError('That HLSL name conflicts with another field or macro.');
            return hlslSymbolEdits(field, field.index.occurrences, request.newName, token);
        }
        const local = await localShaderBinding(doc, offset, token, true);
        if (!local) {
            if (!isHlslIdentifierForRename(request.newName)) throw refactorError('Enter a valid HLSL identifier.');
            const bound = await projectHlslSymbolBinding(doc, offset, token, request.newName);
            if (bound) {
                if (bound.materialProperty) throw refactorError('Rename would change a ShaderLab material property binding.');
                if (!bound.safe) throw refactorError('Rename requires the same symbol binding in every affected program.');
                if (bound.conflict) throw refactorError('That HLSL name is already used in an affected program.');
                return hlslSymbolEdits(bound, bound.occurrences, request.newName, token);
            }
            const semantic = await functionShaderBinding(doc, offset, token, true, request.newName);
            if (!semantic) return;
            if (semantic.index.ambiguous || !semantic.index.safe)
                throw refactorError('Rename requires a single function definition and unambiguous calls in every including program.');
            if (semantic.index.conflict) throw refactorError('That HLSL name is already present in an affected program.');
            return hlslSymbolEdits(semantic, semantic.index.occurrences.map(({source, token: span}) =>
                ({source, start: span.start, end: span.end})), request.newName, token);
        }
        if (!await canRenameShaderSource(local.env.root, local.file))
            throw refactorError('Rename requires a writable Unity project source file.');
        const spans = renameLocalBinding(local.segment, offset, request.newName, local.macros);
        if (!spans) throw refactorError('Rename would conflict with another HLSL name or macro.');
        if (token.isCancellationRequested || doc.version !== local.version) return;
        return {documentChanges: [TextDocumentEdit.create({uri: doc.uri, version: local.version},
            spans.map(span => TextEdit.replace(sourceRange(doc, span), request.newName)))]};
    }
    const result = await shaderReferenceMatches(token, shader);
    if (!result) return;
    const {target, env, index, matches, declarations} = result;
    if (declarations.length !== 1) throw refactorError('Rename requires one unambiguous Shader asset for this name.');
    if (target.use.kind === 'pass') {
        const shaderName = target.use.name.slice(0, target.use.name.lastIndexOf('/'));
        const owners = index.files.filter(file => file.uses.some(use =>
            use.declaration && use.kind === 'shader' && use.name === shaderName));
        if (owners.length !== 1) throw refactorError('The Pass belongs to an ambiguous Shader name.');
    }
    if (target.use.name.includes('\\')) throw refactorError('Rename requires an unescaped ShaderLab name.');
    if (index.csharpIncomplete)
        throw refactorError('The Unity C# compilation inputs changed or could not be read. Run rename again after Unity compiles.');
    if (matches.some(file => file.uses.some(use => use.renameBlocked)))
        throw refactorError('A Shader.Find argument cannot be safely edited in the available Unity compilation contexts.');

    const next = renamedIdentity(target.use, request.newName);
    if (!next) throw refactorError('Enter a valid Shader name or a single Pass name.');
    const conflict = !sameShaderIdentity(target.use, next) && index.files.some(file =>
        file.uses.some(use => use.declaration && sameShaderIdentity(use, next)));
    if (conflict) throw refactorError('A Shader or Pass with that name already exists.');
    if (target.use.kind === 'shader' && index.csharpShadow &&
        matches.some(file => file.uses.some(use => use.style !== 'shaderlab')))
        throw refactorError('The project declares a C# type named Shader. Cross-language rename requires unambiguous Shader.Find binding.');

    const edits: TextDocumentEdit[] = [];
    for (const file of matches) {
        if (token.isCancellationRequested) return;
        if (!await canRenameShaderSource(env.root, file.file))
            throw refactorError('Rename would edit a read-only or external package: ' + path.basename(file.file));
        const uri = pathToFileURL(file.file).href;
        const open = documents.get(uri);
        const text = open?.getText() ?? await readFile(file.file, 'utf8').catch(() => undefined);
        if ((open?.version ?? null) !== file.version || text !== file.text)
            throw refactorError('A source file changed during rename. Run rename again.');
        const snapshot = TextDocument.create(uri, '', file.version ?? 0, file.text);
        edits.push(TextDocumentEdit.create({uri, version: file.version}, file.uses.flatMap(use => {
            const name = use.kind === 'pass' && !use.declaration ? request.newName.toUpperCase() : request.newName;
            if (use.parts) return renameCsharpShaderParts(use.parts, name)
                .map(part => TextEdit.replace(sourceRange(snapshot, part), part.text));
            const replacement = use.style === 'expression' ? '"' + encodeCsharpShaderName(name, 'regular') + '"'
                : use.style === 'shaderlab' ? name : encodeCsharpShaderName(name, use.style);
            return [TextEdit.replace(sourceRange(snapshot, use), replacement)];
        })));
    }
    if (target.doc.version !== target.version) throw refactorError('The source changed during rename. Run rename again.');
    return {documentChanges: edits};
});

connection.onDefinition(async (request, token) => {
    const doc = documents.get(request.textDocument.uri);
    return doc && target(doc, doc.offsetAt(request.position), token);
});
function builtinDocumentation(reference: HlslBuiltinReference) {
    const example = reference.kind === 'intrinsic'
        ? reference.signatures.map(signature => signature.label).join('\n') : reference.syntax;
    return `**${reference.name}**\n\n${reference.summary}\n\n` +
        '```hlsl\n' + example + '\n```\n\n' + `[Microsoft Learn](${reference.url})`;
}

function macroDeclarations(candidates: readonly Segment[]) {
    return new Set(candidates.flatMap(segment => [...withoutComments(segment.text.replace(/\\\r?\n/g, ''))
        .matchAll(/^[ \t]*#[ \t]*define[ \t]+([A-Za-z_]\w*)/gm)].map(match => match[1])));
}

function unityReferenceAt(segment: Segment, offset: number) {
    const cursor = offset - segment.offset;
    const prefix = /[A-Za-z_0-9]*$/.exec(segment.text.slice(0, cursor))![0];
    const start = cursor - prefix.length;
    const rest = /^[A-Za-z_0-9]*/.exec(segment.text.slice(cursor))![0];
    const reference = lookupUnityShaderReference(prefix + rest);
    if (!reference) return;
    const tokens = hlslTokens(cleanHlsl(segment.text));
    const index = tokens.findIndex(token => token.index === start && token[0] === reference.name);
    if (index < 0 || ['.', '::', '->'].includes(tokens[index - 1]?.[0] ?? '') ||
        tokens[index + 1]?.[0] === '::' || (reference.kind === 'function' && tokens[index + 1]?.[0] !== '(')) return;
    return {reference, start: segment.offset + start, end: segment.offset + start + reference.name.length};
}

function shaderLibrary(file: string) {
    return /(?:^|\/)(?:Packages|PackageCache)\/com\.unity\.render-pipelines\.(universal|core|high-definition)(?:\/|@)/
        .exec(file.replace(/\\/g, '/'))?.[1];
}

function unityReferenceMatches(reference: UnityShaderReference, builtin: boolean, libraries: readonly (string | undefined)[]) {
    if (reference.availability === 'builtin') return builtin;
    if (reference.availability === 'urp') return libraries.includes('universal');
    if (reference.availability === 'srp') return libraries.some(Boolean);
    return true;
}

function availableShaderLibraries(segments: readonly Segment[], file: string) {
    const headers = segments.flatMap(segment => [...segment.text.matchAll(includes)].map(match => match[1]));
    const builtin = /^\s*CG(?:PROGRAM|INCLUDE)\b/.test(segments[0].text) ||
        headers.some(header => /^Unity(?:CG|ShaderVariables|ShaderUtilities|Instancing)\.cginc$/.test(header));
    return {builtin, libraries: [...headers.map(shaderLibrary), shaderLibrary(file)]};
}

function unityDocumentation(reference: UnityShaderReference) {
    const include = reference.include ? '\n\nShader library: `' + reference.include + '`' : '';
    return `**${reference.name}**\n\n${reference.summary}\n\n` +
        '```hlsl\n' + reference.syntax + '\n```' + include + '\n\n' + `[Unity Manual](${reference.url})`;
}

function escapedCommentMarkdown(text: string) {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/[\\`*_{}\[\]()#+.!|~-]/g, '\\$&');
}

connection.onHover(async (request, token) => {
    const doc = documents.get(request.textDocument.uri);
    if (!doc) return;
    const offset = doc.offsetAt(request.position);
    const source = doc.getText();
    const documentation = isShaderLab(doc) ? shaderLabDocumentation(source, offset) : undefined;
    const contents: (string | { language: string; value: string })[] = [];
    if (documentation) {
        contents.push(`**${documentation.name}**\n\n${documentation.summary}\n\n` +
            '```text\n' + documentation.syntax + '\n```\n\n' + `[Unity Manual](${documentation.url})`);
    }
    const lineText = doc.getText(Range.create(request.position.line, 0, request.position.line + 1, 0));
    if (isShaderLab(doc) && /^\s*(?:\[[^\]]+\]\s*)*[A-Za-z_]\w*\s*\(\s*"/.test(lineText)) {
        const property = shaderSourceSymbols(source, '.shader').find(item => item.kind === 'property' &&
            item.start <= offset && offset <= item.end);
        if (property) {
            const lineStart = doc.offsetAt(Position.create(request.position.line, 0));
            const comment = hlslDocumentationAt(source, lineStart + lineText.search(/\S/));
            if (comment?.summary) return {contents: [{language: 'shaderlab', value: lineText.trim()},
                escapedCommentMarkdown(comment.summary)], range: sourceRange(doc, property)};
        }
    }
    const header = /^\s*Shader\s+"[^"]+"/.exec(lineText);
    if (isShaderLab(doc) && header && request.position.character < header[0].length) {
        const env = await environment(doc);
        if (env.version) {
            const pipeline = await readPipelineContext(env.root, env.editorIncludes);
            contents.push({language: 'text', value: 'Unity ' + env.version + '\n' + pipeline});
        }
    }
    if (contents.length) return {contents, range: documentation && sourceRange(doc, documentation)};
    const macro = [...lineText.matchAll(/\bUNITY_VERSION\b/g)].some(match =>
        match.index <= request.position.character && request.position.character <= match.index + match[0].length);
    if (macro && (doc.languageId === 'hlsl' || isShaderLab(doc))) {
        const segment = visibleSegments(source, offset, isShaderLab(doc))[0];
        if (segment && !inCommentOrString(source.slice(segment.offset, offset))) {
            const env = await environment(doc);
            const value = env.version && unityVersionMacro(env.version);
            if (value) return {contents: [
                {language: 'hlsl', value: '#define UNITY_VERSION ' + value},
                'Unity ' + env.version
            ]};
        }
    }
    if (isShaderLab(doc) || doc.languageId === 'hlsl') {
        const model = [...lineText.matchAll(/\bSHADER_TARGET\b/g)].find(match =>
            match.index <= request.position.character && request.position.character <= match.index + match[0].length);
        if (model && !inCommentOrString(source.slice(0, offset))) {
            const evaluated = await preview(doc, offset, token);
            const view = evaluated?.analysis.active;
            if (view?.inactive.some(range => range.start <= offset && offset < range.end)) return;
            const value = view?.cursorMacros?.get('SHADER_TARGET');
            if (value && /^\d+$/.test(value) && !token.isCancellationRequested) {
                const start = doc.offsetAt(Position.create(request.position.line, 0)) + model.index;
                return {contents: [{language: 'hlsl', value: '#define SHADER_TARGET ' + value}],
                    range: sourceRange(doc, {start, end: start + model[0].length})};
            }
        }
    }
    if ((isShaderLab(doc) || doc.languageId === 'hlsl') && compilerPragmaCompletion(source, offset) &&
        visibleSegments(source, offset, isShaderLab(doc)).length) {
        const evaluated = await preview(doc, offset, token);
        if (evaluated?.analysis.active?.inactive.some(range => range.start <= offset && offset < range.end)) return;
        const env = evaluated?.env ?? await environment(doc, selectedPasses.get(doc.uri)?.file);
        const item = compilerPragmaHover(source, offset, env.version);
        if (item && !token.isCancellationRequested) {
            return {contents: {kind: MarkupKind.Markdown, value: `**${item.label}**\n\n${item.documentation}`},
                range: sourceRange(doc, item)};
        }
    }
    const targetLocation = await target(doc, offset, token);
    const result = Array.isArray(targetLocation) ? targetLocation[0] : targetLocation;
    const segments = isCsharp(doc) ? [] : visibleSegments(source, offset, isShaderLab(doc));
    const active = segments[0];
    const unity = active && unityReferenceAt(active, offset);
    if (result) {
        const filePath = fileURLToPath(result.uri);
        const file = await loadDocument(filePath);
        if (!file) return;
        const line = result.range.start.line;
        const text = file.getText(Range.create(line, 0, line + 1, 0)).trim();
        if (unity) {
            const library = shaderLibrary(filePath);
            const {editorIncludes} = await environment(doc);
            const relative = editorIncludes ? path.relative(editorIncludes, filePath) : undefined;
            const builtin = relative !== undefined && !path.isAbsolute(relative) &&
                relative !== '..' && !relative.startsWith('..' + path.sep);
            if (!token.isCancellationRequested && (library || builtin) && unityReferenceMatches(unity.reference, builtin, [library]))
                return {contents: [{language: 'hlsl', value: text}, unityDocumentation(unity.reference)], range: sourceRange(doc, unity)};
        }
        if (active && !isCsharp(doc) && !token.isCancellationRequested) {
            const originalText = file.getText();
            const definitionOffset = file.offsetAt(result.range.start);
            const name = /^[A-Za-z_]\w*/.exec(originalText.slice(definitionOffset))?.[0];
            const lineStart = doc.offsetAt(Position.create(request.position.line, 0));
            const reference = [...lineText.matchAll(/\b[A-Za-z_]\w*\b/g)].find(match => match[0] === name &&
                match.index <= request.position.character && request.position.character <= match.index + match[0].length);
            const start = reference && lineStart + reference.index;
            const range = start !== undefined && name ? sourceRange(doc, {start, end: start + name.length}) : undefined;
            const definitionLineStart = file.offsetAt(Position.create(line, 0));
            if (start !== undefined && name && /^#\s*define\s+([A-Za-z_]\w*)/.exec(text)?.[1] === name) {
                const directive = /^(?:[^\r\n]*\\(?:\r\n|\r|\n))*[^\r\n]*/.exec(originalText.slice(definitionLineStart))?.[0].trim() ?? text;
                const items: (string | {language: string; value: string})[] = [{language: 'hlsl', value: directive}];
                const comment = hlslDocumentationAt(originalText, definitionLineStart + originalText.slice(definitionLineStart).search(/\S/));
                if (comment?.summary) items.push(escapedCommentMarkdown(comment.summary));
                if (comment) for (const [parameter, description] of comment.parameters)
                    items.push(escapedCommentMarkdown(parameter) + ' — ' + escapedCommentMarkdown(description));
                const prefix = hlslLogicalLinePrefix(source, start);
                const presenceCheck = /^[ \t]*#[ \t]*(?:define|ifdef|ifndef|undef)\b/.test(prefix) ||
                    /\bdefined\s*\(?\s*$/.test(prefix);
                if (!presenceCheck && (file.uri !== doc.uri || definitionOffset !== start)) {
                    const projection = await preview(doc, offset, token, false, true);
                    const view = projection?.analysis.active;
                    if (projection?.analysis.complete && view?.cursorMacros && !view.uncertain.some(span =>
                        span.start <= offset && offset < span.end)) {
                        const end = start + name.length;
                        const expansion = macroExpansionPreview(name, withoutComments(source.slice(end, end + 4096)), view.cursorMacros);
                        if (expansion !== undefined)
                            items.push('**Expansion Preview**', {language: 'hlsl', value: expansion || '(empty)'});
                    }
                }
                items.push({language: 'text', value: path.basename(filePath)});
                if (!token.isCancellationRequested) return {contents: items, range};
                return;
            }
            const [segment] = visibleSegments(originalText, definitionOffset, isShaderLab(file));
            const declaration = name && segment && hlslQuickDeclaration(segment, originalText, name, definitionOffset);
            if (declaration) {
                const items: (string | {language: string; value: string})[] = [{language: 'hlsl', value: declaration.syntax}];
                const signature = declaration.signature;
                if (signature?.documentation) {
                    const {summary, returns, parameters} = signature.documentation;
                    const prose = [escapedCommentMarkdown(summary)];
                    for (const [index, value] of parameters.entries()) {
                        if (!value) continue;
                        const [start, end] = signature.parameters[index];
                        prose.push(escapedCommentMarkdown(signature.label.slice(start, end)) + ' — ' + escapedCommentMarkdown(value));
                    }
                    if (returns) prose.push('**Returns** ' + escapedCommentMarkdown(returns));
                    items.push(prose.filter(Boolean).join('\n\n'));
                } else if (!signature) {
                    const declarationStart = definitionLineStart + originalText.slice(definitionLineStart).search(/\S/);
                    const comment = hlslDocumentationAt(originalText, declarationStart);
                    if (comment?.summary) items.push(escapedCommentMarkdown(comment.summary));
                    if (name && start !== undefined) {
                        const usageFile = fileURLToPath(doc.uri);
                        const qualifier = hlslNamespaceCompletion(source, start + name.length, active)?.qualifier;
                        const spelling = qualifier ? (qualifier === '::' ? qualifier : qualifier + '::') + name : name;
                        const graphs = await currentHlslSymbolGraphs(doc, start, token);
                        const types = graphs.map(graph => graph.resolveTypeAt(usageFile, start, spelling)?.type);
                        const type = types[0];
                        if (type && !type.includes('\0') && types.every(item => item === type))
                            items.push({language: 'text', value: 'Underlying type ' + type});
                    }
                }
                const origin = declaration.namespace
                    ? 'Namespace ' + declaration.namespace + '\n' + path.basename(filePath) : path.basename(filePath);
                items.push({language: 'text', value: origin});
                if (!token.isCancellationRequested) return {contents: items, range};
                return;
            }
        }
        if (active && !isCsharp(doc) && text) {
            const lineStart = file.offsetAt(Position.create(line, 0));
            const raw = file.getText(Range.create(line, 0, line + 1, 0));
            const comment = hlslDocumentationAt(file.getText(), lineStart + raw.search(/\S/));
            if (comment?.summary) {
                const prose = [escapedCommentMarkdown(comment.summary)];
                for (const [name, value] of comment.parameters) prose.push(escapedCommentMarkdown(name) + ' — ' + escapedCommentMarkdown(value));
                return {contents: [{language: 'hlsl', value: text}, prose.join('\n\n')]};
            }
        }
        return {contents: {language: 'hlsl', value: text}};
    }
    if (Array.isArray(targetLocation) || token.isCancellationRequested || isCsharp(doc)) return;
    if (!active) return;
    const reference = hlslBuiltinAt(active.text, offset - active.offset);
    if (!reference && !unity) return;
    const evaluated = await preview(doc, offset, token);
    if (evaluated?.analysis.active?.inactive.some(range => offset >= range.start && offset < range.end)) return;
    if (unity) {
        const {builtin, libraries} = availableShaderLibraries(segments, fileURLToPath(doc.uri));
        const name = unity.reference.name;
        if (!unityReferenceMatches(unity.reference, builtin, libraries) ||
            macroDeclarations(segments).has(name) || evaluated?.analysis.active?.cursorMacros?.has(name) ||
            visibleSourceSymbols(segments, offset).some(symbol => symbol.name === name)) return;
        if (!token.isCancellationRequested) return {
            contents: {kind: MarkupKind.Markdown, value: unityDocumentation(unity.reference)}, range: sourceRange(doc, unity)
        };
    }
    if (!reference) return;
    if (reference.kind === 'intrinsic') {
        const candidates = await hlslCandidates(doc, segments, evaluated, token);
        if (macroDeclarations(candidates).has(reference.name) || evaluated?.analysis.active?.cursorMacros?.has(reference.name)) return;
        const userSignatures = hlslSignatures(candidates, reference.name);
        if (userSignatures.length) return {contents: {language: 'hlsl', value: userSignatures.map(item => item.label).join('\n')}};
    }
    if (!token.isCancellationRequested) return {
        contents: {kind: MarkupKind.Markdown, value: builtinDocumentation(reference)},
        range: sourceRange(doc, {start: active.offset + reference.start, end: active.offset + reference.end})
    };
});
connection.onDocumentSymbol(request => {
    const doc = documents.get(request.textDocument.uri);
    if (!doc) return [];
    if (isShaderLab(doc)) return shaderOutline(doc);
    return doc.languageId === 'hlsl' ? shaderOutline(doc, path.extname(fileURLToPath(doc.uri))) : [];
});
connection.onFoldingRanges(request => {
    const doc = documents.get(request.textDocument.uri);
    if (!doc || !isShaderLab(doc)) return [];
    return regions(doc.getText()).map(block => ({
        startLine: doc.positionAt(block.start).line, endLine: doc.positionAt(block.end).line
    })).filter(range => range.endLine > range.startLine);
});
connection.languages.semanticTokens.on((request, token) => {
    const builder = new SemanticTokensBuilder();
    const doc = documents.get(request.textDocument.uri);
    if (!doc || (!isShaderLab(doc) && doc.languageId !== 'hlsl')) return builder.build();
    const source = doc.getText();
    const programs = isShaderLab(doc) ? shaderProgramScopes(source).map(scope => scope.segments) : [[{text: source, offset: 0}]];
    for (const segments of programs) {
        if (token.isCancellationRequested) break;
        const active = segments[0];
        const end = active.offset + active.text.length;
        const macros = macroDeclarations(segments);
        const declared = new Set(macros);
        for (const symbol of visibleSourceSymbols(segments, end)) declared.add(symbol.name);
        const checkedIntrinsics = new Set<string>();
        const spans = hlslSemanticSpans(source.slice(active.offset, end), declared);
        for (const span of spans) {
            if (token.isCancellationRequested) break;
            if (span.kind === 'intrinsic' && !checkedIntrinsics.has(span.builtinName)) {
                checkedIntrinsics.add(span.builtinName);
                if (hlslSignatures(segments, span.builtinName).length) declared.add(span.builtinName);
            }
            if (span.kind !== 'semantic' && declared.has(span.builtinName)) continue;
            const offset = active.offset + span.start;
            if (span.kind === 'unityGlobal' && findLocalBinding(active, offset, macros)) continue;
            const position = doc.positionAt(offset);
            builder.push(position.line, position.character, span.end - span.start, semanticLegend.tokenTypes.indexOf(semanticKinds[span.kind]), 1);
        }
    }
    return builder.build();
});

connection.onCompletion(async (request, token) => {
    const doc = documents.get(request.textDocument.uri);
    if (!doc) return [];
    const offset = doc.offsetAt(request.position);
    const source = doc.getText();
    if (isCsharp(doc)) {
        const version = doc.version;
        const env = await environment(doc);
        if (!env.version) return [];
        const project = await csharpShaderProject({root: env.root, version: env.version, file: fileURLToPath(doc.uri),
            offset, drafts: currentDrafts()});
        if (token.isCancellationRequested || doc.version !== version) return [];
        const use = project ? project.completion && completeCsharpShaderPart(source, offset, project.completion)
            : csharpShaderNameCompletion(source, offset);
        if (!use) return [];
        const declarations = await projectShaders(env.root, env.editorIncludes);
        if (token.isCancellationRequested) return [];
        const before = use.before ?? '';
        const after = use.after ?? '';
        const names = new Set(declarations.filter(item => item.kind === 'shader' && item.name.startsWith(use.prefix) &&
            item.name.endsWith(after) && item.name.length >= use.prefix.length + after.length).map(item => item.name));
        const range = Range.create(doc.positionAt(use.start), doc.positionAt(use.end));
        return [...names].map(name => ({label: name, kind: CompletionItemKind.Reference,
            textEdit: {range, newText: encodeCsharpShaderName(name.slice(before.length, name.length - after.length), use.style)}}));
    }
    const reference = isShaderLab(doc) ? shaderReferenceCompletion(source, offset) : undefined;
    if (reference) {
        const env = await environment(doc);
        const declarations = await projectShaders(env.root, env.editorIncludes);
        if (token.isCancellationRequested) return [];
        const kind = reference.kind === 'fallback' ? 'shader' : 'pass';
        const prefix = reference.prefix.toLowerCase();
        const names = new Set(declarations.filter(item => item.kind === kind &&
            item.name.toLowerCase().startsWith(prefix)).map(item => item.name));
        const range = Range.create(doc.positionAt(reference.start), doc.positionAt(reference.end));
        return [...names].map(name => ({label: name, kind: CompletionItemKind.Reference, textEdit: {range, newText: name}}));
    }
    const renderState = isShaderLab(doc) ? renderStateCompletion(source, offset) : undefined;
    if (renderState) {
        const range = sourceRange(doc, renderState);
        return renderState.values.map(value => ({label: value, kind: CompletionItemKind.EnumMember,
            textEdit: TextEdit.replace(range, value)}));
    }
    const evaluated = await preview(doc, offset, token);
    const view = evaluated?.analysis.active;
    if (view?.inactive.some(range => offset >= range.start && offset < range.end)) return [];
    const embedded = view?.segments ?? visibleSegments(source, Math.min(offset, source.length - 1), isShaderLab(doc));
    const active = embedded[0];
    if (active && doc.uri.startsWith('file:')) {
        const lineStart = doc.offsetAt({ line: request.position.line, character: 0 });
        const leading = active.text.slice(Math.max(lineStart - active.offset, 0), offset - active.offset);
        const include = /^[ \t]*#[ \t]*include(?:_with_pragmas)?[ \t]*(?:"([^"\r\n]*)|<([^>\r\n]*))$/.exec(leading);
        if (include) {
            const prefix = include[1] ?? include[2];
            const start = offset - prefix.length + Math.max(prefix.lastIndexOf('/'), prefix.lastIndexOf('\\')) + 1;
            const suffix = include[1] === undefined ? /^[^>\\/\r\n]*/ : /^[^"\\/\r\n]*/;
            const remaining = suffix.exec(source.slice(offset))?.[0] ?? '';
            const end = offset + remaining.length;
            const env = evaluated?.env ?? await environment(doc, selectedPasses.get(doc.uri)?.file);
            const candidates = await completeInclude(prefix, fileURLToPath(doc.uri), env.root, env.editorIncludes, env.includePaths);
            return candidates.map(label => {
                const directory = label.endsWith('/');
                const existingSeparator = directory && /[\\/]/.test(source.charAt(end));
                return {
                    label, kind: directory ? CompletionItemKind.Folder : CompletionItemKind.File,
                    textEdit: { range: Range.create(doc.positionAt(start), doc.positionAt(end + Number(existingSeparator))),
                        newText: label },
                    ...(directory ? { command: { title: 'Complete include path', command: 'editor.action.triggerSuggest' } } : {})
                };
            });
        }
    }
    if (inCommentOrString(source.slice(0, offset))) return [];
    const compiler = active && compilerPragmaCompletion(source, offset);
    if (compiler) {
        const env = evaluated?.env ?? await environment(doc, selectedPasses.get(doc.uri)?.file);
        let keywords: readonly string[] = [];
        if (compiler.slot === 'keyword') {
            keywords = evaluated?.keywords ?? declaredShaderKeywords(embedded.map(segment => segment.text));
            if (!evaluated) {
                const pass = await currentPass(doc, offset);
                if (pass) {
                    const catalog = await variantCatalog(doc, pass, token);
                    keywords = [...new Set([...keywords, ...catalog.groups.flatMap(group => group.keywords)])];
                }
            }
        }
        const completion = compilerPragmaCompletion(source, offset, keywords, env.version);
        if (!completion || token.isCancellationRequested) return [];
        const range = sourceRange(doc, completion);
        return completion.items.map(item => ({label: item.label, detail: item.detail,
            documentation: {kind: MarkupKind.Markdown, value: item.documentation},
            kind: completion.slot === 'keyword' ? CompletionItemKind.Keyword : CompletionItemKind.EnumMember,
            textEdit: TextEdit.replace(range, item.label)}));
    }
    const member = active && hlslMemberAccess(active, offset);
    const expressionMember = active && hlslExpressionMemberAccess(active, offset);
    if (member || expressionMember) {
        const resourcePrefix = expressionMember && (hlslResourceMethodNames.some(name => name.startsWith(expressionMember.prefix)) ||
            'sample'.startsWith(expressionMember.prefix));
        const context = expressionMember && (!member || resourcePrefix || /\[|^\(/.test(
            active!.text.slice(expressionMember.receiverStart - active!.offset, expressionMember.receiverEnd - active!.offset)));
        const expression = context && expressionMember && await hlslExpressionMemberBinding(doc, embedded, evaluated, expressionMember, token);
        const binding = expression || (member && await hlslMemberBinding(doc, embedded, evaluated, member, token, true));
        const selector = (expressionMember ?? member)!;
        const range = sourceRange(doc, selector);
        if (binding && 'methods' in binding && binding.methods) {
            const sample = hlslResourceSampleMember(binding.type);
            return [...binding.methods, ...(sample ? [sample] : [])].filter(name => name.startsWith(selector.prefix)).map(name => ({
                label: name, kind: name === sample ? CompletionItemKind.Field : CompletionItemKind.Method,
                detail: binding.type, textEdit: TextEdit.replace(range, name)
            }));
        }
        if (binding?.uri === '') return hlslSwizzleCompletions(binding.type, selector.prefix).map(label => ({
            label, kind: CompletionItemKind.Field, detail: binding.type, textEdit: TextEdit.replace(range, label)
        }));
        return binding?.fields.filter(field => field.name.startsWith(selector.prefix)).map(field => ({
            label: field.name, kind: CompletionItemKind.Field, detail: field.type, textEdit: TextEdit.replace(range, field.name)
        })) ?? [];
    }
    const qualified = active && doc.uri.startsWith('file:') && hlslNamespaceCompletion(source, offset, active);
    if (qualified) {
        const file = fileURLToPath(doc.uri);
        const graphs = await currentHlslSymbolGraphs(doc, offset, token);
        if (token.isCancellationRequested) return [];
        const lists = graphs.map(graph => graph.visibleAt(file, offset, qualified.qualifier));
        const range = sourceRange(doc, qualified);
        return (lists[0] ?? []).filter(item => item.name.startsWith(qualified.prefix) && lists.every(list =>
            list.some(other => other.file === item.file && other.start === item.start))).map(item => ({label: item.name,
            kind: item.kind === 'type' ? CompletionItemKind.Struct : CompletionItemKind.Variable,
            detail: item.detail, textEdit: TextEdit.replace(range, item.name)}));
    }
    const variant = view && evaluated ? {
        macros: view.cursorMacros,
        keywords: evaluated.keywords,
        dependencies: evaluated.analysis.sources.filter(file => file !== view).flatMap(file => file.segments)
    } : undefined;
    if (isCompute(doc)) {
        if (isKernelCompletion(source, offset)) {
            return visibleSourceSymbols(embedded, offset, true).map(item => ({
                label: item.name, kind: CompletionItemKind.Function, detail: item.detail
            }));
        }
        const prefix = source.slice(doc.offsetAt({line: request.position.line, character: 0}), offset);
        if (/^[ \t]*#[ \t]*pragma[ \t]+\w*$/.test(prefix)) {
            return ['kernel', 'target', 'require', 'multi_compile', 'shader_feature', 'only_renderers', 'exclude_renderers']
                .map(label => ({label, kind: CompletionItemKind.Keyword}));
        }
    }
    const {items, useLanguageKeywords, entryCompletion} = programCompletion(source, embedded, offset, variant);
    if (entryCompletion) {
        const functions = new Map(items.map(item => [item.name, item]));
        const sources = await hlslCandidates(doc, embedded, evaluated, token);
        for (const segment of sources) {
            if (segment.uri === doc.uri) continue;
            for (const item of visibleSourceSymbols([segment], offset, true)) {
                if (!functions.has(item.name)) functions.set(item.name, item);
            }
        }
        if (token.isCancellationRequested) return [];
        return [...functions.values()].map(item => ({label: item.name,
            kind: CompletionItemKind.Function, detail: item.detail}));
    }
    const scoped = active && hlslNamespaceAt(hlslNamespaceScopes(active), offset).segment;
    const method = scoped && hlslMethodAt(scoped, offset);
    const locals = method ? visibleSourceSymbols([method.segment], offset).filter(symbol => symbol.value)
        : scoped && scoped !== active ? visibleSourceSymbols([scoped], offset)
            .filter(symbol => symbol.value && symbol.value.scopeStart !== scoped.offset) : [];
    const merged = new Map(items.map(item => [item.name, item]));
    const directive = /^\s*#\s*(\w+)/.exec(active ? hlslLogicalLinePrefix(source, offset) : '')?.[1];
    const macroCompletion = directive && ['if', 'ifdef', 'ifndef', 'elif', 'undef'].includes(directive);
    if (active && (!directive && useLanguageKeywords || macroCompletion)) {
        const file = fileURLToPath(doc.uri);
        const graphs = await currentHlslSymbolGraphs(doc, offset, token);
        if (token.isCancellationRequested) return [];
        const available = graphs.map(graph => graph.visibleAt(file, offset));
        if (graphs.length && graphs.every(graph => graph.complete)) {
            for (const [name, item] of merged) {
                if (item.kind === 'macro' && graphs.some(graph => graph.macroNames.has(name)) &&
                    !available.every(list => list.some(symbol => symbol.name === name && symbol.kind === 'macro')) &&
                    !view?.cursorMacros?.has(name)) merged.delete(name);
            }
        }
        for (const symbol of available[0] ?? []) {
            if (macroCompletion && symbol.kind !== 'macro') continue;
            if (!available.every(list => list.some(candidate => candidate.name === symbol.name && candidate.kind === symbol.kind &&
                candidate.file === symbol.file && candidate.start === symbol.start))) continue;
            const previous = merged.get(symbol.name);
            if (symbol.kind !== 'macro' && (previous?.kind === 'parameter' || previous?.kind === 'variable' && previous.value &&
                previous.value.segmentOffset !== previous.value.scopeStart)) continue;
            merged.set(symbol.name, symbol);
        }
    }
    for (const local of locals) if (merged.get(local.name)?.kind !== 'macro') merged.set(local.name, local);
    const implicit = useLanguageKeywords && method && hlslImplicitAccess(method, offset);
    const fields = implicit && await hlslMemberBinding(doc, embedded, evaluated,
        {receiver: 'this', receiverOffset: offset, ...implicit}, token);
    const fieldItems = fields && implicit ? fields.fields.filter(field => field.name.startsWith(implicit.prefix) &&
        !(implicit.shadowed && field.name === implicit.name) && !locals.some(local => local.name === field.name)).map(field => ({label: field.name,
            kind: CompletionItemKind.Field, detail: field.type,
            textEdit: TextEdit.replace(sourceRange(doc, implicit), field.name)})) : [];
    for (const {label} of fieldItems) merged.delete(label);
    const kinds = {
        variable: CompletionItemKind.Variable,
        parameter: CompletionItemKind.Variable,
        function: CompletionItemKind.Function,
        type: CompletionItemKind.Struct,
        macro: CompletionItemKind.Constant,
        keyword: CompletionItemKind.Keyword
    };
    const completions = [...fieldItems, ...[...merged.values()].map(({name, kind, detail}) => ({label: name, kind: kinds[kind], detail}))];
    if (!useLanguageKeywords) return completions;
    const words = isShaderLab(doc) ? shaderKeywords(source, offset)
        : ['float', 'float2', 'float3', 'float4', 'half', 'SV_POSITION', 'SV_Target'];
    const known = new Set(completions.map(item => item.label));
    const builtinOptions = active
        ? hlslBuiltinCompletions(source.slice(active.offset, active.offset + active.text.length), offset - active.offset) : [];
    const definedMacros = builtinOptions[0]?.kind === 'intrinsic' ? macroDeclarations(embedded) : undefined;
    const builtins = builtinOptions.filter(item => item.kind === 'semantic' ||
        (!known.has(item.label) && !definedMacros?.has(item.label)));
    if (builtins[0]?.kind === 'semantic') return builtins.map(item => ({
        label: item.label,
        kind: CompletionItemKind.EnumMember,
        detail: item.detail,
        documentation: item.summary,
        textEdit: TextEdit.replace(sourceRange(doc, {start: active.offset + item.start, end: active.offset + item.end}), item.insertText)
    }));
    for (const item of builtins) known.add(item.label);
    return [
        ...completions,
        ...builtins.map(item => ({
            label: item.label,
            kind: CompletionItemKind.Function,
            detail: item.detail,
            documentation: item.summary,
            insertTextFormat: item.snippet ? InsertTextFormat.Snippet : InsertTextFormat.PlainText,
            textEdit: TextEdit.replace(sourceRange(doc, {start: active.offset + item.start, end: active.offset + item.end}), item.insertText)
        })),
        ...(active ? hlslResourceTypeNames : []).filter(label => !known.has(label)).map(label => ({
            label, kind: CompletionItemKind.Class, detail: 'HLSL resource'
        })),
        ...words.filter(label => !known.has(label)).map(label => ({label, kind: CompletionItemKind.Keyword}))
    ];
});
async function hlslCandidates(doc: TextDocument, segments: Segment[],
    evaluated: Awaited<ReturnType<typeof preview>>, token: CancellationToken,
    {requireComplete = false, documentation = false} = {}): Promise<(HlslSignatureSegment & HlslMemberSource)[]> {
    const withSource = (scope: Segment[], uri: string, originalText: string, uncertain?: HlslMemberSource['uncertain']) =>
        scope.map(segment => ({...segment, uri, originalText: documentation ? originalText : undefined, uncertain}));
    const view = evaluated?.analysis.active;
    if (view && evaluated) {
        return evaluated.analysis.sources.flatMap(file => withSource(file.segments,
            file === view ? doc.uri : pathToFileURL(file.file).href, file.originalText, file.uncertain));
    }
    if (requireComplete && segments.some(segment => dynamicInclude.test(segment.text))) return [];
    if (doc.uri.startsWith('file:') && segments.some(segment => segment.text.match(includes))) {
        const env = await environment(doc);
        const visited = new Set([doc.uri]);
        let incomplete = false;
        const scan = async (file: TextDocument, scope: Segment[]): Promise<ReturnType<typeof withSource>> => {
            const discovered: ReturnType<typeof withSource> = [];
            for (const segment of scope) {
                if (requireComplete && dynamicInclude.test(segment.text)) incomplete = true;
                for (const inc of segment.text.matchAll(includes)) {
                    if (token.isCancellationRequested || visited.size >= 128) {
                        incomplete = true;
                        return discovered;
                    }
                    const resolved = await resolveInclude(inc[1], fileURLToPath(file.uri), env.root, env.editorIncludes, env.includePaths);
                    if (!resolved) {
                        incomplete = true;
                        continue;
                    }
                    const uri = pathToFileURL(resolved).href;
                    if (visited.has(uri)) continue;
                    visited.add(uri);
                    const dependency = await loadDocument(resolved);
                    if (!dependency) {
                        incomplete = true;
                        continue;
                    }
                    const source = dependency.getText();
                    const visible = visibleSegments(source, 0, false);
                    discovered.push(...withSource(visible, uri, source), ...await scan(dependency, visible));
                }
            }
            return discovered;
        };
        const dependencies = await scan(doc, segments);
        return requireComplete && incomplete ? [] : [...withSource(segments, doc.uri, doc.getText()), ...dependencies];
    }
    return withSource(segments, doc.uri, doc.getText());
}

async function hlslMemberTypeResolver(doc: TextDocument, offset: number, sources: HlslMemberSource[],
    token: CancellationToken, includeDeclaredTypes = false): Promise<HlslMemberTypeResolver | undefined> {
    if (!includeDeclaredTypes && !sources.some(source =>
        /\b(?:typedef|(?:RW|Append|Consume)?StructuredBuffer)\b/.test(source.text))) return;
    const graphs = await currentHlslSymbolGraphs(doc, offset, token);
    if (!graphs.length || token.isCancellationRequested) return;
    return (source, position, spelling) => {
        const file = fileURLToPath(source.uri);
        const results = graphs.map(graph => graph.resolveTypeAt(file, position, spelling));
        const resolved = results[0];
        if (!resolved || results.some(item => item?.type !== resolved.type)) return;
        const declaration = resolved.declaration;
        return {type: resolved.type, ...(declaration ? {declaration: {uri: pathToFileURL(declaration.file).href,
            name: declaration.name, start: declaration.start}} : {})};
    };
}

function hlslCallReturn(winner: FunctionOccurrence | undefined, sources: readonly HlslMemberSource[],
    resolveType?: HlslMemberTypeResolver) {
    if (winner?.kind !== 'declaration' || !winner.token.returnType) return;
    const type = winner.token.returnType;
    const position = winner.token.returnTypeRange?.start ?? winner.token.start;
    const uri = pathToFileURL(winner.source.file).href;
    const source = sources.find(segment => segment.uri === uri &&
        segment.offset <= position && position < segment.offset + segment.text.length);
    return source && resolveType?.(source, position, type) || {type};
}

async function hlslMemberBinding(doc: TextDocument, program: Segment[], evaluated: Awaited<ReturnType<typeof preview>>,
    access: HlslMemberAccess, token: CancellationToken, includeNumericReceiver = false) {
    if (!doc.uri.startsWith('file:')) return;
    const version = doc.version;
    const [candidates, callable] = await Promise.all([
        hlslCandidates(doc, program, evaluated, token, {requireComplete: true}),
        access.receiverCall ? functionShaderBinding(doc, access.receiverOffset, token, false, undefined, undefined, evaluated?.analysis) : undefined
    ]);
    if (token.isCancellationRequested || doc.version !== version || !candidates.length) return;
    const view = evaluated?.analysis.active;
    const macros = macroDeclarations(candidates);
    for (const name of view?.cursorMacros?.keys() ?? []) macros.add(name);
    if (callable?.index.issue || callable?.index.blockedByArgument) return;
    const winner = callable && !callable.index.ambiguous && callable.index.occurrences.some(item =>
        item.source.file === callable.file && item.token.start === access.receiverOffset) ? callable.index.definition : undefined;
    const resolveType = await hlslMemberTypeResolver(doc, access.receiverOffset, candidates, token, Boolean(winner));
    if (token.isCancellationRequested || doc.version !== version) return;
    const returned = hlslCallReturn(winner, candidates, resolveType);
    return bindHlslMember(program, doc.uri, candidates, access, macros, includeNumericReceiver, resolveType, () => returned);
}

async function expressionReaderForScope(doc: TextDocument, program: Segment[], evaluated: Awaited<ReturnType<typeof preview>>,
    position: number, token: CancellationToken) {
    if (!doc.uri.startsWith('file:')) return;
    const version = doc.version;
    const active = program[0];
    const [sources, calls] = await Promise.all([hlslCandidates(doc, program, evaluated, token, {requireComplete: true}),
        hlslCallsInScope(doc, active, token, evaluated?.analysis)]);
    const source = sources.find(segment => segment.uri === doc.uri && segment.offset === active.offset);
    if (!source || token.isCancellationRequested || doc.version !== version) return;
    const resolveType = await hlslMemberTypeResolver(doc, position, sources, token, Boolean(calls?.returns.size));
    if (token.isCancellationRequested || doc.version !== version) return;
    const macros = macroDeclarations(sources);
    for (const name of evaluated?.analysis.active?.cursorMacros?.keys() ?? []) macros.add(name);
    return hlslEditorExpressionReader(program, source, sources, macros, resolveType, hlslCallTypes(calls, sources, resolveType));
}

async function hlslExpressionMemberBinding(doc: TextDocument, program: Segment[], evaluated: Awaited<ReturnType<typeof preview>>,
    access: NonNullable<ReturnType<typeof hlslExpressionMemberAccess>>, token: CancellationToken) {
    const reader = await expressionReaderForScope(doc, program, evaluated, access.receiverStart, token);
    if (!reader) return;
    const result = reader.read(access.receiverStart, access.receiverEnd);
    if (result?.invalid) return {type: '', uri: '', fields: []};
    if (!result?.type) return;
    if (result.type.multisampleSelector) return {type: '', uri: '', fields: []};
    if (hlslResourceType(result.type.type)) return {type: result.type.type, methods: hlslResourceMethods(result.type.type)};
    if (hlslNumericShape(result.type.type)) return {type: result.type.type, uri: '', fields: []};
    return reader.structure(result.type);
}

async function resourceSignatureHelp(doc: TextDocument, segments: Segment[], evaluated: Awaited<ReturnType<typeof preview>>,
    offset: number, call: ReturnType<typeof activeHlslCallSite>, token: CancellationToken) {
    const scope = segments[0];
    const index = activeHlslIndexSite(scope, offset);
    const name = call && scope.offset + call.start;
    const methodAccess = call?.qualified && hlslResourceMethodNames.includes(call.name) && name !== undefined
        ? hlslExpressionMemberAccess(scope, name + call.name.length) : undefined;
    const indexAccess = index && (name === undefined || index.opening > name) ? index : undefined;
    if (!indexAccess && !methodAccess) return;
    const reader = await expressionReaderForScope(doc, segments, evaluated, (indexAccess ?? methodAccess)!.receiverStart, token);
    if (!reader) return;
    if (indexAccess) {
        const indexed = reader.read(indexAccess.receiverStart, indexAccess.receiverEnd);
        const resourceIndex = indexed?.type && !indexed.invalid && hlslResourceIndex(indexed.type.type, indexed.type.multisampleSelector);
        if (resourceIndex) {
            const operation = resourceIndex.writable ? 'Read or write' : 'Read';
            const position = resourceIndex.name === 'index' ? 'a scalar index' :
                resourceIndex.name === 'sampleIndex' ? 'a sample index' : 'texel coordinates';
            const documentation = `${operation} an element using ${position}.`;
            const returns = resourceIndex.name === 'sampleIndex' ? indexed.type!.type + '.sample' :
                resourceIndex.kind.endsWith('StructuredBuffer') ?
                (resourceIndex.writable ? '' : 'const ') + resourceIndex.element + '&' : resourceIndex.element;
            const signature = makeHlslSignature(returns, 'operator[]', [`${resourceIndex.type} ${resourceIndex.name}`]);
            return {signatures: [{label: signature.label, parameters: signature.parameters.map(label => ({label})), documentation}],
                activeSignature: 0, activeParameter: 0};
        }
    }
    if (!call || !methodAccess) return;
    const receiver = reader.read(methodAccess.receiverStart, methodAccess.receiverEnd);
    if (!receiver?.type || receiver.invalid) return;
    const typeArgument = call.template && reader.readTypeArgument(call.template.type, scope.offset + call.template.start);
    if (call.template && !typeArgument) return;
    const baseMethod = hlslResourceMethod(receiver.type, call.name, typeArgument);
    if (!baseMethod) return hlslResourceType(receiver.type.type) ? null : undefined;
    const complete = (baseMethod.overloads.length > 1 || !typeArgument && call.name === 'Store') &&
        scanHlslFunctionBindings(scope).calls.find(site => site.start === name);
    const arguments_ = complete ? complete.arguments :
        call.arguments.map(range => ({start: scope.offset + range.start, end: scope.offset + range.end}));
    const storeValue = !typeArgument && call.name === 'Store' && arguments_[1] ?
        reader.read(arguments_[1].start, arguments_[1].end)?.type : undefined;
    const method = storeValue ? hlslResourceMethod(receiver.type, call.name, typeArgument, storeValue) ?? baseMethod : baseMethod;
    const methodName = call.name + (call.template ? '<' + call.template.type + '>' : '');
    const signatures = method.overloads.map(parameters => {
        const signature = makeHlslSignature(method.returnLabel, methodName, parameters.map(hlslResourceParameterLabel));
        return {label: signature.label, parameters: signature.parameters.map((label, parameter) =>
            ({label, documentation: parameters[parameter].documentation}))};
    });
    const targetCount = complete ? arguments_.length : undefined;
    const argumentTypes = method.overloads.length > 1 ? arguments_.map(range => reader.read(range.start, range.end)?.type) : [];
    const ranked = method.overloads.map((parameters, index) => ({
        index, count: parameters.length,
        mismatches: argumentTypes.filter((type, argument) =>
            parameters[argument] && hlslResourceArgumentMismatch(parameters[argument], type)).length,
        exact: argumentTypes.filter((type, argument) => type && parameters[argument]?.type === type.type).length
    }));
    const exactArity = ranked.filter(item => item.count === targetCount);
    const eligible = ranked.filter(item => item.count > call.argument);
    const selected = (exactArity.length ? exactArity : eligible.length ? eligible : ranked).sort((left, right) =>
        left.mismatches - right.mismatches || right.exact - left.exact ||
        (eligible.length ? left.count - right.count : right.count - left.count))[0];
    return {signatures, activeSignature: selected.index,
        activeParameter: selected.count ? Math.min(call.argument, selected.count - 1) : undefined};
}

connection.onSignatureHelp(async (request, token) => {
    const doc = documents.get(request.textDocument.uri);
    if (!doc || isCsharp(doc)) return;
    const offset = doc.offsetAt(request.position);
    const source = doc.getText();
    if (inCommentOrString(source.slice(0, offset))) return;
    const evaluated = await preview(doc, offset, token);
    const view = evaluated?.analysis.active;
    if (view?.inactive.some(range => offset >= range.start && offset < range.end)) return;
    const segments = view?.segments ?? visibleSegments(source, Math.min(offset, source.length - 1), isShaderLab(doc));
    const scope = segments[0];
    if (!scope) return;
    const relativeOffset = offset - scope.offset;
    const call = activeHlslCallSite(scope.text, relativeOffset);
    const resource = await resourceSignatureHelp(doc, segments, evaluated, offset, call, token);
    if (resource !== undefined || token.isCancellationRequested) return resource;
    if (!call) return;
    const name = scope.offset + call.start;
    const qualified = call.qualified && hlslNamespaceCompletion(source, name + call.name.length, scope);
    const scoped = qualified || !call.qualified && hlslNamespaceAt(hlslNamespaceScopes(scope), name).path;
    const callable = (scoped || !call.qualified && !hlslIntrinsic(call.name)) &&
        await functionShaderBinding(doc, name, token, false, undefined, offset, evaluated?.analysis);
    if ((scoped && !callable) || (callable && callable.index.blockedByArgument)) return;
    const candidates = callable ? [] : await hlslCandidates(doc, segments, evaluated, token, {documentation: true});
    if (token.isCancellationRequested) return;
    const scopedSignatures = callable ? (callable.index.visible ?? []).flatMap(item => item.segment ?
        hlslSignatures([{...item.segment, originalText: item.source.text}], call.name, item.token.start).map(value => ({item, value})) : []) : undefined;
    const signatureItems = scopedSignatures ? [...new Map(scopedSignatures.map(item => [item.value.label, item])).values()] : undefined;
    const sourceSignatures = signatureItems?.map(item => item.value) ?? hlslSignatures(candidates, call.name);
    const intrinsic = !sourceSignatures.length && !call.qualified &&
        !view?.cursorMacros?.has(call.name) && !macroDeclarations(candidates).has(call.name) ? hlslIntrinsic(call.name) : undefined;
    const signatures = intrinsic?.signatures ?? sourceSignatures;
    if (!signatures.length) return;
    const fallback = Math.max(0, signatures.findIndex(signature => signature.parameters.length > call.argument));
    const uncertain = view?.uncertain.some(range => range.start <= offset && offset < range.end);
    const macros = !intrinsic && !uncertain && signatures.length > 1 ? macroDeclarations(candidates) : undefined;
    if (macros) for (const name of view?.cursorMacros?.keys() ?? []) macros.add(name);
    const preferred = callable && callable.index.active;
    const scopedIndex = preferred && signatureItems?.findIndex(({item}) =>
        item.source.file === preferred.source.file && item.token.start === preferred.token.start);
    const activeSignature = typeof scopedIndex === 'number' && scopedIndex >= 0 ? scopedIndex
        : !callable && !scoped && macros ? hlslActiveSignature(signatures, scope, offset, macros, call) : fallback;
    const count = signatures[activeSignature].parameters.length;
    return {
        signatures: signatures.map(signature => {
            const comments = signature.documentation;
            const prose = [comments?.summary, comments?.returns && 'Returns: ' + comments.returns].filter(Boolean).join('\n\n');
            return {label: signature.label,
                documentation: intrinsic ? {kind: MarkupKind.Markdown, value: intrinsic.summary + '\n\n' + `[Microsoft Learn](${intrinsic.url})`}
                    : prose ? {kind: MarkupKind.PlainText, value: prose} : undefined,
                parameters: signature.parameters.map((label, index) => {
                    const value = comments?.parameters[index];
                    return {label, documentation: value ? {kind: MarkupKind.PlainText, value} : undefined};
                })};
        }),
        activeSignature,
        activeParameter: count ? Math.min(call.argument, count - 1) : undefined
    };
});

async function spellingDiagnostics(doc: TextDocument, scopes: Segment[][], token: CancellationToken) {
    const issues: Diagnostic[] = [];
    const file = fileURLToPath(doc.uri);
    for (const segments of scopes) {
        const active = segments[0];
        if (token.isCancellationRequested) break;
        if (segments.some(segment => /^[ \t]*#[ \t]*(?:if|ifdef|ifndef)\b/m.test(segment.text))) continue;
        const {builtin, libraries} = availableShaderLibraries(segments, file);
        if (!builtin && !libraries.some(Boolean)) continue;
        const allowed: UnityShaderReference['availability'][] = ['unity'];
        if (builtin) allowed.push('builtin');
        if (libraries.includes('universal')) allowed.push('urp');
        if (libraries.some(Boolean)) allowed.push('srp');
        const tokens = hlslTokens(cleanHlsl(active.text));
        const suggestions: {name: string; offset: number; replacement: string}[] = [];
        for (const [index, item] of tokens.entries()) {
            const name = item[0];
            if (!/^[A-Z][A-Za-z0-9_]*$/.test(name) || ['.', '::', '->'].includes(tokens[index - 1]?.[0] ?? '') ||
                tokens[index + 1]?.[0] === '::') continue;
            const call = tokens[index + 1]?.[0] === '(';
            if (!call && !name.startsWith('UNITY_')) continue;
            const reference = suggestUnityShaderSpelling(name, allowed, call ? ['function', 'macro'] : ['macro']);
            if (reference) suggestions.push({name, offset: active.offset + item.index, replacement: reference.name});
        }
        if (!suggestions.length) continue;
        const candidates = await hlslCandidates(doc, segments, undefined, token, {requireComplete: true});
        if (!candidates.length || token.isCancellationRequested) continue;
        const declared = macroDeclarations(candidates);
        const checked = new Map<string, boolean>();
        for (const {name, offset, replacement} of suggestions) {
            if (!checked.has(name)) checked.set(name, declared.has(name) || hlslSignatures(candidates, name).length > 0);
            if (checked.get(name) || visibleSourceSymbols(segments, offset).some(symbol => symbol.name === name)) continue;
            issues.push({range: at(doc, offset, name.length).range, severity: DiagnosticSeverity.Hint,
                source: 'UnityShaderAda', code: unityShaderSpellingCode, message: `Did you mean ${replacement}?`,
                data: {name, replacement, version: doc.version}});
        }
    }
    return issues;
}

const unusedLocalCode = 'hlsl-unused-local';
const unusedAssignmentCode = 'hlsl-unused-assignment';

function diagnosticPreview(doc: TextDocument, scopes: Segment[], token: CancellationToken) {
    return doc.uri.startsWith('file:') && scopes[0]?.text.length ? preview(doc, scopes[0].offset, token, true) : undefined;
}

async function unusedLocalsInScope(doc: TextDocument, scopes: Segment[], token: CancellationToken,
    selection = diagnosticPreview(doc, scopes, token)) {
    const original = doc.getText();
    const active = scopes[0];
    if (!active) return;
    const segment = {offset: active.offset, text: original.slice(active.offset, active.offset + active.text.length)};
    const preliminary = hlslLocalDiagnostics(segment);
    const first = preliminary.locals[0] ?? preliminary.assignments[0];
    const context = first && !token.isCancellationRequested && await localMacroContext(doc, first.start, scopes, token, true);
    const invariant = context ? hlslLocalDiagnostics(segment, context.macros) : {locals: [], assignments: []};
    if (!doc.uri.startsWith('file:') || token.isCancellationRequested || !segment.text.length) return invariant;
    const selected = await selection;
    return (selected && hlslVariantDiagnostics(selected.analysis, path.normalize(fileURLToPath(doc.uri)), original,
        segment, invariant)) ?? invariant;
}

function hlslExpressionDiagnostics(program: Segment[], active: HlslMemberSource, sources: HlslMemberSource[],
    macros?: ReadonlySet<string>, resolveType?: HlslMemberTypeResolver, resolveCall?: HlslCallTypeResolver) {
    return [
        ...hlslOutputArgumentIssues(program, active, sources, macros).map(issue => ({...issue, code: 'hlsl-output-argument'})),
        ...hlslNumericIssues(program, active, sources, macros, resolveType, resolveCall),
    ];
}

async function hlslCallsInScope(doc: TextDocument, active: Segment, token: CancellationToken, projection?: VariantAnalysis) {
    const workspace = await hlslRefactorWorkspace(doc, active, active.offset, token, false, true);
    return workspace && hlslProgramCalls(workspace.file, active, {...workspace.inputs, projection});
}

function hlslCallTypes(calls: Awaited<ReturnType<typeof hlslCallsInScope>>, sources: HlslMemberSource[],
    resolveType?: HlslMemberTypeResolver): HlslCallTypeResolver | undefined {
    if (calls) return offset => calls.invalid.has(offset) ? null : hlslCallReturn(calls.returns.get(offset), sources, resolveType);
}

async function expressionDiagnosticsInScope(doc: TextDocument, scopes: Segment[], token: CancellationToken,
    selected: Awaited<ReturnType<typeof diagnosticPreview>>) {
    const active = scopes[0];
    if (!active || !doc.uri.startsWith('file:') || !/\w\s*\(|\.\s*[A-Za-z_]/.test(active.text) || token.isCancellationRequested) return [];
    if (selected?.analysis.complete) {
        const file = path.normalize(fileURLToPath(doc.uri));
        const views = selected.analysis.sources.filter(source => source.file === file);
        if (views.some(view => view.originalText !== doc.getText())) return [];
        const [sources, calls] = await Promise.all([hlslCandidates(doc, scopes, selected, token, {requireComplete: true}),
            hlslCallsInScope(doc, active, token, selected.analysis)]);
        const resolveType = await hlslMemberTypeResolver(doc, active.offset, sources, token, Boolean(calls?.returns.size));
        const resolveCall = hlslCallTypes(calls, sources, resolveType);
        const copies = views.flatMap(view => view.segments.filter(segment => segment.offset === active.offset &&
            segment.text.length === active.text.length).map(segment => {
            const program = [segment, ...view.segments.filter(other => other !== segment)];
            const candidate = sources.find(source => source.uri === doc.uri && source.offset === segment.offset &&
                source.text === segment.text && source.uncertain === view.uncertain);
            return {inactive: view.inactive, issues: candidate ?
                hlslExpressionDiagnostics(program, candidate, sources, selected.analysis.macroNames, resolveType, resolveCall) : []};
        }));
        return [...agreedVariantIssues(copies, issue => `${issue.code}/${issue.start}/${issue.end}/${issue.message}`), ...(calls?.issues ?? [])];
    }
    if (isShaderLab(doc) && !/^(?:CG|HLSL)PROGRAM\b/.test(active.text)) return [];
    const cg = /^CGPROGRAM\b/.test(active.text);
    if (cg && !(await environment(doc)).editorIncludes) return [];
    const compiler = cg ? [{text: '#include "HLSLSupport.cginc"\n#include "UnityShaderVariables.cginc"\n',
        offset: active.offset + active.text.length}] : [];
    const sources = await hlslCandidates(doc, [...compiler, ...scopes], undefined, token, {requireComplete: true});
    const candidate = sources.find(source => source.uri === doc.uri && source.offset === active.offset);
    if (!candidate || token.isCancellationRequested) return [];
    const calls = await hlslCallsInScope(doc, active, token);
    const resolveType = await hlslMemberTypeResolver(doc, active.offset, sources, token, Boolean(calls?.returns.size));
    const resolveCall = hlslCallTypes(calls, sources, resolveType);
    const issues = [...hlslExpressionDiagnostics(scopes, candidate, sources, undefined, resolveType, resolveCall), ...(calls?.issues ?? [])];
    const file = fileURLToPath(doc.uri);
    if (issues.length && /\.(?:cginc|hlsli?|hlslinc)$/i.test(file)) {
        // An including program can add overloads or macros. Diagnose an
        // unselected header only when it is standalone in the current project.
        const env = await environment(doc);
        if (env.version) {
            if (!isUnityProjectSource(env.root, file)) return [];
            const contexts = await projectPassesIncluding(file, env, readSource,
                (from, specifier) => resolveInclude(specifier, from, env.root, env.editorIncludes, env.includePaths),
                () => token.isCancellationRequested);
            if (contexts.length || token.isCancellationRequested) return [];
        }
    }
    return issues;
}

connection.onCodeAction(async (request, token) => {
    const doc = documents.get(request.textDocument.uri);
    if (!doc) return [];
    const only = request.context.only;
    const actions: CodeAction[] = [];
    const startOffset = doc.offsetAt(request.range.start);
    const endOffset = doc.offsetAt(request.range.end);
    const invoked = request.context.triggerKind !== CodeActionTriggerKind.Automatic;
    const wantsSignature = !only || only.some(kind =>
        kind === CodeActionKind.Refactor || kind === CodeActionKind.RefactorRewrite || kind === changeSignatureKind);
    if (invoked && wantsSignature) actions.push(...await signatureActions(doc, startOffset, endOffset, token));
    const wantsExtract = !only || only.some(kind =>
        kind === CodeActionKind.Refactor || kind === CodeActionKind.RefactorExtract || kind === extractLocalKind);
    if (invoked && wantsExtract && startOffset < endOffset && endOffset - startOffset <= 2048 &&
        doc.uri.startsWith('file:') && (isShaderLab(doc) || doc.languageId === 'hlsl')) {
        const version = doc.version;
        const source = doc.getText();
        const scopes = visibleSegments(source, startOffset, isShaderLab(doc));
        const active = scopes[0];
        if (active && endOffset <= active.offset + active.text.length) {
            const program = {offset: active.offset, text: source.slice(active.offset, active.offset + active.text.length)};
            const segment = hlslMethodAt(program, startOffset)?.segment ?? program;
            const context = await localMacroContext(doc, startOffset, scopes, token, true);
            if (context && (!context.env.version || await canRenameShaderSource(context.env.root, context.file)) &&
                doc.version === version && !token.isCancellationRequested) {
                const macros = new Set([...context.macros].filter(name => !context.numericAliases.has(name)));
                const plans = extractHlslLocal(segment, {start: startOffset, end: endOffset}, context.sources, macros,
                    /\b__LINE__\b/.test(withoutComments(source)), context.numericAliases);
                for (const plan of plans) {
                    const edits = [TextEdit.insert(doc.positionAt(plan.insertion.start), plan.insertion.text),
                        ...plan.replacements.map(span => TextEdit.replace(sourceRange(doc, span), span.text))];
                    const edit = TextDocumentEdit.create({uri: doc.uri, version}, edits);
                    const count = plan.replacements.length;
                    actions.push({title: count === 1 ? `Extract to local '${plan.name}'` :
                        `Extract ${count} matching expressions to '${plan.name}'`,
                    kind: extractLocalKind, edit: {documentChanges: [edit]}});
                }
            }
        }
    }
    const wantsInline = !only || only.some(kind => kind === CodeActionKind.Refactor || kind === CodeActionKind.RefactorInline);
    if (invoked && wantsInline && (startOffset === endOffset || /^[A-Za-z_]\w*$/.test(doc.getText(request.range)))) {
        const version = doc.version;
        const offset = doc.offsetAt(request.range.start);
        const local = await localShaderBinding(doc, offset, token, true, true);
        if (local?.binding.kind === 'variable' && doc.offsetAt(request.range.end) <= local.binding.range.end &&
            (!local.env.version || await canRenameShaderSource(local.env.root, local.file))) {
            const plan = inlineHlslLocal(local.segment, local.binding, local.sources, local.macros,
                /\b__LINE__\b/.test(withoutComments(doc.getText())));
            if (plan && doc.version === version && !token.isCancellationRequested) {
                const edits = [TextEdit.replace(sourceRange(doc, plan.removal), plan.removal.newText),
                    ...plan.replacements.map(span => TextEdit.replace(sourceRange(doc, span), plan.text))];
                const edit = TextDocumentEdit.create({uri: doc.uri, version}, edits);
                actions.push({title: `Inline local '${local.binding.name}'`, kind: CodeActionKind.RefactorInline,
                    edit: {documentChanges: [edit]}});
            }
        }
    }
    if (only && !only.includes(CodeActionKind.QuickFix)) return actions;
    if (invoked) actions.push(...await keywordActions(doc, startOffset, endOffset, token));
    const unused = new Map<number, ReturnType<typeof unusedLocalsInScope>>();
    for (const diagnostic of request.context.diagnostics) {
        if (token.isCancellationRequested) return [];
        if (diagnostic.source !== 'UnityShaderAda') continue;
        if (diagnostic.code === unusedLocalCode || diagnostic.code === unusedAssignmentCode) {
            const version: unknown = diagnostic.data?.version;
            const revision: unknown = diagnostic.data?.contextRevision;
            if (version !== doc.version || revision !== diagnosticContextRevision) continue;
            const start = doc.offsetAt(diagnostic.range.start);
            const end = doc.offsetAt(diagnostic.range.end);
            const scopes = visibleSegments(doc.getText(), start, isShaderLab(doc));
            if (!scopes.length) continue;
            const key = scopes[0].offset;
            if (!unused.has(key)) unused.set(key, unusedLocalsInScope(doc, scopes, token));
            const analysis = await unused.get(key);
            const matches = diagnostic.code === unusedLocalCode ? analysis?.locals : analysis?.assignments;
            const issue = matches?.find(issue => issue.start === start && issue.end === end);
            if (!issue?.removal || doc.version !== version || revision !== diagnosticContextRevision || token.isCancellationRequested) continue;
            const edit = TextDocumentEdit.create({uri: doc.uri, version: doc.version},
                [TextEdit.del(sourceRange(doc, issue.removal))]);
            const title = 'kind' in issue ? issue.kind === 'initializer' ? `Remove unused initializer of '${issue.name}'` :
                `Remove unused assignment to '${issue.name}'` : `Remove unused local '${issue.name}'`;
            actions.push({title, kind: CodeActionKind.QuickFix, diagnostics: [diagnostic],
                edit: {documentChanges: [edit]}, isPreferred: true});
            continue;
        }
        if (diagnostic.code !== unityShaderSpellingCode) continue;
        const {name, replacement, version} = diagnostic.data ?? {};
        const reference = typeof replacement === 'string' ? lookupUnityShaderReference(replacement) : undefined;
        if (!reference || version !== doc.version || typeof name !== 'string' || doc.getText(diagnostic.range) !== name ||
            suggestUnityShaderSpelling(name, [reference.availability], [reference.kind])?.name !== replacement) continue;
        const edit = TextDocumentEdit.create({uri: doc.uri, version: doc.version}, [TextEdit.replace(diagnostic.range, replacement)]);
        actions.push({title: 'Replace with ' + replacement, kind: CodeActionKind.QuickFix, diagnostics: [diagnostic],
            edit: {documentChanges: [edit]}, isPreferred: true});
    }
    return actions;
});

connection.languages.diagnostics.on(async (request, token) => {
    const doc = documents.get(request.textDocument.uri);
    const items = [];
    const contextRevision = diagnosticContextRevision;
    if (doc && !isCsharp(doc)) {
        const env = await environment(doc, selectedPasses.get(doc.uri)?.file);
        const version = doc.version;
        const original = doc.getText();
        const source = withoutComments(original);
        const file = path.normalize(fileURLToPath(doc.uri));
        const shaderlab = isShaderLab(doc);
        const compute = isCompute(doc);
        const resolve = (document: TextDocument, spec: string) =>
            resolveInclude(spec, fileURLToPath(document.uri), env.root, env.editorIncludes, env.includePaths);
        const entries: EntryState[] = [];
        async function collectStaticEntries(locations: readonly EntryLocation[], scopes: Segment[]) {
            const check = canCheckStaticEntries(scopes);
            for (const entry of locations) {
                if (token.isCancellationRequested) break;
                const found = check && await findFunction(doc!, scopes, entry.name, resolve, token);
                const state = !found || found.incomplete ? 'unknown' : found.location ? 'resolved' : 'missing';
                entries.push({...entry, state});
            }
        }
        const programScopes = shaderlab ? shaderProgramScopes(original) : [];
        const diagnosticScopes = shaderlab ? programScopes : [{block: undefined, segments: [{text: original, offset: 0}]}];
        const syntax = new Map<number, VariantSyntaxCopy[] | null>();
        type ArityIssue = ReturnType<typeof hlslArgumentIssues>[number];
        const arity = new Map<number, Map<string, ArityIssue>>();
        const arityKey = (issue: ArityIssue) => `${issue.start}/${issue.end}/${issue.message}`;
        items.push(...await spellingDiagnostics(doc, diagnosticScopes.map(scope => scope.segments), token));
        for (const {block, segments: scopes} of diagnosticScopes) {
            if (token.isCancellationRequested || doc.version !== version) break;
            const selection = diagnosticPreview(doc, scopes, token);
            const analysis = await unusedLocalsInScope(doc, scopes, token, selection);
            const preview = await selection;
            const expressions = await expressionDiagnosticsInScope(doc, scopes, token, preview);
            // Shared blocks inherit each consuming program's context. A static
            // or incomplete consumer keeps the corresponding shared check static.
            if (!block?.shared) {
                for (const scope of scopes) {
                    const previous = syntax.get(scope.offset);
                    if (previous !== null) {
                        const copies = variantSyntaxCopies(preview?.analysis, file, original, scope);
                        if (!copies) syntax.set(scope.offset, null);
                        else if (previous) previous.push(...copies);
                        else syntax.set(scope.offset, copies);
                    }
                    const contexts = variantArgumentContexts(preview?.analysis, file, original, scope);
                    if (contexts) {
                        const known = arity.get(scope.offset) ?? new Map<string, ArityIssue>();
                        for (const issue of agreedVariantIssues(contexts, arityKey)) known.set(arityKey(issue), issue);
                        arity.set(scope.offset, known);
                    }
                }
            }
            if (doc.version !== version || token.isCancellationRequested) break;
            if (!block?.shared) {
                const projected = variantEntryStates(preview?.analysis, file, original,
                    compute ? 'compute' : 'shader', selectedComputeKernels.get(doc.uri));
                if (projected) {
                    entries.push(...projected);
                } else if (shaderlab) {
                    await collectStaticEntries(shaderProgramEntries(scopes), scopes);
                } else if (compute) {
                    const kernels = computeKernels(source).filter(({name, offset}) => source.startsWith(name, offset));
                    await collectStaticEntries(kernels.map(({name, offset}) => ({name, start: offset, end: offset + name.length})), scopes);
                }
            }
            for (const issue of analysis?.locals ?? []) {
                items.push({range: sourceRange(doc, issue), severity: DiagnosticSeverity.Hint, tags: [DiagnosticTag.Unnecessary],
                    source: 'UnityShaderAda', code: unusedLocalCode,
                    message: issue.assigned ? `Local '${issue.name}' is assigned but never read.` : `Local '${issue.name}' is never read.`,
                    data: {version, contextRevision}});
            }
            for (const issue of analysis?.assignments ?? []) {
                items.push({range: sourceRange(doc, issue), severity: DiagnosticSeverity.Hint, tags: [DiagnosticTag.Unnecessary],
                    source: 'UnityShaderAda', code: unusedAssignmentCode, message: `Value assigned to '${issue.name}' is never read.`,
                    data: {version, contextRevision}});
            }
            for (const issue of expressions) {
                const error = issue.code === 'hlsl-no-matching-overload' || issue.code === 'hlsl-ambiguous-overload' ||
                    issue.code === 'hlsl-resource-arguments';
                items.push({range: sourceRange(doc, issue), severity: error ? DiagnosticSeverity.Error : DiagnosticSeverity.Warning,
                    source: 'UnityShaderAda',
                    code: issue.code, message: issue.message});
            }
        }
        const syntaxScopes = diagnosticScopes.map(scope => scope.segments[0]);
        if (/^(?:2022\.3|6000\.7|7000\.0)\./.test(env.version ?? '')) {
            for (const scope of syntaxScopes) {
                if (!scope.text.includes('...')) continue;
                const copies = syntax.get(scope.offset);
                const issues = copies ? agreedVariantIssues(await Promise.all(copies.map(async ({segment, inactive}) => ({
                    inactive, issues: await unityVariadicMacroIssues(segment.text, segment.offset)
                }))), issue => String(issue.start)) : await unityVariadicMacroIssues(scope.text, scope.offset);
                for (const issue of issues) items.push({range: sourceRange(doc, issue), severity: DiagnosticSeverity.Error,
                    source: 'UnityShaderAda', code: 'hlsl-variadic-macro',
                    message: 'Unity requires a fixed parameter list for HLSL macros.'});
            }
        }
        const projectedDelimiters = syntaxScopes.flatMap(scope => {
            const issues = variantDelimiterIssues(syntax.get(scope.offset) ?? undefined);
            return issues ? [{scope, issues}] : [];
        });
        const contains = (scope: Segment, offset: number) =>
            scope.offset <= offset && offset < scope.offset + scope.text.length;
        const delimiters = shaderDelimiterIssues(original, shaderlab).filter(issue =>
            !projectedDelimiters.some(({scope}) => contains(scope, issue.start)));
        delimiters.push(...projectedDelimiters.flatMap(({issues}) => issues));
        for (const issue of delimiters) {
            items.push({range: sourceRange(doc, issue), severity: DiagnosticSeverity.Warning,
                source: 'UnityShaderAda', code: 'shader-delimiter', message: issue.message});
        }
        const unresolved = new Map<number, {start: number; end: number; name: string}>();
        for (const scope of syntaxScopes) {
            const graphs = await currentHlslSymbolGraphs(doc, scope.offset + 1, token);
            for (const issue of graphs[0]?.unresolved ?? []) {
                if (issue.file !== file || !contains(scope, issue.start) || !graphs.every(graph =>
                    graph.unresolved.some(other => other.file === file && other.start === issue.start))) continue;
                unresolved.set(issue.start, issue);
            }
        }
        for (const issue of unresolved.values()) items.push({range: sourceRange(doc, issue), severity: DiagnosticSeverity.Warning,
            source: 'UnityShaderAda', code: 'hlsl-unresolved-symbol', message: `Unresolved HLSL symbol '${issue.name}'.`});
        const entryWarning = compute ? 'Compute kernel function not found: ' : 'Entry function not found in this program: ';
        for (const entry of agreedMissingEntries(entries)) {
            items.push({range: sourceRange(doc, entry), severity: DiagnosticSeverity.Warning,
                source: 'UnityShaderAda', message: entryWarning + entry.name});
        }
        for (const {block, segments} of diagnosticScopes) {
            if (token.isCancellationRequested) break;
            const projected = arity.get(segments[0].offset);
            const issues = projected ? projected.values()
                : compute || block?.name === 'HLSLPROGRAM' ? hlslArgumentIssues(segments) : [];
            for (const issue of issues) {
                items.push({range: sourceRange(doc, issue), severity: DiagnosticSeverity.Warning,
                    source: 'UnityShaderAda', code: 'hlsl-intrinsic-arity', message: issue.message});
            }
        }
        if (env.version && isShaderLab(doc)) {
            for (const issue of await compatibilityIssues(doc.getText(), env.root, env.version)) {
                items.push({
                    range: at(doc, issue.offset, issue.length).range,
                    severity: issue.severity === 'error' ? DiagnosticSeverity.Error : DiagnosticSeverity.Warning,
                    source: 'UnityShaderAda', message: issue.message
                });
            }
        }
        for (const inc of source.matchAll(includes)) {
            const spec = inc[1];
            const offset = inc.index! + inc[0].lastIndexOf(spec);
            const scope = syntaxScopes.find(segment => contains(segment, offset));
            if (scope && inactiveInAllSyntaxCopies(syntax.get(scope.offset) ?? undefined,
                {start: offset, end: offset + spec.length})) continue;
            if (!await resolveInclude(spec, file, env.root, env.editorIncludes, env.includePaths)) {
                items.push({range: at(doc, offset, spec.length).range, severity: DiagnosticSeverity.Warning,
                    source: 'UnityShaderAda', message: 'Include could not be resolved in the configured search paths: ' + spec});
            }
        }
        if (version !== doc.version) {
            throw new ResponseError(LSPErrorCodes.ServerCancelled, 'Shader source changed during diagnostics.', {retriggerRequest: true});
        }
    }
    if (contextRevision !== diagnosticContextRevision)
        throw new ResponseError(LSPErrorCodes.ServerCancelled, 'Shader context changed during diagnostics.', {retriggerRequest: true});
    return {kind: DocumentDiagnosticReportKind.Full, items};
});
documents.onDidOpen(async ({document}) => {
    if (!document.uri.startsWith('file:') || isCsharp(document)) return;
    try {
        const env = await environment(document);
        await warnAboutHdrp(env.root, env.version, env.editorIncludes);
    } catch (error) {
        connection.console.warn('Could not check the Unity project for HDRP: ' + String(error));
    }
});
documents.onDidClose(({document}) => {
    passOptions.delete(document.uri);
    selectedComputeKernels.delete(document.uri);
    selectedPasses.delete(document.uri);
});
documents.listen(connection);
connection.listen();
