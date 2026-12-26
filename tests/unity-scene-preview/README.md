# Unity saved Scene preview

Run the scene preview bridge smoke test in a disposable Unity project. Set `ADA_EXTENSION_ROOT` to use the integrated bridge from a separate checkout.

```sh
node tests/unity-scene-preview/run.cjs /path/to/Unity 6000.7.1f1
ADA_SCENE_URP=1 node tests/unity-scene-preview/run.cjs /path/to/Unity7 7000.0.0b2
```

The fixture saves `Assets/PreviewScene.unity` with a Red Camera and a Blue Camera. Both look at geometry. Their 128×128 previews must have red and blue center pixels, respectively. The active scene contains a green occluder in front of both camera positions and an unsaved marker. The runner checks that active scene identity, loaded scene count, and dirty state survive the requests. It verifies scene, shader, and material file hashes and checks that invalid requests produce no PNG.

The optional Unity 7 mode uses built-in URP 17.7.0 and checks that the generated Universal Render Pipeline Asset is active before requesting previews. Set `ADA_LIVE_SCENE_HOST=1` to run the isolated VS Code host test after the native checks. That host receives the two IDs returned by Scene camera enumeration in `ADA_UNITY_SCENE_RED_CAMERA_ID` and `ADA_UNITY_SCENE_BLUE_CAMERA_ID`.

Set `ADA_LIVE_SCENE_REFRESH_HOST=1` to run the saved Scene auto-refresh test. This adds an audit of successful `renderScene` responses at `Temp/UnityShaderAda/v1/scene-preview-audit.json` in the temporary project only. The fixture serializes Scenes as text so the host can make a controlled external edit and restore the original bytes before the final hash and active Scene checks.
