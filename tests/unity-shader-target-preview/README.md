# Unity SHADER_TARGET matrix

The runner generates one small graphics or Compute asset per directive profile in a temporary Built-in project. Graphics profiles encode `SHADER_TARGET` as a byte in the red channel and use green as a render marker. Compute profiles attempt to write it into a GPU buffer. The runner logs per-case diagnostics and reports the observed value or compiler rejection.

```sh
npm run compile
node tests/shader-target-preview-host/run.cjs
node tests/unity-shader-target-preview/run.cjs /path/to/Unity 6000.7.1f1
node tests/unity-shader-target-preview/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-shader-target-preview/run.cjs /path/to/Unity7 7000.0.0b2
```

## Observations

The graphics rows below matched on Metal in Unity `2022.3.62f3`, `6000.7.1f1`, and `7000.0.0b2`, except where the table specifies a difference.

| Graphics directives or profile | Observed `SHADER_TARGET` |
| --- | --- |
| No explicit target or resource requirement | `25` |
| `target 2.0` | `20` |
| `target 3.0` | `30` |
| `target 3.5` or `target 4.0` | `35` |
| `target 4.6` or `target 5.0` | `45` |
| `target 4.5` and conditional `target 5.0 HIGHER` | `45` off and on |
| `target 3.0` and `target 4.5`, either order | `45` |
| `target 3.0` and conditional `target 4.5 HIGH` | `30` off, `45` on |
| `target 4.5` and conditional `target 3.0 LOW` | `45` off and on |
| `target 3.0` and conditional `target 4.5 ONE TWO`, separately declared keyword groups | `30` neither, `45` with either or both |
| `require integers` | `25` with no explicit target, `30` with `target 3.0` |
| `require compute` | `45` with no explicit target or with `target 3.0` |
| `require randomwrite`, `mrt8`, `tessellation`, or `geometry`, each tested separately | `25` |
| `require msaatex` | `45` |
| `target gl4.1` | Unknown-target warning, readback `25` |
| `target 3.0` plus header `target 4.5` via `#include_with_pragmas` | `45` |
| Same header via ordinary `#include` | `45` in 2022.3, `30` in 6.7 and 7 Beta |
| `target 3.0` plus `target 4.5` inside `#if TGT_ON` with local define | `30` for zero, `45` for one |

All eight unguarded Compute profiles reported `SHADER_TARGET` as undeclared in these Built-in Metal Editor tests, including explicit target and requirement cases. A separate Compute kernel guarded by `#if defined(SHADER_TARGET)` dispatched successfully and read back `0` from its undefined branch. The graphics observations apply to vertex/fragment Passes on Metal. The geometry and tessellation requirement profiles use only those two shader stages.
