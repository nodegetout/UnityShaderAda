import * as path from 'node:path';
import type {RenderDocDebugTrace} from './renderDocDebug';

export interface RenderDocLocalSourceIo {
    realpath(file: string): Promise<string | undefined>;
    /** Return undefined for a file that cannot be read safely, including dirty documents. */
    getText(file: string): Promise<string | undefined>;
}

const shaderExtension = /\.(?:shader|hlsl|hlsli|hlslinc|cginc|compute|raytrace)$/i;
const controls = /[\u0000-\u001f\u007f-\u009f]/g;
const alternateNewlines = /[\u000b\u000c\u001c-\u001e\u0085\u2028\u2029]/;
const device = /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[1-9¹²³])(?:\.|$)/i;
const maxRoots = 16;
const maxFiles = 16;
const maxSuffixes = 4;
const maxSourceChars = 256 * 1024;
const maxCapturedLineChars = 350;

function safeParts(file: string): string[] | undefined {
    if (!file || file.length > 2048 || /^\\(?!\\)/.test(file)) return;
    const portable = file.replace(/\\/g, '/');
    if (portable.startsWith('//')) return;
    const parts = portable.replace(/^(?:[A-Za-z]:\/|\/)/, '').split('/');
    if (parts.some(part => !part || /^[.]{1,2}$/.test(part) || /[ .]$/.test(part) ||
        /[:<>"|?*\u0000-\u001f\u007f-\u009f]/.test(part) || device.test(part))) return;
    return parts;
}

function localAbsolute(file: string): boolean {
    return path.isAbsolute(file) && Boolean(safeParts(file));
}

function inside(directory: string, file: string): boolean {
    const relative = path.relative(directory, file);
    return !!relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

function shaderSuffixes(file: string): string[][] {
    const parts = safeParts(file);
    if (!parts || !shaderExtension.test(parts[parts.length - 1])) return [];
    const suffixes: string[][] = [];
    for (let index = 0; index < parts.length - 1; index++) {
        const part = parts[index];
        if (part === 'Assets' || part === 'Packages') suffixes.push(parts.slice(index));
    }
    return suffixes.length <= maxSuffixes ? suffixes : [];
}

type Evidence = {lines: Map<number, string>; missing: Set<number>; invalid: boolean};

function sourceEvidence(trace: RenderDocDebugTrace): Map<string, Evidence> {
    const evidence = new Map<string, Evidence>();
    for (const {source} of trace.steps) {
        if (!source) continue;
        let entry = evidence.get(source.file);
        if (!entry) {
            entry = {lines: new Map(), missing: new Set(), invalid: false};
            evidence.set(source.file, entry);
        }
        if (!Number.isSafeInteger(source.line) || source.line < 1) {
            entry.invalid = true;
        } else if (source.text === undefined) {
            entry.missing.add(source.line);
        } else {
            const previous = entry.lines.get(source.line);
            // Python clips snippets at this limit without a truncation marker.
            if ([...source.text].length >= maxCapturedLineChars || (previous !== undefined && previous !== source.text)) {
                entry.invalid = true;
            }
            entry.lines.set(source.line, source.text);
        }
    }
    return evidence;
}

type Comparison = 'match' | 'different' | 'unknown';

function compare(text: string | undefined, evidence: Evidence): Comparison {
    if (text === undefined || text.length > maxSourceChars || alternateNewlines.test(text)) return 'unknown';
    const lines = text.split(/\r\n|\r|\n/);
    if (lines.at(-1) === '') lines.pop();
    for (const [line, captured] of evidence.lines) {
        if (lines[line - 1]?.replace(controls, ' ') !== captured) return 'different';
    }
    return 'match';
}

/** Resolve captured filename identities only within caller-validated Unity project roots. */
export async function resolveCapturedShaderSources(
    trace: RenderDocDebugTrace,
    allowedUnityRoots: readonly string[],
    io: RenderDocLocalSourceIo,
): Promise<Map<string, string>> {
    const matches = new Map<string, string>();
    const roots = new Set<string>();
    const uniqueRoots = [...new Set(allowedUnityRoots)];
    if (uniqueRoots.length > maxRoots) return matches;
    const evidence = sourceEvidence(trace);
    if (evidence.size > maxFiles) return matches;

    for (const root of uniqueRoots) {
        if (!localAbsolute(root)) continue;
        const actual = await io.realpath(root).catch(() => undefined);
        if (actual && localAbsolute(actual)) roots.add(actual);
    }

    for (const [captured, entry] of evidence) {
        if (entry.invalid || [...entry.missing].some(line => !entry.lines.has(line)) ||
            ![...entry.lines.values()].some(line => line.trim().length)) continue;
        const checked = new Set<string>();
        let match: string | undefined;
        let ambiguous = false;
        for (const suffix of shaderSuffixes(captured)) {
            for (const root of roots) {
                const candidate = path.join(root, ...suffix);
                const actual = await io.realpath(candidate).catch(() => undefined);
                if (!actual || !localAbsolute(actual) || !inside(path.join(root, suffix[0]), actual) ||
                    !shaderExtension.test(actual) || checked.has(actual)) continue;
                checked.add(actual);
                const text = await io.getText(actual).catch(() => undefined);
                const status = compare(text, entry);
                if (status === 'unknown' || (status === 'match' && match !== undefined)) {
                    ambiguous = true;
                    break;
                }
                if (status === 'match') match = actual;
            }
            if (ambiguous) break;
        }
        if (!ambiguous && match) matches.set(captured, match);
    }
    return matches;
}
