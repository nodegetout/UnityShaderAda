#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 2 || ! -x "$1" || ! "$2" =~ ^[0-9]+\.[0-9]+\.[0-9]+[abfp][0-9]+$ ]]; then
    echo "Usage: $0 /path/to/Unity VERSION" >&2
    exit 2
fi

editor="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
version="$2"
fixture="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
project="$(mktemp -d "${TMPDIR:-/tmp}/unity-shader-find.XXXXXXXX")"
mkdir -p "$project/ProjectSettings" "$project/Packages"
cp -R "$fixture/Assets" "$project/Assets"
printf 'm_EditorVersion: %s\n' "$version" > "$project/ProjectSettings/ProjectVersion.txt"
printf '{"dependencies":{}}\n' > "$project/Packages/manifest.json"

run() {
    local label="$1"
    local expected="$2"
    local log="$project/$label.log"
    printf 'Project: %s\nLog: %s\n' "$project" "$log"
    if "$editor" -batchmode -quit -projectPath "$project" -executeMethod ShaderNameSmoke.Run -logFile "$log" &&
        grep -Fxq "UNITY_SHADER_FIND_PASS Hidden/UnityShaderAda/$expected FORWARD" "$log"; then
        echo "PASS $label $version"
    else
        if [[ -f "$log" ]]; then
            tail -n 80 "$log" >&2
        fi
        exit 1
    fi
}

run original NameSource
for relative in NameSource.shader Consumer.shader ShaderLookup.cs; do
    file="$project/Assets/$relative"
    sed 's@Hidden/UnityShaderAda/NameSource@Hidden/UnityShaderAda/NameSourceRenamed@g' "$file" > "$file.tmp"
    mv "$file.tmp" "$file"
done
run renamed NameSourceRenamed
