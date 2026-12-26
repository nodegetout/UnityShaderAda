import { regions, withoutComments } from './shader';

interface SourceRange {
    start: number;
    end: number;
}

export interface ShaderColor extends SourceRange {
    color: { red: number; green: number; blue: number; alpha: number };
    channels: [SourceRange, SourceRange, SourceRange, SourceRange];
}

const number = String.raw`[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?`;
const quoted = String.raw`"(?:\\.|[^"\\\r\n])*"`;
// Scan past whole strings that aren't part of a declaration. This also
// prevents a property-shaped label or texture path from becoming a candidate.
const declaration = new RegExp(
    String.raw`\b[A-Za-z_]\w*\s*\(\s*${quoted}\s*,\s*Color\s*\)\s*=\s*`
    + String.raw`(?<tuple>\(\s*(?<red>${number})\s*,\s*(?<green>${number})\s*,\s*(?<blue>${number})\s*,\s*(?<alpha>${number})\s*\))`
    + '|' + quoted,
    'dg'
);

export function shaderColors(source: string): ShaderColor[] {
    const clean = withoutComments(source);
    const colors: ShaderColor[] = [];
    for (const region of regions(source)) {
        if (region.name !== 'Properties' || region.parent?.name !== 'Shader') continue;
        const properties = clean.slice(region.start, region.end);
        for (const match of properties.matchAll(declaration)) {
            if (!match.groups?.tuple || !match.indices?.groups) continue;

            const names = ['red', 'green', 'blue', 'alpha'] as const;
            const [red, green, blue, alpha] = names.map(name => Number(match.groups![name]));
            // VS Code's picker uses normalized RGBA. Leave HDR defaults with
            // out-of-range components untouched rather than clipping them.
            if (![red, green, blue, alpha].every(value => Number.isFinite(value) && value >= 0 && value <= 1)) continue;

            const range = (name: string) => {
                const [start, end] = match.indices!.groups![name];
                return {start: region.start + start, end: region.start + end};
            };
            const channels: ShaderColor['channels'] = [range('red'), range('green'), range('blue'), range('alpha')];
            colors.push({...range('tuple'), color: {red, green, blue, alpha}, channels});
        }
    }
    return colors;
}
