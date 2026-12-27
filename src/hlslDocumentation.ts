export interface HlslDocumentation {
    summary: string;
    parameters: ReadonlyMap<string, string>;
    returns?: string;
}

const maxCommentLength = 16 * 1024;
const maxLines = 256;
const tokens = /[\s\uFEFF]+|#[^\r\n]*|\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[^\r\n]|[^"\\\r\n])*(?:"|\\?(?=\r|\n|$))|'(?:\\[^\r\n]|[^'\\\r\n])*(?:'|\\?(?=\r|\n|$))|[^\s#/"']+|./g;
const breaks = /\r\n|\r|\n/g;

function hasBlankLine(gap: string): boolean {
    return /(?:\r\n|\r(?!\n)|\n)[ \t]*[\r\n]/.test(gap);
}

function adjacentComment(source: string, start: number): string[] | undefined {
    // Join logical continuations before recognizing comments and directives.
    const prefix = source.slice(0, start).replace(/\\(?:\r\n|\n|\r)/g, '');
    let occupied = false;
    let comment: {kind: 'line' | 'block'; start: number; end: number; lines: string[]; oversized?: boolean} | undefined;
    for (const token of prefix.matchAll(tokens)) {
        const raw = token[0];
        if (/^[\s\uFEFF]+$/.test(raw)) {
            if (/[\r\n]/.test(raw)) occupied = false;
            continue;
        }
        const index = token.index;
        const eligible = !occupied;
        occupied = true;
        const lineDoc = eligible && (/^\/\/[!/](?![</])/.test(raw) || /^\/\/\/<(?:summary|param|returns)\b/.test(raw));
        const blockDoc = eligible && /^\/\*[!*](?!<)/.test(raw) && raw.length >= 5 && raw.endsWith('*/');
        if (!lineDoc && !blockDoc) {
            comment = undefined;
            continue;
        }
        if (lineDoc) {
            const previous = comment;
            if (previous?.kind === 'line' && !hasBlankLine(prefix.slice(previous.end, index))) {
                previous.oversized ||= index + raw.length - previous.start > maxCommentLength ||
                    previous.lines.length >= maxLines;
                if (!previous.oversized) previous.lines.push(raw.slice(3));
                previous.end = index + raw.length;
            } else {
                comment = {kind: 'line', start: index, end: index + raw.length,
                    lines: raw.length > maxCommentLength ? [] : [raw.slice(3)], oversized: raw.length > maxCommentLength};
            }
        } else {
            comment = {kind: 'block', start: index, end: index + raw.length,
                lines: raw.length > maxCommentLength ? [] : raw.slice(3, -2).split(breaks)
                    .map(line => line.replace(/^[ \t]*\*[ \t]?/, ''))};
        }
    }
    if (!comment || comment.oversized || !comment.lines.length || comment.lines.length > maxLines) return;
    const gap = prefix.slice(comment.end);
    if (hasBlankLine(gap) || (comment.kind === 'line' && !/[\r\n]/.test(gap))) return;
    return comment.lines;
}

function paragraphText(lines: readonly string[]): string {
    const paragraphs: string[] = [];
    let current: string[] = [];
    for (const line of lines) {
        const text = line.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').trim();
        if (text) current.push(text);
        else if (current.length) {
            paragraphs.push(current.join(' '));
            current = [];
        }
    }
    if (current.length) paragraphs.push(current.join(' '));
    return paragraphs.join('\n\n');
}

function parseComment(lines: readonly string[]): HlslDocumentation | undefined {
    const summaryLines: string[] = [];
    const returnLines: string[] = [];
    const params = new Map<string, string[]>();
    let field: string[] | undefined = summaryLines;
    for (const line of lines) {
        let cursor = 0;
        // Doxygen allows commands on one line as well as fully line-oriented comments.
        for (const match of line.matchAll(/(?:^|[ \t])[@\\](brief|param|returns?)\b/g)) {
            const previous = line.slice(cursor, match.index);
            if (previous.trim()) field?.push(previous);
            cursor = match.index + match[0].length;
            if (match[1] === 'brief') field = summaryLines;
            else if (match[1] === 'param') {
                const parameter = /^[ \t]*(?:\[[ \t]*(?:in|out)(?:[ \t]*,[ \t]*(?:in|out))?[ \t]*\][ \t]*)?([A-Za-z_]\w*)(?=[ \t]|$)/
                    .exec(line.slice(cursor));
                field = undefined;
                if (parameter) {
                    cursor += parameter[0].length;
                    const name = parameter[1];
                    field = params.get(name) ?? [];
                    params.set(name, field);
                }
            } else field = returnLines;
        }
        field?.push(line.slice(cursor));
    }
    const summary = paragraphText(summaryLines);
    const parameters = new Map<string, string>();
    for (const [name, lines] of params) {
        const text = paragraphText(lines);
        if (text) parameters.set(name, text);
    }
    const returns = paragraphText(returnLines);
    if (summary || parameters.size || returns) {
        return {summary, parameters, ...(returns ? {returns} : {})};
    }
}

const xmlEntities: Record<string, string> = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'"};

function xmlProse(value: string) {
    const text = value.replace(/<(?:see|paramref)\s+(?:cref|name)\s*=\s*(["'])(.*?)\1\s*\/>/g, '$2')
        .replace(/<\/?para\b[^>]*>/g, '\n\n').replace(/<[^>]*>/g, '')
        .replace(/&(amp|lt|gt|quot|apos);/g, (_match, name: string) => xmlEntities[name]);
    return paragraphText(text.split(breaks));
}

function parseXmlComment(lines: readonly string[]): HlslDocumentation | undefined {
    const text = lines.join('\n');
    const fields = /<(summary|returns|param)\b([^>]*)>([\s\S]*?)<\/\1\s*>/g;
    const parameters = new Map<string, string>();
    let summary = '';
    let returns = '';
    for (const [, tag, attributes, value] of text.matchAll(fields)) {
        const message = xmlProse(value);
        if (!message) continue;
        if (tag === 'summary') summary = message;
        else if (tag === 'returns') returns = message;
        else {
            const name = /\bname\s*=\s*(["'])([A-Za-z_]\w*)\1/.exec(attributes)?.[2];
            if (name) parameters.set(name, message);
        }
    }
    if (summary || parameters.size || returns) return {summary, parameters, ...(returns ? {returns} : {})};
}

/** Return documentation immediately preceding the declaration's UTF-16 offset. */
export function hlslDocumentationAt(source: string, declarationStart: number): HlslDocumentation | undefined {
    if (!Number.isInteger(declarationStart) || declarationStart <= 0 || declarationStart >= source.length) return;
    const lines = adjacentComment(source, declarationStart);
    return lines && (/^\s*<(?:summary|param|returns)\b/.test(lines.join('\n')) ? parseXmlComment(lines) : parseComment(lines));
}
