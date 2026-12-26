# UnityShaderAda Live Testing bridge

This optional, Editor-only Unity package exposes Shader inspection, pass compilation and a read-only Material selection query through a project-local queue. It supports Unity 6000.7 and uses a temporary Material for compilation.

Install from disk with Unity Package Manager by selecting this directory's `package.json`.

## Protocol v1

The bridge writes `Temp/UnityShaderAda/v1/status.json` while the Editor is idle. It reports the protocol version, a new session ID on each domain reload, and the current UTC epoch time in milliseconds.

Write `requests/<id>.json` by renaming a completed temporary file, using a 32-character lowercase hexadecimal ID and the session from the current heartbeat. Include `assetPath` (a project-local `Assets/...shader`) and an `operation` of `inspect`, `compile` or `materials`. Use the SHA-256 returned by inspect when sending a compile request. Compile may also specify a zero-based `passIndex` and a list of keyword names.

The bridge publishes `responses/<id>.json` atomically. Inspection returns the source SHA-256 and available passes. Compilation returns the result of the selected pass, the enabled material keywords, and Unity's shader compiler diagnostics. The request is rejected if the source hash no longer matches, the pass or keyword is unavailable, or the asset is outside the project source. The queue accepts one request per idle poll and removes requests from prior sessions as it encounters them. Expired responses are removed periodically.

A `materials` request reads Unity's current selection for an already imported Shader. Its `materials` array contains `name`, an `Assets/` or `Packages/` relative `assetPath` (empty for a nonpersistent instance), and the material's enabled local `keywords`. The query includes selected Material assets and shared materials of Renderers directly attached to selected GameObjects. Repeated references to the same Material appear once. The query only reads existing objects, and rejects a selection beyond 256 objects, 32 matching materials, or 64 enabled keywords per material.
