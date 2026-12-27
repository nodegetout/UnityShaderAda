import {parse, type Props} from 'editorconfig';
import type {FormatOptions, ShaderBraceStyle, ShaderPreprocessorStyle} from './shaderFormat';

export interface ShaderFormatPreferences extends Pick<FormatOptions, 'indentCbuffer' | 'indentIncludeGuard' |
    'preprocessorStyle' | 'braceStyle' | 'spaceAroundAssignment' | 'trimTrailingWhitespace' | 'insertFinalNewline' | 'newline'> {
    tabSize?: number;
    insertSpaces?: boolean;
    tagsSingleLine?: boolean;
}

function bool(value: unknown): boolean | undefined {
    if (typeof value === 'boolean') return value;
    if (typeof value !== 'string') return;
    if (value.toLowerCase() === 'true') return true;
    if (value.toLowerCase() === 'false') return false;
}

function positiveInteger(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

const braces: readonly ShaderBraceStyle[] = ['preserve', 'allman', 'attach'];
const preprocessor: readonly ShaderPreprocessorStyle[] = ['hierarchy', 'followCode', 'flushLeft', 'preservePreprocessor'];

function preset<T extends string>(values: readonly T[], value: unknown) {
    return typeof value === 'string' ? values.find(option => option.toLowerCase() === value.toLowerCase()) : undefined;
}

export async function shaderEditorConfig(file: string): Promise<ShaderFormatPreferences> {
    const rules: Props = await parse(file, {unset: true}).catch(() => ({}));
    const insertSpaces = rules.indent_style === 'space' ? true : rules.indent_style === 'tab' ? false : undefined;
    return {
        insertSpaces,
        tabSize: positiveInteger(rules.indent_size),
        newline: rules.end_of_line === 'lf' ? '\n' : rules.end_of_line === 'crlf' ? '\r\n' : undefined,
        trimTrailingWhitespace: bool(rules.trim_trailing_whitespace),
        insertFinalNewline: bool(rules.insert_final_newline),
        braceStyle: preset(braces, rules.unity_shader_ada_brace_style),
        preprocessorStyle: preset(preprocessor, rules.unity_shader_ada_preprocessor_style),
        tagsSingleLine: bool(rules.unity_shader_ada_tags_single_line),
        indentCbuffer: bool(rules.unity_shader_ada_indent_cbuffer),
        indentIncludeGuard: bool(rules.unity_shader_ada_indent_include_guard),
        spaceAroundAssignment: bool(rules.unity_shader_ada_space_around_assignment),
    };
}
