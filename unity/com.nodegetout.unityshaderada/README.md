# UnityShaderAda Live Testing bridge

This optional, Editor-only Unity package exposes Shader inspection, pass compilation, an isolated pass preview and a read-only Material selection query through a project-local queue. It supports Unity 6000.7 and uses a temporary Material for compilation.

Install from disk with Unity Package Manager by selecting this directory's `package.json`.

## Protocol v1

The bridge writes `Temp/UnityShaderAda/v1/status.json` while the Editor is idle. It reports the protocol version, a new session ID on each domain reload, and the current UTC epoch time in milliseconds.

Write `requests/<id>.json` by renaming a completed temporary file, using a 32-character lowercase hexadecimal ID and the session from the current heartbeat. Include `assetPath` (a project-local `Assets/...shader`) and an `operation` of `inspect`, `compile`, `render` or `materials`. Use the SHA-256 returned by inspect when sending a compile request. Compile may also specify a zero-based `passIndex` and a list of keyword names.

The bridge publishes `responses/<id>.json` atomically. Inspection returns the source SHA-256 and available passes. Compilation returns the result of the selected pass, the enabled material keywords, and Unity's shader compiler diagnostics. The request is rejected if the source hash no longer matches, the pass or keyword is unavailable, or the asset is outside the project source. The queue accepts one request per idle poll and removes requests from prior sessions as it encounters them. Expired responses are removed periodically.

A `materials` request reads Unity's current selection for an already imported Shader. Its `materials` array contains `name`, an `Assets/` or `Packages/` relative `assetPath` (empty for a nonpersistent instance), and the material's enabled local `keywords`. The query includes selected Material assets and shared materials of Renderers directly attached to selected GameObjects. Repeated references to the same Material appear once. The query only reads existing objects, and rejects a selection beyond 256 objects, 32 matching materials, or 64 enabled keywords per material.

A `render` request requires a current Shader source SHA-256 and an explicit zero-based `passIndex`. By default Unity creates a temporary Material with the Shader's default properties and draws the requested screen-space Pass with a white input texture.

To preview the saved properties of a Material, also send `materialAssetPath` (an `Assets/...mat` file in the same project) and `materialSha256` (the SHA-256 of the saved file). Unity validates the path, the saved hash and the Material's Shader, uses a temporary copy of the Material, and echoes the Material path and hash on success. This mode uses the saved `_MainTex` when available. A supplied `keywords` array replaces the copied Material's local keywords for the preview. Omitting it uses the saved keywords. [Unity Material constructor](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Material-ctor.html) · [Unity Graphics.Blit](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Graphics.Blit.html)

Unity draws the screen-space pass to a temporary 128 × 128 render target. The response includes `preview.width`, `preview.height` and a bounded `preview.pngBase64` PNG. Unity releases temporary resources and restores the active render target.
