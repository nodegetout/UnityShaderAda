# Unity C# concatenated Shader.Find

The runner compiles C# Editor scripts in a temporary Built-in Unity project. Both lookup methods call the actual Unity API with the named parameter `name` and a parenthesized concatenation combining a regular string, a block comment between operands, and a verbatim string. The runner requires the original and renamed lookup to return the exact imported Shader asset.

```sh
node tests/unity-csharp-concat-shader-find/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-csharp-concat-shader-find/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-csharp-concat-shader-find/run.cjs /path/to/Unity7 7000.0.0b2
```

The runner prints each returned Shader name and asset path and retains the temporary project and Editor log on failure.

To compile and execute the VS Code rename output as well, export the host fixture with `ADA_CONCAT_SHADER_FIND_OUTPUT` and set `ADA_CONCAT_SHADER_FIND_FIXTURE` to that directory when running Unity. The runner copies the flat `ShaderLookup.cs` and `NameSource.shader` files into the temporary project and calls both exported methods. Each must return the renamed `Hidden/UnityShaderLab/ConcatAfter` asset. The exported files are read once and left unmodified.

Run the VS Code host fixture from the repository root. The output directory must already exist and be empty. The export contains the actual files saved after the editor rename.

```sh
npm run compile
mkdir /tmp/ada-concat-find-export
ADA_CONCAT_SHADER_FIND_OUTPUT=/tmp/ada-concat-find-export node tests/csharp-concat-shader-find-host/run.cjs
ADA_CONCAT_SHADER_FIND_FIXTURE=/tmp/ada-concat-find-export node tests/unity-csharp-concat-shader-find/run.cjs /path/to/Unity 6000.7.1f1
```

Set `ADA_EXTENSION_ROOT` to the installation directory to test a VSIX. The host runner also accepts `ADA_UNITY_VERSION`.
