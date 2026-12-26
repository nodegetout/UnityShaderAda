#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 2 || ! "$2" =~ ^[0-9]+\.[0-9]+\.[0-9]+[abfp][0-9]+$ ]]; then
    echo "Usage: $0 /path/to/Unity VERSION" >&2
    exit 2
fi

if [[ ! -x "$1" ]]; then
    printf 'Unity executable is unavailable: %s\n' "$1" >&2
    exit 2
fi

editor="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
version="$2"
fixture="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
project="$(mktemp -d "${TMPDIR:-/tmp}/unity-shader-import.XXXXXXXX")"
mkdir -p "$project/ProjectSettings" "$project/Packages"
cp -R "$fixture/Assets" "$project/Assets"
printf 'm_EditorVersion: %s\n' "$version" > "$project/ProjectSettings/ProjectVersion.txt"
printf '{"dependencies":{}}\n' > "$project/Packages/manifest.json"
log="$project/Editor.log"
printf 'Project: %s\nLog: %s\n' "$project" "$log"

if "$editor" -batchmode -quit -projectPath "$project" \
    -executeMethod ImportSmoke.Run -logFile "$log" &&
    grep -Fxq "UNITY_SHADER_IMPORT_PASS $version" "$log"; then
    echo "PASS $version"
else
    if [[ -f "$log" ]]; then
        tail -n 80 "$log" >&2
    fi
    exit 1
fi
