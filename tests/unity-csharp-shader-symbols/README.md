# C# Shader.Find symbol binding

UnityShaderAda uses Roslyn for C# shader names when Unity has produced Bee or MSBuild compilation inputs and a local .NET 8 or newer SDK is available. It uses the SDK bundled with a recognized Unity Editor installation when available, with the system SDK as a fallback. The original literal and literal-concatenation workflow is available for projects without recognized compilation inputs or a usable SDK. No additional VS Code extension is required.

Open and compile the Unity project once to populate its Editor build inputs under `Library/Bee` or `Library/MSBuild/ProjectData`. To include Player-specific calls, compile Player scripts for each relevant target and configuration before renaming. UnityShaderAda reads the latest available Bee graphs or Unity’s materialized MSBuild project data for the Editor and Player. It overlays open source edits on each graph’s source list, assembly references, language version, and preprocessor symbols. Regenerate the inputs in Unity after changing assembly definitions, the build target, or compiler options.

Roslyn resolves the actual `UnityEngine.Shader.Find(string)` symbol and evaluates its argument as a C# constant. Supported arguments include local and field constants, references across files or assemblies, string concatenation, and constant interpolation when the assembly’s language version supports it. F12 works from the argument of a bound call. Find References lists one entry per call for the selected shader. Completion within a regular or verbatim string literal accounts for constant strings around that literal.

Rename edits literal fragments in place and replaces a computed argument with the renamed shader’s string at the call site. This preserves shared constant declarations and other consumers. A call must bind to the same Unity method and shader name in every available context where its source is active. Rename stops when affected call sites are generated, read-only, or contain directives or comments that a computed-argument replacement would remove. Player-only and Editor-only calls can be edited independently when the other context excludes their source span.

The analysis is limited to source listed in the compilation inputs and the available metadata references. Materialized generated sources listed in a graph participate in references and can block rename. Runtime values, assemblies excluded from all available graphs, configurations Unity has yet to compile, and source-generator output missing from compiler inputs require separate verification. Roslyn reads the existing compilation inputs as data.

## Reproduce

```sh
npm run compile
node tests/unity-csharp-shader-symbols/run.cjs /path/to/Unity 6000.7.1f1 --host
```

The runner creates a temporary project, compiles it in Unity’s batch mode, and emits macOS standalone Player script inputs. Bee projects emit development and release inputs so the host can verify references unique to each configuration. The fixture sets C# 10 and its own preprocessor symbol in `Assets/csc.rsp`. On Unity 7 the host fixture also uses copies of project assembly references outside the MSBuild bin directory, mirroring Unity’s shared cache. The isolated VS Code host checks definitions, references, completion, alias and namespace binding, assembly membership, preprocessor exclusion, an unsaved cross-assembly change, and exact edits for computed and literal argument renames. It also verifies that a Player-only branch is included and that generated files, read-only call sites, and context-dependent bindings block rename. Unity then recompiles the saved edits in both contexts and verifies that Editor calls resolve to the imported shaders and the shared constant retains its original value. Supply `--keep` to retain the project and its Unity logs after a successful run.
