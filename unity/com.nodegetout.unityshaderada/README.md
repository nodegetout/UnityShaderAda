# UnityShaderAda Live Testing bridge

This optional, Editor-only Unity package exposes Shader inspection, compilation, screen-space pass, mesh and saved Scene previews, and a read-only Material selection query through a project-local queue. The minimum supported Editor is Unity 6000.7.

Install from disk with Unity Package Manager by selecting this directory's `package.json`.

## Protocol v1

The bridge writes `Temp/UnityShaderAda/v1/status.json` while the Editor is idle. It reports the protocol version, a new session ID on each domain reload, and the current UTC epoch time in milliseconds.

Write `requests/<id>.json` by renaming a completed temporary file, using a 32-character lowercase hexadecimal ID and the session from the current heartbeat. Shader operations include `assetPath` (a project-local `Assets/...shader`) and an `operation` of `inspect`, `compile`, `render`, `materials`, `meshes` or `renderMesh`. Use the SHA-256 returned by inspect when sending a compile request. Compile may also specify a zero-based `passIndex` and a list of keyword names. Saved Scene operations use their own input described below.

The bridge publishes `responses/<id>.json` atomically. Inspection returns the source SHA-256 and available passes. Compilation returns the result of the selected pass, the enabled material keywords, and Unity's shader compiler diagnostics. The request is rejected if the source hash no longer matches, the pass or keyword is unavailable, or the asset is outside the project source. The queue accepts one request per idle poll and removes requests from prior sessions as it encounters them. Expired responses are removed periodically.

A `materials` request reads Unity's current selection for an already imported Shader. Its `materials` array contains `name`, an `Assets/` or `Packages/` relative `assetPath` (empty for a nonpersistent instance), and the material's enabled local `keywords`. The query includes selected Material assets and shared materials of Renderers directly attached to selected GameObjects. Repeated references to the same Material appear once. The query only reads existing objects, and rejects a selection beyond 256 objects, 32 matching materials, or 64 enabled keywords per material.

A `render` request requires a current Shader source SHA-256 and an explicit zero-based `passIndex`. By default Unity creates a temporary Material with the Shader's default properties and draws the requested screen-space Pass with a white input texture.

To preview the saved properties of a Material, also send `materialAssetPath` (an `Assets/...mat` file in the same project) and `materialSha256` (the SHA-256 of the saved file). Unity validates the path, the saved hash and the Material's Shader, uses a temporary copy of the Material, and echoes the Material path and hash on success. This mode uses the saved `_MainTex` when available. A supplied `keywords` array replaces the copied Material's local keywords for the preview. Omitting it uses the saved keywords. [Unity Material constructor](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Material-ctor.html) · [Unity Graphics.Blit](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Graphics.Blit.html)

Unity draws the screen-space pass to a temporary 128 × 128 render target. The response includes `preview.width`, `preview.height` and a bounded `preview.pngBase64` PNG. Unity releases temporary resources and restores the active render target.

A `meshes` request requires the current Shader SHA-256 and `mesh: {assetPath, sha256}`, where `assetPath` refers to an imported `.asset`, `.fbx`, `.obj` or `.dae` under `Assets/`. Its `meshes` array gives each previewable Mesh's `name`, decimal-string `localId`, `subMeshCount` and whether it `isMain`. A `renderMesh` request accepts `mesh: {assetPath, sha256, localId, subMeshIndex}` or `mesh: {primitive, subMeshIndex: 0}` with primitive `sphere`, `cube` or `quad`. The bridge allows files up to 64 MiB, at most 64 Mesh objects per file and a zero-based submesh within the selected Mesh.

The optional `camera` sets whole-degree `azimuth`, `elevation` and `fieldOfView`. The defaults are 25°, 20° and 32°. Both operations take the Shader SHA-256. `renderMesh` supports the same saved Material and keyword options as `render` and returns the mesh, camera and PNG. Unity selects the render passes through the current pipeline and draws into an isolated preview scene. [Unity AssetDatabase.LoadAllAssetsAtPath](https://docs.unity3d.com/ScriptReference/AssetDatabase.LoadAllAssetsAtPath.html)

`sceneCameras` and `renderScene` take `assetPath` (a saved `Assets/...unity` file up to 64 MiB) and `sourceSha256` (the SHA-256 of the saved Scene). `sceneCameras` returns up to 64 active enabled Cameras as `{id, name, hierarchyPath}`. Pass the `id` from that enumeration as `cameraId` to `renderScene` with the same hash. The ID identifies a Camera component in the hashed scene revision. A successful render echoes the ID and includes a 128 × 128 PNG in `preview`.

Unity opens a temporary preview copy of the saved Scene, isolates its cameras from currently open scenes, renders through the active pipeline, and closes the copy. Scriptable render pipelines must support a standard render request for the selected camera. [Unity OpenPreviewScene](https://docs.unity.com/en-us/engine/6000.7/script-reference/unityeditor/scenemanagement/editorscenemanager/openpreviewscene) · [Unity SubmitRenderRequest](https://docs.unity.com/en-us/engine/6000.7/script-reference/unityengine/rendering/renderpipeline/submitrenderrequest)
