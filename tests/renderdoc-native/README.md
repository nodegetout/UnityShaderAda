# Windows native D3D11 RenderDoc acceptance

This fixture is ready for a manual Windows run. A native capture and replay are still pending.

For the Rider comparison, start with a capture that opens in both Rider Frame Viewer and the UnityShaderAda replay adapter. JetBrains documents possible incompatibility with captures created by RenderDoc 1.34 or later and suggests recapturing with 1.33 if needed. This fixture uses the 1.43 replay adapter. Verify both tools can open the comparison capture and record its capture and replay versions. [JetBrains Frame Viewer Tool](https://www.jetbrains.com/help/rider/Frame_Viewer.html) · [Rider comparison checklist](../../docs/rider-acceptance-scope.md#frame-viewer-tool)

## Build a disposable Unity player

1. Create an empty Built-In Render Pipeline project with Windows Build Support. Copy the two files from this directory's Assets folder into the new project's Assets folder. Use a disposable project separate from BuiltinExample.
2. Create an empty scene, add a Camera, attach ShaderAdaNativeFrame, and assign ShaderAdaNative.shader to its Shader field. Save the scene and add it to the Windows build profile. Keep XR, dynamic resolution, and post-processing disabled. The component disables HDR and MSAA on the camera.
3. In Player Settings, turn off Auto Graphics API for Windows and leave Direct3D11 as the sole entry. Build a Windows x64 Development Player to an empty directory.
4. In RenderDoc 1.43, open Launch Application, select the player executable, and set its working directory to the build directory. Pass the arguments below. Confirm the Player log reports Direct3D11 and the capture has a D3D11 pipeline.

    ~~~text
    -force-d3d11 -screen-fullscreen 0 -screen-width 512 -screen-height 288 -logFile NativeRenderDocPlayer.log
    ~~~

5. Wait for the red and blue rectangles on black, capture a frame with RenderDoc, and save the capture locally. In the Event Browser, locate the indexed six-element draws under ShaderAda Red and ShaderAda Blue. Record both event IDs and the color attachment bound by the blue draw before any later blit.

The fixture uses Unity's D3D11 debug symbol pragma. Native source mapping still depends on the compiler and symbols preserved in the capture.

[Unity Player command-line arguments](https://docs.unity3d.com/6000.0/Documentation/Manual/PlayerCommandLineArguments.html) · [Unity D3D11 shader debug symbols](https://docs.unity3d.com/6000.0/Documentation/Manual/DebuggingShadersWithPIX.html) · [RenderDoc 1.43 frame capture](https://github.com/baldurk/renderdoc/blob/v1.43/docs/how/how_capture_frame.rst)

## Verify in VS Code

Configure unityShaderAda.renderDoc.pythonExecutable with the Python executable that can import the RenderDoc 1.43 module and load its matching Windows DLLs. Confirm the Python version and bitness match the module. Open the saved capture in Unity Shader Ada and select the two captured draw events.

- **Bound shader filter.** In Event Details, record each draw's bound pixel shader resource ID and entry point. Filter by the recorded ID and confirm both draws appear if their IDs agree, or appear under their respective IDs if they differ. Compare other matching events with their inspected bindings. Filter by a captured resource name or entry point and confirm case-insensitive matches. Combine the shader filter with each exact event ID, clear the filter, and confirm that the original event tree returns. Record the names and entry points actually supplied by the capture.

- **Vertex output.** Open RenderDoc Vertex Output for each draw at instance 0, view 0. Read SV_POSITION in draw-element order. The source index sequence is 0, 1, 2, 2, 1, 3. Compare clip-space coordinates with a tolerance of 0.00001.

  | Draw | X by element | Y by element | Z | W |
  | --- | --- | --- | --- | --- |
  | ShaderAda Red | −0.8, −0.2, −0.8, −0.8, −0.2, −0.2 | −0.4, −0.4, 0.4, 0.4, −0.4, 0.4 | 0.5 | 1 |
  | ShaderAda Blue | 0.2, 0.8, 0.2, 0.2, 0.8, 0.8 | −0.4, −0.4, 0.4, 0.4, −0.4, 0.4 | 0.5 | 1 |

- **Texture PNG.** With the blue draw selected, preview its color attachment using its bound mip and slice. For a 512×288 image, sample these PNG coordinates measured from the top left. If the actual image is a different supported size, sample at 25%, 75%, and 50% of the width, respectively, halfway down the image.

  | Coordinates | Expected RGB |
  | --- | --- |
  | (128, 144) | (255, 0, 0) |
  | (384, 144) | (0, 0, 255) |
  | (256, 144) | (0, 0, 0) |

- **Source stepping.** Debug vertex element 0 of the blue draw from the current Vertex Output page. Check that the stack identifies ShaderAdaNative.shader and that a source location belongs to fixtureVert. At the same draw, preview the bound color attachment and debug the center of the blue rectangle. Check that the pixel stack identifies fixtureFrag. For each stage, note the verified executable source lines, change in source location after stepping, breakpoint behavior on continue, and values of shiftedX or solid if preserved. For element 0, shiftedX is 0.2. For the blue pixel, solid is (0, 0, 1, 1). If only disassembly is available, record the exact status and leave source stepping pending.
- **Session lifecycle.** End each debug session, close the capture, and open it again. Confirm the draw can be inspected after reopening.

Record Windows, Unity, RenderDoc, Python and extension versions, the graphics API and capture dimensions, draw and resource IDs, attachment mip and slice, observed values, and any compiler or replay diagnostics. Keep the capture and Player binaries outside the repository.

[RenderDoc 1.43 Python replay example](https://github.com/baldurk/renderdoc/blob/v1.43/docs/python_api/examples/renderdoc_intro.rst) · [RenderDoc 1.43 shader debugging](https://github.com/baldurk/renderdoc/blob/v1.43/docs/how/how_debug_shader.rst)
