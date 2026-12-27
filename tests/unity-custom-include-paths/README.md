# Unity custom include path fixture

The Shader contains a Metal branch with the Unity project-relative include `Assets/FallbackPrimary/Shared/Feature.hlsl`. Its other branch uses `Shared/Feature.hlsl` for the VS Code custom include path test. The primary header returns green and the secondary header returns magenta.

The native runner requires Built-in and Metal. It compiles `CustomInclude`, then verifies a green center pixel `[0, 255, 0, 255]` after blitting. Unity also resolves the short include during import. The runner copies the magenta header to `Assets/Shared/Feature.hlsl` inside its disposable project so that validation can complete. The green pixel still identifies the direct Assets include at runtime. The VS Code host tests fallback search configuration separately, without the temporary decoy.

```sh
npm run compile
mkdir -p /tmp/ada-custom-include-output
ADA_CUSTOM_INCLUDE_OUTPUT=/tmp/ada-custom-include-output node tests/custom-include-host/run.cjs
node tests/unity-custom-include-paths/run.cjs /path/to/Unity 6000.7.1f1
ADA_CUSTOM_INCLUDE_FIXTURE=/path/to/host-export node tests/unity-custom-include-paths/run.cjs /path/to/Unity 6000.7.1f1
node tests/unity-custom-include-paths/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
```

The export directory may contain an `Assets` tree or place `CustomIncludePaths.shader` and both `Fallback*` directories at its root. The runner verifies byte-for-byte equivalence with the three checked-in files, copies those inputs and the import-validation header to a temporary project, and leaves the export in place.
