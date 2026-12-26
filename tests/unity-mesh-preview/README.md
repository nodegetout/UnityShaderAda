# Unity Mesh preview

Run the native bridge smoke test in a disposable project. Set `ADA_EXTENSION_ROOT` if the integrated bridge is in a different checkout.

```sh
node tests/unity-mesh-preview/run.cjs /path/to/Unity 6000.7.1f1
ADA_MESH_URP=1 node tests/unity-mesh-preview/run.cjs /path/to/Unity7 7000.0.0b2
```

URP mode uses the built-in URP 17.7.0 manifest, a Universal Renderer and active Universal Render Pipeline Asset, and an equivalent shader that uses URP Core. The same generated Mesh asset, saved Material, bridge requests, pixel checks, and source hash checks run against both pipelines. The URP run requires the `UNITY_ADA_MESH_URP_ACTIVE` marker before it sends any render requests.

Set `ADA_LIVE_MESH_HOST=1` to run the isolated VS Code host case after native checks when the compiled extension and host fixture are available.

## Verified URP 17.7.0 result

Unity `7000.0.0b2` reported `UNITY_ADA_MESH_URP_ACTIVE 7000.0.0b2 17.7.0 BuiltIn` and the native suite exited successfully. These values were read from the bridge's captured 128×128 PNG responses.

| Request | Center RGBA | PNG SHA-256 prefix |
| --- | --- | --- |
| Sphere | `[255, 0, 0, 255]` | `7ff67c3f6577` |
| Cube | `[255, 0, 0, 255]` | `031933d41841` |
| Quad | `[255, 0, 0, 255]` | `c45351c3fb4f` |
| Shapes submesh 0 | `[255, 0, 0, 255]` | `5c78b9652254` |
| Shapes submesh 1 | `[255, 0, 0, 255]` | `e89bb2365c75` |
| Extra Shape subasset | `[255, 0, 0, 255]` | `cc6cd4c88827` |
| Shapes submesh 0, azimuth 65°, elevation 0° | `[255, 0, 0, 255]` | `60a072d35b07` |
| Shapes submesh 0, field of view 48° | `[255, 0, 0, 255]` | `df83cd379bc0` |
| Shapes submesh 0, saved Cyan Material | `[0, 255, 255, 255]` | `075bdbc6e06f` |

The PNG prefixes record this run. The test checks pixel colors and image differences within a run so PNG output may vary across graphics devices.
