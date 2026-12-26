# RenderDoc replay bridge

This adapter inspects existing local RenderDoc capture files. It opens one capture at a time and returns the action tree plus texture bindings and a summary of the active shader pipeline for a selected action. It uses RenderDoc 1.43's replay API and descriptor model.

## Windows setup

Build the native Python replay module using the official RenderDoc source and build instructions. Run the adapter with the same CPython version and architecture as the module build. Put the build's module on `PYTHONPATH` and its same-build `renderdoc.dll` alongside the module or in the DLL search path. The adapter expects this locally configured installation.

Set `unityShaderAda.renderDoc.pythonExecutable` in VS Code user settings to the absolute Python executable from that installation, then use **UnityShaderAda: Open RenderDoc Capture**. The Explorer shows **RenderDoc Events** and **RenderDoc Event Details**. Choose a render event to view its metadata or **Load more events** to request another page. **UnityShaderAda: Close RenderDoc Capture** releases the replay process.

Select a 2D texture row to open its image. Choose an available mip and slice using **Show** in the preview. Point to the image or focus it and use the arrow keys to read the exported PNG coordinates and RGBA values.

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
| `inspect` | `eventId` from an action in the open capture | `eventId`, `pipeline` (API, topology and bound shader stage IDs and entry points), `textures` (used shader textures and bound color/depth outputs), `truncated`. |
| `texture` | `eventId`, bound `resourceId`, optional zero-based `mip` and `slice`. | `eventId`, `resourceId`, actual `mip` and `slice`, `width`, `height`, and `pngBase64`. |
| `close` | None | Closes the capture and replay controller. |
| `shutdown` | None | Closes the capture, shuts down the replay subsystem and exits. |

Texture `slot` is the reflected resource index for shader textures and the attachment index for outputs. Shader rows include the stage and reflected array element. Texture entries reference a resource ID and carry its label, size, mip count, array size and format. Up to 512 entries are returned per action. The current view covers the draw/action tree, bound pipeline stages and texture metadata. The texture operation adds a bounded PNG preview. Pixel and vertex debugging and Shader source breakpoints remain separate. [Rider Frame Viewer scope](https://www.jetbrains.com/help/rider/Frame_Viewer.html)

The texture request replays the specified event and checks the requested resource against its visible texture bindings. The first matching view supplies default mip and slice. With mip omitted, the bridge selects the first native mip within the 1024-per-side, 512²-pixel and 700 KiB PNG limits. An explicit mip must fit at its native dimensions. The current export covers 2D textures and individual 2D array or cubemap slices. Volume textures remain metadata-only. PNG bytes come from RenderDoc's `SaveTexture` in an isolated temporary directory that is removed after success or failure. [RenderDoc v1.43 SaveTexture declarations](https://github.com/baldurk/renderdoc/blob/v1.43/renderdoc/api/replay/renderdoc_replay.h) · [TextureSave and slice mapping](https://github.com/baldurk/renderdoc/blob/v1.43/renderdoc/api/replay/control_types.h)

## Verification

```sh
python -B -m unittest discover -s tests/renderdoc-replay
```

The mock tests exercise action hierarchy, pagination, event validation, resource bindings, unsupported replay, cleanup, and stdout isolation with native-style FD output, texture mip selection, PNG header limits, resource-binding verification, and temporary-file cleanup. The development machine is macOS arm64 with no installed RenderDoc Python module or executable. Windows replay against an authorized local capture requires a Windows verification environment.

The isolated VS Code host test loads the bundled Python adapter with a mock RenderDoc module. It checks opening a fixture capture, loading a second page, retrieving metadata for events on both pages, and releasing capture resources on close. Run `npm run compile`, then the command below. Set `ADA_EXTENSION_ROOT` to test an installed VSIX instead.

```sh
node tests/renderdoc-replay/run-host.cjs /absolute/path/to/python
```
