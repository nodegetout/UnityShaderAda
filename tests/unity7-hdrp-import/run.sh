#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 || ! -x "$1" ]]; then
    echo "Usage: $0 /path/to/Unity" >&2
    exit 2
fi

editor="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
fixture="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
project="$(mktemp -d "${TMPDIR:-/tmp}/unity7-hdrp-import.XXXXXXXX")"
mkdir -p "$project/ProjectSettings"
cp -R "$fixture/Assets" "$fixture/Packages" "$project/"
printf 'm_EditorVersion: 7000.0.0b2\n' > "$project/ProjectSettings/ProjectVersion.txt"

log="$project/Editor.log"
printf 'Project: %s\nLog: %s\n' "$project" "$log"

if "$editor" -batchmode -quit -projectPath "$project" \
    -executeMethod HdrpImportSmoke.Run -logFile "$log" &&
    grep -Fxq 'UNITY_HDRP_SHADER_IMPORT_PASS 7000.0.0b2 17.7.0' "$log"; then
    echo 'PASS 7000.0.0b2 HDRP 17.7.0'
else
    if [[ -f "$log" ]]; then
        grep -E 'error CS|Shader error|Exception:|executeMethod|HDRP_SMOKE_ACTIVE|UNITY_HDRP_SHADER' "$log" >&2 || true
        printf 'See Editor log: %s\n' "$log" >&2
    fi
    exit 1
fi
