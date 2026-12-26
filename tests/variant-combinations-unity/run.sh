#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 2 || $# -gt 3 || ! "$2" =~ ^[0-9]+\.[0-9]+\.[0-9]+[abfp][0-9]+$ ||
    ( $# -eq 3 && "$3" != "-noUpm" ) ]]; then
    echo "Usage: $0 /path/to/Unity VERSION [-noUpm]" >&2
    exit 2
fi

if [[ ! -x "$1" ]]; then
    printf 'Unity executable is unavailable: %s\n' "$1" >&2
    exit 2
fi

editor="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
version="$2"
fixture="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
project="$(mktemp -d "${TMPDIR:-/tmp}/unity-variant-combinations.XXXXXXXX")"
mkdir -p "$project/ProjectSettings" "$project/Packages"
cp -R "$fixture/Assets" "$project/Assets"
printf 'm_EditorVersion: %s\n' "$version" > "$project/ProjectSettings/ProjectVersion.txt"
printf '{"dependencies":{}}\n' > "$project/Packages/manifest.json"
log="$project/Editor.log"
printf 'Project: %s\nLog: %s\n' "$project" "$log"

editor_args=(-batchmode -quit -projectPath "$project" -executeMethod VariantCombinationsSmoke.Run -logFile "$log")
if [[ $# -eq 3 ]]; then
    editor_args+=("$3")
fi

if "$editor" "${editor_args[@]}" &&
    grep -Fxq "UNITY_VARIANT_COMBINATION_PASS $version" "$log"; then
    grep '^UNITY_VARIANT_COMBINATION_' "$log"
    echo "PASS $version"
else
    if [[ -f "$log" ]]; then
        tail -n 80 "$log" >&2
    fi
    exit 1
fi
