# Unity Mesh preview

Run the native bridge smoke test in a disposable project. Set `ADA_EXTENSION_ROOT` if the integrated bridge is in a different checkout.

```sh
node tests/unity-mesh-preview/run.cjs /path/to/Unity 6000.7.1f1
ADA_MESH_URP=1 node tests/unity-mesh-preview/run.cjs /path/to/Unity7 7000.0.0b2
```

URP mode uses the built-in URP 17.7.0 manifest, a Universal Renderer and active Universal Render Pipeline Asset, and an equivalent shader that uses URP Core. The same generated Mesh asset, saved Material, bridge requests, pixel checks, and source hash checks run against both pipelines. The URP run requires the `UNITY_ADA_MESH_URP_ACTIVE` marker before it sends any render requests.

Set `ADA_LIVE_MESH_HOST=1` to run the isolated VS Code host case after native checks when the compiled extension and host fixture are available.
