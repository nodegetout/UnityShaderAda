#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 3 || ! -f "$1" || "$1" != *.shader || ! -x "$2" || ! "$3" =~ ^[0-9]+\.[0-9]+\.[0-9]+[abfp][0-9]+$ ]]; then
    echo "Usage: $0 /path/to/PropertyColors.shader /path/to/Unity VERSION" >&2
    exit 2
fi

input="$1"
editor="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"
version="$3"
fixture="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
project="$(mktemp -d "${TMPDIR:-/tmp}/unity-shader-color.XXXXXXXX")"
mkdir -p "$project/ProjectSettings" "$project/Packages"
cp -R "$fixture/Assets" "$project/Assets"
cp "$input" "$project/Assets/PropertyColors.shader"
printf 'm_EditorVersion: %s\n' "$version" > "$project/ProjectSettings/ProjectVersion.txt"
printf '{"dependencies":{}}\n' > "$project/Packages/manifest.json"
log="$project/Editor.log"
printf 'Project: %s\nLog: %s\n' "$project" "$log"

if "$editor" -batchmode -quit -projectPath "$project" -executeMethod ShaderColorSmoke.Run -logFile "$log" &&
    grep -Fxq "UNITY_SHADER_COLOR_SMOKE_PASS $version" "$log"; then
    grep '^UNITY_SHADER_COLOR_' "$log"
    cmp "$input" "$project/Assets/PropertyColors.shader"
else
    if [[ -f "$log" ]]; then tail -n 80 "$log" >&2; fi
    exit 1
fi
