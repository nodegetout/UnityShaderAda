#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 2 || $# -gt 3 || ! -x "$1" || ! "$2" =~ ^[0-9]+\.[0-9]+\.[0-9]+[abfp][0-9]+$ ]]; then
    echo "Usage: $0 /path/to/Unity VERSION [mixed|ordinary-only|different-file|reversed|nested-ordinary|nested-mixed]" >&2
    exit 2
fi

editor="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
version="$2"
fixture="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
shared="$fixture/../unity-pragma-include/Assets/Shared.hlsl"
cases=(mixed ordinary-only different-file reversed nested-ordinary nested-mixed)
if [[ $# -eq 3 ]]; then
    case "$3" in
        mixed|ordinary-only|different-file|reversed|nested-ordinary|nested-mixed) cases=("$3") ;;
        *) printf 'Unknown probe: %s\n' "$3" >&2; exit 2 ;;
    esac
fi

emit_pass() {
    local pass="$1" directive="$2" include="$3"
    cat <<SHADER
        Pass
        {
            Name "$pass"
            CGPROGRAM
            #pragma vertex vert_img
            #pragma fragment frag
            #include "UnityCG.cginc"
            #define PASS_${pass} 1
            #${directive} "$include"
            ENDCG
        }
SHADER
}

for probe in "${cases[@]}"; do
    project="$(mktemp -d "${TMPDIR:-/tmp}/unity-pragma-version.XXXXXXXX")"
    mkdir -p "$project/Assets/Editor" "$project/ProjectSettings" "$project/Packages"
    cp "$fixture/Probe.cs" "$project/Assets/Editor/"
    cp "$shared" "$project/Assets/Shared.hlsl"
    printf '%s\n' "$probe" > "$project/ProbeCase.txt"
    printf 'm_EditorVersion: %s\n' "$version" > "$project/ProjectSettings/ProjectVersion.txt"
    printf '{"dependencies":{}}\n' > "$project/Packages/manifest.json"
    {
        printf 'Shader "Hidden/UnityShaderAda/PragmaIncludeSmoke"\n{\n    SubShader\n    {\n'
        case "$probe" in
            mixed)
                emit_pass A include_with_pragmas Shared.hlsl
                emit_pass B include Shared.hlsl
                ;;
            ordinary-only) emit_pass B include Shared.hlsl ;;
            different-file)
                cp "$shared" "$project/Assets/OrdinaryCopy.hlsl"
                emit_pass A include_with_pragmas Shared.hlsl
                emit_pass B include OrdinaryCopy.hlsl
                ;;
            nested-ordinary)
                printf '#include "Shared.hlsl"\n' > "$project/Assets/Wrapper.hlsl"
                emit_pass B include Wrapper.hlsl
                ;;
            nested-mixed)
                printf '#include_with_pragmas "Shared.hlsl"\n' > "$project/Assets/Wrapper.hlsl"
                emit_pass B include Wrapper.hlsl
                ;;
            reversed)
                emit_pass B include Shared.hlsl
                emit_pass A include_with_pragmas Shared.hlsl
                ;;
        esac
        printf '    }\n}\n'
    } > "$project/Assets/PragmaIncludeSmoke.shader"

    log="$project/Editor.log"
    printf 'Case: %s\nLog: %s\n' "$probe" "$log"
    editor_args=(-batchmode -projectPath "$project" -executeMethod PragmaIncludeVersionProbe.Run -logFile "$log")
    if [[ "${UNITY_PRAGMA_NO_UPM:-}" == 1 ]]; then
        editor_args+=(-noUpm -quit)
    fi
    if "$editor" "${editor_args[@]}" &&
        grep -Fxq "UNITY_PRAGMA_PROBE_PASS $version $probe" "$log"; then
        grep '^UNITY_PRAGMA_PROBE_' "$log"
    else
        [[ ! -f "$log" ]] || tail -n 80 "$log" >&2
        exit 1
    fi
done
