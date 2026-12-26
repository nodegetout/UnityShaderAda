# Unity saved Material preview

Run the bridge smoke test with an installed Editor. Set `ADA_EXTENSION_ROOT` if the integrated bridge lives in another checkout.

```sh
node tests/unity-live-material-preview/run.cjs /path/to/Unity 6000.7.1f1
node tests/unity-live-material-preview/run.cjs /path/to/Unity7 7000.0.0b2
```

The runner prints the temporary project and Editor log paths. Set `ADA_LIVE_MATERIAL_HOST=1` to run the isolated VS Code host test after the native checks when the host fixture and compiled extension are available. Set `ADA_LIVE_MATERIAL_REFRESH_HOST=1` for the auto-refresh host test. This flag records the latest successful render response in `Temp/UnityShaderAda/v1/material-preview-audit.json` inside the disposable project.

The fixture creates three saved Materials using the same shader and the same green `_MainTex` asset. Both tested Editor versions returned these exact preview center pixels.

| Request | RGBA |
| --- | --- |
| Shader default | `[255, 255, 255, 255]` |
| Plain Material | `[0, 255, 0, 255]` |
| Tinted Material with magenta `_Tint` | `[0, 0, 0, 255]` |
| Featured Material with saved `PREVIEW_RED` | `[255, 0, 0, 255]` |
| Featured Material with explicit empty keywords | `[0, 255, 0, 255]` |
| Featured Material again with saved keywords | `[255, 0, 0, 255]` |

The checks also cover Unity Selection, echoed Material path and hash, rejection of stale hashes, invalid paths, mismatched shaders and Material fields on non-render requests, and unchanged source hashes.
