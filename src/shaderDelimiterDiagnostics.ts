export interface ShaderDelimiterIssue {
    /** Half-open UTF-16 span of the unmatched or mismatched token. */
    start: number;
    end: number;
    kind: 'unclosed' | 'unexpected' | 'mismatched';
    message: string;
}

const pairs = {'{': '}', '[': ']', '(': ')'} as const;
const closing = {'}': '{', ']': '[', ')': '('} as const;
type Opener = keyof typeof pairs;
type Closer = keyof typeof closing;
type OpenToken = {token: Opener; offset: number};
type Branch = {open: Opener[]; invalid: boolean; elseSeen: boolean};
type Region = {open: OpenToken[]; count: Record<Opener, number>; branches: Branch[];
    ambiguous: boolean; issues: ShaderDelimiterIssue[]};

const programBegin = /^(?:CG|HLSL)(?:PROGRAM|INCLUDE)$/;
const tokens = /[{}()[\]]|\b(?:(?:CG|HLSL)(?:PROGRAM|INCLUDE)|ENDCG|ENDHLSL)\b/g;

function newRegion(): Region {
    return {open: [], count: {'{': 0, '[': 0, '(': 0}, branches: [], ambiguous: false, issues: []};
}

function issue(offset: number, kind: ShaderDelimiterIssue['kind'], message: string): ShaderDelimiterIssue {
    return {start: offset, end: offset + 1, kind, message};
}

function condition(region: Region, directive: string): void {
    if (directive === 'if' || directive === 'ifdef' || directive === 'ifndef') {
        region.branches.push({open: [], invalid: false, elseSeen: false});
        return;
    }
    if (directive !== 'else' && directive !== 'elif' && directive !== 'endif') return;
    const branch = region.branches.at(-1);
    if (!branch || branch.open.length > 0 || branch.invalid ||
        (directive !== 'endif' && branch.elseSeen)) region.ambiguous = true;
    if (directive === 'endif') region.branches.pop();
    else if (branch) {
        branch.open.length = 0;
        branch.invalid = false;
        branch.elseSeen = directive === 'else';
    }
}

function consume(region: Region, token: Opener | Closer, offset: number): void {
    const branch = region.branches.at(-1);
    if (Object.hasOwn(pairs, token)) {
        const opener = token as Opener;
        if (branch) branch.open.push(opener);
        else {
            region.open.push({token: opener, offset});
            region.count[opener]++;
        }
        return;
    }
    const opener = closing[token as Closer];
    if (branch) {
        if (branch.open.pop() !== opener) branch.invalid = true;
        return;
    }
    const top = region.open.at(-1);
    if (!top) {
        region.issues.push(issue(offset, 'unexpected', `Unexpected '${token}'.`));
        return;
    }
    if (top.token !== opener) {
        region.issues.push(issue(offset, 'mismatched', `Expected '${pairs[top.token]}' before '${token}'.`));
    }
    // Recover at the matching opener, if one exists. An unrelated closer
    // leaves the current valid stack available for the rest of the region.
    if (region.count[opener]) {
        let popped: OpenToken;
        do {
            popped = region.open.pop()!;
            region.count[popped.token]--;
        } while (popped.token !== opener);
    }
}

function finish(region: Region, result: ShaderDelimiterIssue[], completed = true): void {
    if (region.ambiguous || region.branches.length) return;
    for (const item of region.issues) result.push(item);
    if (completed) {
        for (const {token, offset} of region.open) {
            result.push(issue(offset, 'unclosed', `Unclosed '${token}'. Expected '${pairs[token]}'.`));
        }
    }
}

function logicalSource(source: string) {
    // Splicing precedes lexing. Accumulate gaps to recover each original token offset.
    const gaps: {offset: number; length: number}[] = [];
    let removed = 0;
    const joined = source.replace(/\\(?:\r\n|\n|\r)/g, (gap, offset: number) => {
        gaps.push({offset: offset - removed, length: gap.length});
        removed += gap.length;
        return '';
    });
    let gapIndex = 0;
    let skipped = 0;
    const noise = /\/\*(?:[\s\S]*?)(?:\*\/|$)|\/\/[^\r\n]*|"(?:\\[^\r\n]|[^"\\\r\n])*(?:"|\\?(?=\r|\n|$))|'(?:\\[^\r\n]|[^'\\\r\n])*(?:'|\\?(?=\r|\n|$))/g;
    const text = joined.replace(noise, match => {
        const masked = match.replace(/[^\r\n]/g, ' ');
        // A literal remains a token for judging whether a marker or # is standalone.
        return match.startsWith('/') ? masked : '@' + masked.slice(1);
    });
    return {text, originalOffset(offset: number) {
        while (gapIndex < gaps.length && gaps[gapIndex].offset <= offset) skipped += gaps[gapIndex++].length;
        return offset + skipped;
    }};
}

/** Check delimiter balance within ShaderLab and each embedded shader program independently. */
export function shaderDelimiterIssues(source: string, shaderlab: boolean): ShaderDelimiterIssue[] {
    const results: ShaderDelimiterIssue[] = [];
    const outer = newRegion();
    let program: {end: string; region: Region} | undefined;
    const logical = logicalSource(source);
    for (const line of logical.text.matchAll(/[^\r\n]+/g)) {
        const directive = /^[ \t\uFEFF]*#[ \t]*(\w+)\b/.exec(line[0]);
        if (directive) {
            condition(program?.region ?? outer, directive[1]);
            continue;
        }
        for (const token of line[0].matchAll(tokens)) {
            const word = token[0];
            const region = program?.region ?? outer;
            if (word.length === 1) {
                consume(region, word as Opener | Closer, logical.originalOffset(line.index + token.index));
            } else if (shaderlab && !program && programBegin.test(word) &&
                /(?:^[ \t\uFEFF]*|[{}][ \t]*)$/.test(line[0].slice(0, token.index))) {
                program = {end: word.startsWith('CG') ? 'ENDCG' : 'ENDHLSL', region: newRegion()};
            } else if (word === program?.end && /^[ \t}]*$/.test(line[0].slice(token.index + word.length))) {
                finish(program.region, results);
                program = undefined;
            }
        }
    }
    // An unterminated program may have consumed the outer block's closing syntax.
    finish(outer, results, !program);
    return results.sort((left, right) => left.start - right.start);
}
