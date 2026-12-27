import { scanHlslDirectives } from './hlslFunctionBindings';
import { shaderProgramScopes, Segment } from './shader';

export function canCheckStaticEntries(visible: readonly Segment[]) {
    // A preprocessor branch or macro can supply an entry that we cannot verify yet.
    return !visible.some(segment => /^[ \t]*#\s*(?:if(?:def|ndef)?|define)\b/m.test(segment.text));
}

export function shaderProgramEntries(visible: readonly Segment[]) {
    return visible.flatMap(segment => scanHlslDirectives(segment).entries.filter(entry => entry.stage !== 'kernel'));
}

export function shaderEntries(source: string) {
    return shaderProgramScopes(source).flatMap(({block, segments: visible}) =>
        !block.shared && canCheckStaticEntries(visible)
            ? shaderProgramEntries(visible).map(entry => ({name: entry.name, offset: entry.start, visible})) : []);
}
