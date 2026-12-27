import {compilerRendererNames} from './compilerPragma';
import {withoutComments} from './shader';
import type {GraphicsApi} from './variantEnvironment';

export interface RendererPragma {text: string; possible?: boolean}
export type RendererSupport = 'allowed' | 'excluded' | 'unknown';

const directive = /^[ \t\uFEFF]*#[ \t]*pragma[ \t]+(only_renderers|exclude_renderers)\b([^\r\n]*)/;

export function isRendererPragma(text: string) {
    return directive.test(text);
}

/** Unity applies renderer statements in source order, including from pragma-aware includes. */
export function shaderRendererSupport(pragmas: readonly RendererPragma[], api?: GraphicsApi, version?: string): RendererSupport {
    if (!api) return 'unknown';
    const knownNames = new Set(compilerRendererNames(version));
    let allowed = true;
    let excluded = false;
    for (const {text, possible} of pragmas) {
        const logical = withoutComments(text.replace(/\\(?:\r\n|\r|\n)/g, ''));
        const match = directive.exec(logical);
        if (!match) continue;
        const tokens = match[2].trim().split(/[ \t]+/);
        if (tokens.some(name => !knownNames.has(name))) {
            allowed = true;
            excluded = true;
            continue;
        }
        const matches = tokens.includes(api);
        if (match[1] === 'only_renderers') {
            // A later only_renderers replaces the mask, whereas exclude_renderers subtracts.
            allowed = matches || (possible === true && allowed);
            excluded = !matches || (possible === true && excluded);
        } else if (matches) {
            excluded = true;
            if (!possible) allowed = false;
        }
    }
    return allowed && excluded ? 'unknown' : allowed ? 'allowed' : 'excluded';
}
