export interface UnityShaderLogDiagnostic {
    file: string;
    line: number;
    column?: number;
    message: string;
    severity: 'error' | 'warning';
}

const shaderReport = /^\s*Shader (error|warning) in ['"].*?['"]:\s*(.+)$/i;
// Asset paths may contain spaces, colons in drive prefixes, or parentheses.
const pathWithLocation = /^(.+?\.(?:shader|hlsl|hlsli|hlslinc|cginc|compute|glslinc|raytrace))["']?\s*(?:\(\s*(\d+)(?:\s*,\s*(\d+))?\s*\)|:(\d+)(?::(\d+))?)\s*(?:\(on [^)]+\))?\s*$/i;
const pathRoot = /^(?:Assets[\\/]|Packages[\\/]|Library[\\/]PackageCache[\\/]|[A-Za-z]:[\\/]|[\\/]{1,2})/i;

export function parseUnityShaderLog(text: string): UnityShaderLogDiagnostic[] {
    const results: UnityShaderLogDiagnostic[] = [];
    const seen = new Set<string>();

    for (const logLine of text.split(/\r?\n/)) {
        const report = shaderReport.exec(logLine);
        if (!report) continue;
        const [, kind, body] = report;
        const separator = body.lastIndexOf(' at ');
        if (separator < 1) continue;
        const location = pathWithLocation.exec(body.slice(separator + 4).trim());
        if (!location) continue;
        const file = location[1].replace(/^["']/, '');
        if (!pathRoot.test(file)) continue;
        const line = Number(location[2] ?? location[4]);
        const columnText = location[3] ?? location[5];
        const column = columnText === undefined ? undefined : Number(columnText);
        if (!Number.isSafeInteger(line) || line < 1 ||
            (column !== undefined && (!Number.isSafeInteger(column) || column < 1))) continue;
        const severity = kind.toLowerCase() === 'error' ? 'error' : 'warning';
        const message = body.slice(0, separator).trim();
        if (!message) continue;

        const key = JSON.stringify([file.replace(/\\/g, '/'), line, column, message, severity]);
        if (seen.has(key)) continue;
        seen.add(key);
        results.push({file, line, ...(column !== undefined ? {column} : {}), message, severity});
    }

    return results;
}
