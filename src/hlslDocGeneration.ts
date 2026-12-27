import {scanHlslFunctionBindings} from './hlslFunctionBindings';
import {hlslStructs} from './hlslMembers';
import {inCommentOrString} from './shaderCompletion';
import {visibleSegments} from './shader';
import {shaderSourceSymbols} from './shaderSymbols';
import {hlslGlobalDeclarations} from './sourceSymbols';

interface DocumentationShape {
    start: number;
    name: string;
    parameters: string[];
    returns: boolean;
}

// Match declaration prefixes, with optional HLSL attributes and generic types.
const declarationPrefix = /^(?:\[[^\[\]\r\n]*\]\s*)*(?:[A-Za-z_]\w*\s+)*(?:[A-Za-z_]\w*(?:\s*::\s*[A-Za-z_]\w*)*(?:\s*<[^{};()]+>)?\s+)?$/;

function documentationShape(source: string, start: number, shaderlab: boolean): DocumentationShape | undefined {
    const segment = visibleSegments(source, start, shaderlab)[0];
    if (!segment) {
        if (!shaderlab) return;
        const property = shaderSourceSymbols(source, '.shader').find(symbol => symbol.kind === 'property' && symbol.start === start);
        if (property) return {start, name: property.name, parameters: [], returns: false};
        return;
    }
    const qualifies = (offset: number) => offset >= start && declarationPrefix.test(source.slice(start, offset));
    const functionScope = scanHlslFunctionBindings(segment).declarations.find(declaration => qualifies(declaration.start));
    if (functionScope) return {start: functionScope.start, name: functionScope.name,
        parameters: functionScope.parameters.map(parameter => parameter.name).filter(Boolean), returns: Boolean(functionScope.returnType && functionScope.returnType !== 'void')};
    const variable = [...hlslGlobalDeclarations(segment), ...hlslStructs(segment).flatMap(owner => owner.fields)]
        .find(declaration => qualifies(declaration.start));
    if (variable) return {start: variable.start, name: variable.name, parameters: [], returns: false};
    const macro = /^#[ \t]*define[ \t]+([A-Za-z_]\w*)(?:\(([^()\r\n]*)\))?/.exec(source.slice(start));
    if (macro) return {start, name: macro[1], returns: false, parameters: (macro[2] ?? '').split(',')
        .map(name => name.trim()).filter(name => /^[A-Za-z_]\w*$/.test(name))};
}

/** Build an exact UTF-16 edit for a marker typed immediately above a declaration. */
export function generateHlslDocComment(source: string, offset: number, shaderlab = false) {
    if (offset < 3 || offset > source.length) return;
    const prefix = source.slice(0, offset);
    const previousBreak = Math.max(prefix.lastIndexOf('\r'), prefix.lastIndexOf('\n'));
    const lineStart = previousBreak + 1;
    const marker = /^([ \t]*)(\/\/[/*])$/.exec(prefix.slice(lineStart));
    if (!marker || inCommentOrString(source.slice(0, lineStart)) ||
        /\\(?:\r\n|\r|\n)$/.test(source.slice(0, lineStart))) return;
    const previous = source.slice(0, previousBreak).replace(/\r$/, '');
    const previousLine = previous.slice(Math.max(previous.lastIndexOf('\n'), previous.lastIndexOf('\r')) + 1);
    if (/^[ \t]*\/\/[!/]/.test(previousLine)) return;
    const next = /^([ \t]*)(\r\n|\r|\n)[ \t]*(?=[^\s/])/.exec(source.slice(offset));
    if (!next) return;
    const [, indent, style] = marker;
    const newline = next[2];
    const shape = documentationShape(source, offset + next[0].length, shaderlab);
    if (!shape) return;
    const xml = style === '///';
    const lines = xml ? ['/// <summary>', '/// ', '/// </summary>',
        ...shape.parameters.map(name => '/// <param name="' + name + '"></param>'),
        ...(shape.returns ? ['/// <returns></returns>'] : [])]
        : ['/**', ' * @brief ', ...shape.parameters.map(name => ' * @param ' + name + ' '),
            ...(shape.returns ? [' * @return '] : []), ' */'];
    const start = lineStart + indent.length;
    const text = lines.join(newline + indent);
    return {start, end: offset, text, cursor: start + lines[0].length + newline.length + indent.length + lines[1].length};
}
