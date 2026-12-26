#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 || $# -gt 2 || ! -x "$1" ]]; then
    echo "Usage: $0 /path/to/Unity [edited-assets-directory]" >&2
    exit 2
fi

editor="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
fixture="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
version=6000.7.1f1

render() {
    local label="$1" input="$2" project log
    project="$(mktemp -d "${TMPDIR:-/tmp}/unity-hlsl-function-rename.XXXXXXXX")"
    mkdir -p "$project/Assets" "$project/ProjectSettings" "$project/Packages"
    cp -R "$fixture/Assets/Editor" "$project/Assets/"
    cp "$input/ScalarConsumer.shader" "$input/VectorConsumer.shader" "$input/IndependentConsumer.shader" "$project/Assets/"
    cp -R "$input/Geometry" "$project/Assets/"
    printf 'm_EditorVersion: %s\n' "$version" > "$project/ProjectSettings/ProjectVersion.txt"
    printf '{"dependencies":{}}\n' > "$project/Packages/manifest.json"
    log="$project/Editor.log"
    printf '%s log: %s\n' "$label" "$log" >&2
    if "$editor" -batchmode -quit -projectPath "$project" \
        -executeMethod HlslFunctionRenameSmoke.Run -logFile "$log" &&
        grep -Fxq "UNITY_HLSL_FUNCTION_RENAME_PASS $version" "$log"; then
        sed -n 's/^UNITY_HLSL_FUNCTION_RENAME_PIXEL //p' "$log"
    else
        [[ ! -f "$log" ]] || tail -n 80 "$log" >&2
        return 1
    fi
}

if [[ $# -eq 2 ]]; then
    for asset in Geometry/Color.hlsl ScalarConsumer.shader; do
        if [[ ! -f "$2/$asset" ]] || cmp -s "$fixture/Assets/$asset" "$2/$asset"; then
            printf 'Expected a renamed copy of %s in %s\n' "$asset" "$2" >&2
            exit 2
        fi
    done
fi

original="$(render ORIGINAL "$fixture/Assets")"
printf 'ORIGINAL %s\n' "$original"
if [[ $# -eq 2 ]]; then
    edited="$(render RENAMED "$2")"
    printf 'RENAMED %s\n' "$edited"
    [[ -n "$original" && "$original" == "$edited" ]]
    printf 'PASS original and renamed pixels match\n'
fi
