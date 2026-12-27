#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 3 || $# -gt 4 || ! -x "$1" || ! -f "$3" ||
    ! "$2" =~ ^[0-9]+\.[0-9]+\.[0-9]+[abfp][0-9]+$ ]]; then
    echo "Usage: $0 /path/to/Unity editor-version /path/to/UrpFullscreen.shader [urp-version]" >&2
    exit 2
fi

editor="$1"
editor_version="$2"
shader="$3"
urp_version="${4:-}"
if [[ -z "$urp_version" ]]; then
    case "$editor_version" in
        6000.7.1f1|7000.0.0b2) urp_version=17.7.0 ;;
        2022.3.62f3) urp_version=14.0.12 ;;
        *) echo "Specify a URP version compatible with $editor_version." >&2; exit 2 ;;
    esac
fi
if [[ ! "$urp_version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    echo "Invalid URP package version: $urp_version" >&2
    exit 2
fi

fixture="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
project="$(mktemp -d "${TMPDIR:-/tmp}/unity-urp-fullscreen.XXXXXXXX")"
mkdir -p "$project/ProjectSettings" "$project/Packages"
cp -R "$fixture/Assets" "$project/"
cp "$shader" "$project/Assets/UrpFullscreen.shader"
printf 'm_EditorVersion: %s\n' "$editor_version" > "$project/ProjectSettings/ProjectVersion.txt"
printf '{"dependencies":{"com.unity.render-pipelines.universal":"%s"}}\n' "$urp_version" > "$project/Packages/manifest.json"

log="$project/Editor.log"
printf 'Project: %s\nLog: %s\n' "$project" "$log"
device=()
if [[ "$(uname -s)" == Darwin ]]; then
    device=(-force-metal)
fi

if "$editor" -batchmode -quit ${device[@]+"${device[@]}"} -projectPath "$project" \
    -executeMethod UrpFullscreenSmoke.Run -logFile "$log" &&
    grep -Fxq "UNITY_URP_FULLSCREEN_PASS $editor_version $urp_version" "$log"; then
    if ! cmp -s "$shader" "$project/Assets/UrpFullscreen.shader"; then
        echo 'The imported shader differs from the supplied file.' >&2
        exit 1
    fi
    grep -E '^UNITY_URP_FULLSCREEN_(DEVICE|PIXEL|PASS) ' "$log"
    rm -rf -- "$project"
else
    if [[ -f "$log" ]]; then
        tail -n 100 "$log" >&2
    fi
    exit 1
fi
