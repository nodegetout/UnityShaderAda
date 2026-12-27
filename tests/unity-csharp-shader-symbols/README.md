# C# Shader.Find symbol binding

UnityShaderAda uses Roslyn for C# shader names when Unity has produced Bee Editor compilation inputs and a local .NET 8 or newer SDK is available. It uses the SDK bundled with a recognized Unity Editor installation when available, with the system SDK as a fallback. The original literal and literal-concatenation workflow is available for projects without Bee compilation inputs or a usable SDK. No additional VS Code extension is required.

Open and compile the Unity project once to populate its `Library/Bee` Editor build inputs. UnityShaderAda reads Unity's per-assembly C# source lists, references, language version, and preprocessor defines. Regenerate those inputs in Unity after changing assembly definitions, the active build target, or compiler options. Roslyn resolves the actual `UnityEngine.Shader.Find(string)` symbol and evaluates the argument as a C# constant, including local or field constants, references to constants in other source files or assemblies, string concatenation, and constant interpolation when the assembly's language version supports it.

F12 works from the argument at a bound call and Find References lists one entry per call. Completion within a regular or verbatim string literal accounts for constant strings around that literal. Rename edits inline literal arguments and concatenations of inline literals. If a shader also has a computed name reference, rename is blocked so any shared constants and other consumers are preserved. Dynamic arguments, inactive conditional branches, excluded assemblies, source-generator-only symbols, and other build configurations are outside this analysis. The extension uses the latest generated Editor compilation and overlays open source edits without running a build or source generators.

## Reproduce

```sh
npm run compile
node tests/unity-csharp-shader-symbols/run.cjs /path/to/Unity 6000.7.1f1 --host
```

The runner creates a temporary project and compiles it in batch mode with Unity. The fixture explicitly sets its own C# 10 language version and preprocessor symbol in `Assets/csc.rsp`. A smoke test verifies that same-file, cross-file, cross-assembly, interpolated, constant-prefix, active-conditional, and fully qualified lookups all return the imported shader. The isolated VS Code host opens that same project with other extensions disabled. It checks definitions, references, completion, alias and namespace binding, assembly membership, preprocessor exclusion, an unsaved cross-assembly change, refusal to rewrite a shared constant, and the exact edits for a safe inline-literal rename. Unity then recompiles the saved rename and verifies both edited calls resolve to the renamed asset. Supply `--keep` to retain the project and its Unity logs after a successful run.
