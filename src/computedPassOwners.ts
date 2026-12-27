import {applyKernelMacros, findPassContexts, includeOwnerPrograms, type ShaderPassContext} from './passContexts';
import {unknownMacro} from './preprocessor';
import {analyzedShaderTargetPragmas, shaderTargetMacro, staticShaderTargetPragmas} from './shaderTarget';
import {unityVersionMacro} from './unityVersionMacro';
import {analyzeVariant} from './variantAnalysis';
import type {VariantEnvironment} from './variantEnvironment';
import {applyVariantSkips, readVariantPragmas, selectedVariantMacros, variantGroupState,
    type VariantGroup, type VariantSelections} from './variantGroups';
import {readPassVariantGroups, type VariantPragmaIncludeOptions} from './variantPragmaIncludes';
import {liveCommentMacros} from './liveCommentMacros';

const maxVariantProjections = 64;

interface ComputedPassOptions extends VariantPragmaIncludeOptions {
    version?: string;
    selections?: (pass: ShaderPassContext) => VariantSelections;
    environment?: (pass: ShaderPassContext) => VariantEnvironment;
}

function* candidateSelections(groups: readonly VariantGroup[], configured: VariantSelections): Generator<VariantSelections> {
    yield configured;
    yield {};
    const choices = groups.flatMap(group => {
        const baseline = variantGroupState(group, undefined).active ?? '';
        const keys = [...(group.allowsNone ? [''] : []), ...group.keywords].filter(key => key !== baseline);
        return keys.length ? [{id: group.id, keys}] : [];
    });
    const variant: Record<string, string> = {};
    function* changes(count: number, start: number): Generator<VariantSelections> {
        if (!count) {
            yield {...variant};
            return;
        }
        for (let index = start; index <= choices.length - count; index++) {
            const {id, keys} = choices[index];
            for (const key of keys) {
                variant[id] = key;
                yield* changes(count - 1, index + 1);
            }
            delete variant[id];
        }
    }
    // Prefer one keyword change, then combinations that differ in more groups.
    for (let count = 1; count <= choices.length; count++) yield* changes(count, 0);
}

export async function findComputedPassContexts(target: string, shaders: readonly string[],
    read: (file: string) => Promise<string | undefined>, resolve: (from: string, specifier: string) => Promise<string | undefined>,
    cancelled: () => boolean = () => false, options: ComputedPassOptions = {}) {
    return findPassContexts(target, shaders, read, resolve, cancelled, includeOwnerPrograms, async (pass, load, resolveOnce) => {
        const source = await load(pass.file);
        if (source === undefined || cancelled()) return false;
        const segments = pass.segments.map(segment => ({offset: segment.offset,
            text: source.slice(segment.offset, segment.offset + segment.text.length)}));
        const liveMacros = liveCommentMacros(segments);
        for (const name of pass.kernelMacros?.keys() ?? []) liveMacros.delete(name);
        const legacy2019 = options.version?.startsWith('2019.');
        const catalog = legacy2019 ? undefined : await readPassVariantGroups({...pass, segments}, load, resolveOnce, cancelled,
            {...options, initialMacros: liveMacros.size ? liveMacros : options.initialMacros});
        if (catalog?.incomplete || cancelled()) return false;
        const programs = catalog?.pragmaSources ?? segments.map(segment => segment.text);
        const {groups, skippedKeywords, implicitKeywords} = readVariantPragmas(programs);
        const variants = applyVariantSkips(catalog?.groups ?? groups, skippedKeywords);
        if (variants.some(group => group.stripped)) return false;
        const targetEnvironment = options.environment?.(pass) ?? {};
        const compute = pass.kernelName !== undefined;
        const environment: VariantEnvironment = compute ? {...targetEnvironment, stage: 'compute'} : targetEnvironment;
        const version = options.version && unityVersionMacro(options.version);
        const targetPragmas = catalog?.targetPragmas ?? staticShaderTargetPragmas(programs);
        const seen = new Set<string>();
        let attempts = 0;
        for (const choice of candidateSelections(variants, options.selections?.(pass) ?? {})) {
            if (cancelled() || attempts++ >= maxVariantProjections) return false;
            const macros = selectedVariantMacros(variants, choice, environment, options.version);
            for (const [name, value] of liveMacros) macros.set(name, value);
            const identity = JSON.stringify([...macros].sort());
            if (seen.has(identity)) continue;
            seen.add(identity);
            for (const keyword of implicitKeywords) if (!macros.has(keyword)) macros.set(keyword, unknownMacro);
            const targetModel = catalog?.conditionalCompilerIncludes ? undefined : shaderTargetMacro(targetPragmas, macros, compute);
            if (targetModel !== undefined) macros.set('SHADER_TARGET', targetModel);
            applyKernelMacros(macros, pass);
            if (version) macros.set('UNITY_VERSION', version);
            const project = () => analyzeVariant(pass, target, 0, macros, load, resolveOnce, cancelled,
                environment, [], options.legacyOrdinaryInclude);
            const analysis = await project();
            if (analysis.active) return true;
            if (!compute && targetModel === undefined && analysis.complete && !cancelled()) {
                const model = shaderTargetMacro(analyzedShaderTargetPragmas(analysis), macros);
                if (model === undefined) continue;
                macros.set('SHADER_TARGET', model);
                if ((await project()).active) return true;
            }
        }
        return false;
    });
}
