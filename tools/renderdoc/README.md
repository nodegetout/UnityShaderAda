# RenderDoc replay bridge

This adapter inspects existing local RenderDoc capture files. It opens one capture at a time and returns the action tree plus texture bindings and a summary of the active shader pipeline for a selected action. It uses RenderDoc 1.43's replay API and descriptor model.

[Experimental macOS replay assessment and supported capabilities](../../docs/frame-viewer-macos.md)

## Windows setup

Build the native Python replay module using the official RenderDoc source and build instructions. Run the adapter with the same CPython version and architecture as the module build. Put the build's module on `PYTHONPATH` and its same-build `renderdoc.dll` alongside the module or in the DLL search path. The adapter expects this locally configured installation.

Set `unityShaderAda.renderDoc.pythonExecutable` in VS Code user settings to the absolute Python executable from that installation, then use **UnityShaderAda: Open RenderDoc Capture**. The Explorer shows **RenderDoc Events** and **RenderDoc Event Details**. Choose a render event to view its metadata or **Load more events** to request another page. **UnityShaderAda: Close RenderDoc Capture** releases the replay process.

Use **Filter RenderDoc Events** to search the entire capture by action name or exact event ID. The view menu also offers **Toggle RenderDoc Draw Calls Only** and **Clear RenderDoc Event Filter**. Filtered results include the ancestors needed to place matching events in the tree.

Choose **Filter RenderDoc by Bound Shader** to search case-insensitive shader resource names and entry points, or give the exact resource ID from **RenderDoc Event Details**. This criterion combines with the action name, event ID, or draws-only filter. It covers graphics draws, compute dispatches, and mesh dispatches. The first search shows cancellable progress while the adapter replays those actions in batches. Subsequent searches reuse the index until the capture closes. Available names come from the capture and may depend on its API and debug information. Windows native validation is pending.

Select a 2D texture row to open its image. Choose an available mip and slice using **Show** in the preview. Point to the image or focus it and use the arrow keys to read the exported PNG coordinates and RGBA values.

Click a pixel or use the arrow keys, then select **Read GPU pixel** for the typed values returned by the replay driver. When the texture uses MSAA, the first read uses sample 0 and reveals a sample selector. This read supports regular 2D color formats with floating-point or signed and unsigned integer components.

Select **VSOut positions** from an event with a vertex shader to inspect clip-space positions. **Show** selects a draw instance and broadcast view. **Previous** and **Next** move through up to 96 elements per page. Selecting another event or closing the capture closes the panel.

