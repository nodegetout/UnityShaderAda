interface OffsetRange {start: number; end: number}

export interface HlslParameter {
    name: string;
    nameRange: OffsetRange;
    type: string;
    qualifier?: 'in' | 'out' | 'inout';
    hasDefault: boolean;
    defaultValue?: OffsetRange;
    semantic?: true;
}

export function parseHlslParameter(text: string, offset: number): HlslParameter | undefined {
    const equals = text.indexOf('=');
    const [declaration, semantic] = text.split('=', 1)[0].split(/(?<!:):(?!:)/, 2);
    const head = declaration.trim();
    const split = /^(.*?)[ \t\r\n]+([A-Za-z_]\w*)[ \t\r\n]*((?:\[[^\]]*\][ \t\r\n]*)*)$/s.exec(head);
    if (!split) return;
    const markers = /^(?:(?:inout|in|out|const|uniform|precise|volatile|linear|centroid|nointerpolation|noperspective|sample|row_major|column_major)\s+)*/;
    const prefix = markers.exec(split[1])![0];
    const qualifier = /\b(inout|in|out)\b/.exec(prefix)?.[1] as HlslParameter['qualifier'];
    const type = (split[1].slice(prefix.length) + split[3]).replace(/\s+/g, '');
    if (!/^(?:::)?[A-Za-z_]\w*(?:::\w+)*(?:<[^;{}()]+>)?(?:\[[^\]]*\])*$/.test(type)) return;
    const typeEnd = split[1].length;
    const name = split[2];
    const start = offset + declaration.indexOf(head) + typeEnd + /^\s+/.exec(head.slice(typeEnd))![0].length;
    return {name, nameRange: {start, end: start + name.length}, type, qualifier, hasDefault: equals >= 0,
        ...(equals >= 0 ? {defaultValue: {start: offset + equals + 1, end: offset + text.length}} : {}),
        ...(semantic !== undefined ? {semantic: true} : {})};
}
