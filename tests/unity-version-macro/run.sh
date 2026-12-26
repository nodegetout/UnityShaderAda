#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 2 || $# -gt 3 || ! -x "$1" || ! "$2" =~ ^[0-9]+\.[0-9]+\.[0-9]+[abfp][0-9]+$ ||
    ( $# -eq 3 && "$3" != "-noUpm" ) ]]; then
    echo "Usage: $0 /path/to/Unity VERSION [-noUpm]" >&2
    exit 2
fi

editor="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
version="$2"
fixture="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
project="$(mktemp -d "${TMPDIR:-/tmp}/unity-version-macro.XXXXXXXX")"
mkdir -p "$project/ProjectSettings" "$project/Packages"
cp -R "$fixture/Assets" "$project/Assets"
printf 'm_EditorVersion: %s\n' "$version" > "$project/ProjectSettings/ProjectVersion.txt"
printf '{"dependencies":{}}\n' > "$project/Packages/manifest.json"
log="$project/Editor.log"
printf 'Project: %s\nLog: %s\n' "$project" "$log"

args=(-batchmode -quit -projectPath "$project" -executeMethod UnityVersionMacroSmoke.Run -logFile "$log")
if [[ $# -eq 3 ]]; then args+=("$3"); fi
if "$editor" "${args[@]}" && grep -E '^ADA_UNITY_VERSION [0-9.a-z]+ [0-9]+$' "$log"; then
    :
else
    if [[ -f "$log" ]]; then tail -80 "$log" >&2; fi
    exit 1
fi