For a debuggable Unity Direct3D capture, compile the relevant shader with `#pragma enable_d3d11_debug_symbols` before recording. Use **Debug** on a VSOut row, or click a pixel in an active color or depth output and select **Debug pixel**. VS Code opens a matching Unity project file when the recorded source lines agree. Set a line breakpoint there or step through the invocation. The debugger switches to read-only captured source if the file changes during the session or a unique match is unavailable. It shows captured inputs and changes for the current step and preserves original line numbers. Only the currently bound output mip and first slice support pixel debugging. [Unity pragma directives](https://docs.unity3d.com/Manual/SL-PragmaDirectives.html)

[RenderDoc official source v1.43](https://github.com/baldurk/renderdoc/tree/v1.43) · [Standalone Python replay setup and ABI requirements](https://github.com/baldurk/renderdoc/blob/v1.43/docs/python_api/examples/renderdoc_intro.rst) · [Replay pipeline API](https://github.com/baldurk/renderdoc/blob/v1.43/renderdoc/api/replay/pipestate.h)

```sh
python tools/renderdoc/replay.py
```

## Protocol

Send one UTF-8 JSON object per line, using `id` (a nonempty string of up to 128 characters), `method`, and optional `params` (an object). Each reply echoes `id` and contains either `ok:true` with `result` or `ok:false` with `error.code` and `error.message`. The protocol uses stdout, with logging on stderr. Request lines are capped at 64 KiB, and response frames at 1 MiB.

| Method | Parameters | Result |
| --- | --- | --- |
| `open` | `path`: absolute local `.rdc` path | `graphicsApi`, `actionCount` |
| `actions` | Optional `offset` and `limit`. Defaults are 0 and 100, with a limit of 250. | Flat pre-order `actions` with `eventId`, `actionId`, `parentEventId`, `depth`, `name`, `flags`, `indexCount`, `instanceCount`; plus `total` and nullable `nextOffset`. |
| `indexActionShaders` | None. Repeat until `indexed` equals `total` before requesting a shader filter. | `indexed` and `total` action counts. A batch replays at most eight actions. |
| `filterActions` | Optional `query`, `shaderQuery` (up to 256 characters each), `drawsOnly`, `offset`, and `limit`. Same paging bounds as `actions`. | Trimmed `query`, `shaderQuery`, `drawsOnly`, filtered `actions` with ancestors, `total`, `matchCount`, nullable `nextOffset`. |
| `inspect` | `eventId` from an action in the open capture | `eventId`, `pipeline` (API, topology and bound shader stage resource IDs, names and entry points), `textures` (used shader textures and bound color/depth outputs), `truncated`. |
| `texture` | `eventId`, bound `resourceId`, optional zero-based `mip` and `slice`. | `eventId`, `resourceId`, actual `mip` and `slice`, `width`, `height`, `outputAttachment`, and `pngBase64`. |
| `pixel` | Bound `eventId` and `resourceId`, zero-based `mip`, `slice`, `x`, `y`, optional `sample` (default 0). | The echoed selection, `sampleCount`, native mip `width` and `height`, `format`, numeric `kind`, and one to four `values`. |
| `vertices` | `eventId`, optional zero-based `instance`, `view`, and `offset` (default 0), and `limit` (default 100, max 128). | `eventId`, `instance`, `view`, `stage: "vs-out"`, `indexed`, `offset`, `total`, nullable `nextOffset`, and `rows`. |
| `debug` | `eventId`, `stage`, `selection`, and optional `maxSteps` (default 128, max 512). | `eventId`, `stage`, `steps`, `inputs`, `complete`, `truncated`, `sourceMapping`, and optional `reason`. |
| `close` | None | Closes the capture and replay controller. |
| `shutdown` | None | Closes the capture, shuts down the replay subsystem and exits. |

Action filters search displayed names case-insensitively. A query consisting entirely of ASCII digits selects an exact event ID. The draws-only filter uses RenderDoc's native Drawcall flag. Ancestors remain visible in capture order with their original parent IDs and depths. The `total` counts visible rows, including ancestors, while `matchCount` counts only rows satisfying the filter.

Texture `slot` is the reflected resource index for shader textures and the attachment index for outputs. Shader rows include the stage and reflected array element. Texture entries reference a resource ID and carry its label, size, mip count, array size and format. Up to 512 entries are returned per action. The texture operation adds a bounded PNG preview. [Rider Frame Viewer scope](https://www.jetbrains.com/help/rider/Frame_Viewer.html)

The texture request replays the specified event and checks the requested resource against its visible texture bindings. The first matching view supplies default mip and slice. With mip omitted, the bridge selects the first native mip within the 1024-per-side, 512²-pixel and 700 KiB PNG limits. An explicit mip must fit at its native dimensions. The current export covers 2D textures and individual 2D array or cubemap slices. Volume textures remain metadata-only. PNG bytes come from RenderDoc's `SaveTexture` in an isolated temporary directory that is removed after success or failure. [RenderDoc v1.43 SaveTexture declarations](https://github.com/baldurk/renderdoc/blob/v1.43/renderdoc/api/replay/renderdoc_replay.h) · [TextureSave and slice mapping](https://github.com/baldurk/renderdoc/blob/v1.43/renderdoc/api/replay/control_types.h)

Vertex output replays the selected event and uses `GetPostVSData` for the requested draw instance and broadcast view. Each row contains the zero-based mesh `element`, the raw post-VS `index` (null for non-indexed output), the resulting post-VS buffer `vertex` after applying `baseVertex`, and the clip-space `position` as XYZW. The position is the reflected float32x4 system position stored at the beginning of each vertex. A missing or unsupported position, primitive restart marker, invalid buffer range, or non-finite position returns a capability error. This operation leaves the capture file intact. [RenderDoc v1.43 mesh decoding example](https://contextqmd.com/libraries/renderdoc/versions/1.43/pages/docs/python_api/examples/renderdoc/decode_mesh) · [RenderDoc v1.43 replay API](https://github.com/baldurk/renderdoc/blob/v1.43/renderdoc/api/replay/renderdoc_replay.h)

Pixel sampling calls `ReplayController.PickPixel` for one bound color texel at a time. Coordinates are relative to the selected mip and use a top-left origin. Multisampled textures read the chosen sample individually. The supported formats are regular 2D typed color layouts with 1–4 components, including array slices and cubemap faces. The result reads the matching RenderDoc `PixelValue` union member as `float`, `uint`, or `sint`. Normalized and sRGB formats use the interpreted values from replay. Non-finite floats are represented by `"NaN"`, `"Infinity"`, or `"-Infinity"`. Packed, compressed, typeless, depth/stencil, and volume formats return capability errors. [RenderDoc v1.43 PickPixel specification](https://github.com/baldurk/renderdoc/blob/v1.43/renderdoc/api/replay/renderdoc_replay.h) · [Subresource and PixelValue declarations](https://github.com/baldurk/renderdoc/blob/v1.43/renderdoc/api/replay/data_types.h)

## Verification

Pixel sampling mock tests check event bindings, coordinates and selected samples, typed components, and replay failures. Native Windows pixel sampling remains unverified.

```sh
python -B -m unittest discover -s tests/renderdoc-replay
```

The mock tests exercise action hierarchy, pagination, event validation, resource bindings, unsupported replay, cleanup, and stdout isolation with native-style FD output, texture mip selection, PNG header limits, resource-binding verification, and temporary-file cleanup. Vertex-specific mock tests cover exact instance and view selection, index and vertex offsets, base vertex, pagination, and unsupported data. Native Windows replay still requires validation on Windows. The local macOS fork was tested separately with its matching arm64 Python module. [macOS test results](../../docs/frame-viewer-macos.md)

The isolated VS Code host test loads the bundled Python adapter with a mock RenderDoc module. It checks opening a fixture capture, loading a second page, retrieving metadata for events on both pages, and releasing capture resources on close. Run `npm run compile`, then the command below. Set `ADA_EXTENSION_ROOT` to test an installed VSIX instead.

```sh
node tests/renderdoc-replay/run-host.cjs /absolute/path/to/python
node tests/renderdoc-replay/run-host.cjs /absolute/path/to/python --vertices
node tests/renderdoc-replay/run-host.cjs /absolute/path/to/python --debug
node tests/renderdoc-replay/run-host.cjs /absolute/path/to/python --debug-local
node tests/renderdoc-replay/run-host.cjs /absolute/path/to/python --pixel
node tests/renderdoc-replay/run-host.cjs /absolute/path/to/python --filter
node tests/renderdoc-replay/run-host.cjs /absolute/path/to/python --shader-filter
```

The replay worker also accepts `debug` with `eventId`, `stage` (`vertex`
or `pixel`), `selection`, and optional `maxSteps`. The vertex selection is
`{element, instance?, view?}`, where `element` is a zero-based draw element.
The worker resolves the original bound index for indexed draws. For non-indexed
draws the replay driver applies the draw's start vertex. The pixel selection is
`{resourceId, mip, slice, x, y, sample?, primitive?, view?}`. This implementation
accepts the exact bound mip and first slice of a color or depth attachment, and
therefore only accepts view 0. Coordinates are relative to the attachment mip
and measured from the top left. Debug source and line annotations rely on capture
symbols, and can fall back to disassembly line information when supplied.

Selection logic was verified with Python replay mocks. Windows native replay
and an actual debuggable Unity capture still require validation. RenderDoc
1.43 API and selection references:

- [Replay controller debug API](https://github.com/baldurk/renderdoc/blob/v1.43/renderdoc/api/replay/renderdoc_replay.h#L884-L950)
- [Original draw index binding](https://github.com/baldurk/renderdoc/blob/v1.43/qrenderdoc/Windows/BufferViewer.cpp#L2055-L2095)
- [Vertex debugger selection](https://github.com/baldurk/renderdoc/blob/v1.43/qrenderdoc/Windows/BufferViewer.cpp#L6772-L6808)
- [D3D11 vertex offset handling](https://github.com/baldurk/renderdoc/blob/v1.43/renderdoc/driver/d3d11/d3d11_shaderdebug.cpp#L1498-L1511)
- [Pixel debugger selection](https://github.com/baldurk/renderdoc/blob/v1.43/qrenderdoc/Windows/TextureViewer.cpp#L4101-L4130)
