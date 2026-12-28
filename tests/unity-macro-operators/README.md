# Unity macro operators on Metal

One temporary Built-in Shader per case compiles a named Pass. It renders green when its preprocessing check succeeds or red when the check takes the false branch. The runner asserts the center pixel. Each command requires Metal.

```sh
node tests/unity-macro-operators/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-macro-operators/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-macro-operators/run.cjs /path/to/Unity7 7000.0.0b2
```

Run the paste assets alone with `ADA_MACRO_OPERATORS_GROUP=paste`, or the computed include assets alone with `ADA_MACRO_OPERATORS_GROUP=include`.

All three listed Editor versions produced the same readbacks.

- Direct `RAW_CAT(BASE, _flag)` resolves to `expanded_flag` with value 22. The comparison against literal-paste `BASE_flag` with value 11 takes the false branch. The two-stage wrapper also resolves to 22.
- A macro in the right operand expands before joining. A pasted predicate name is rescanned and invoked. Multi-token operands `1 + 2` and `0 * 2` join into `1 + 20 * 2`, yielding 41. An empty left or right argument preserves the nonempty side in the tested wrapper.
- Ordinary quoted include, an object macro expanding to a quoted relative path, and direct stringification of a relative path all read the expected header. Direct stringification of `AliasSource.hlsl` preserves the literal filename and selects the red header. A two-stage stringification wrapper expands `AliasSource` to `Other` and selects the green header.

The paste group also dispatches `LiteralProfile` and `ExpandedProfile` kernels with distinct `BASE` pragma values. Both the direct paste and the wrapper must select the same branch for each kernel. The GPU buffer reads `11` and `22`, respectively. The include observations apply to project-local headers in Built-in graphics programs.

The VS Code host scenario verifies token pasting, keyword and graphics API changes, and navigation in shared Pass contexts. Run from the repository root. Set `ADA_EXTENSION_ROOT` to exercise an installed VSIX.

```sh
npm run compile
node tests/macro-operators-host/run.cjs
```

## Computed include regression

Set `ADA_MACRO_OPERATORS_GROUP=include` on any command above to run the include cases in isolation. The Compute shader selects different headers using definitions supplied by its two kernel pragmas. `QuotedProfile` reads `17` through an object macro expanding to a quoted relative path. `StringifiedProfile` reads `29` through a forwarding stringifier that expands the filename stem before quoting it.

Two separate graphics cases read the same `Preview Folder/Spaced Header.hlsl` fixture through a literal include and through `STRINGIFY(Preview Folder/Spaced Header.hlsl)`. Both render RGBA `0,255,0,255`. The runner logs the two Compute values and both graphics pixels.

Run the editor scenario for computed ordinary includes, function definitions and completion, keyword selection, and Compute kernel selection.

```sh
npm run compile
node tests/computed-include-host/run.cjs
ADA_UNITY_VERSION=2022.3.62f3 node tests/computed-include-host/run.cjs
ADA_UNITY_VERSION=7000.0.0b2 node tests/computed-include-host/run.cjs
```

## Variadic definitions on Metal

Run the negative matrix on an Editor with Built-in and Metal.

```sh
ADA_MACRO_OPERATORS_GROUP=variadic node tests/unity-macro-operators/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
ADA_MACRO_OPERATORS_GROUP=variadic node tests/unity-macro-operators/run.cjs /path/to/Unity67 6000.7.1f1
ADA_MACRO_OPERATORS_GROUP=variadic node tests/unity-macro-operators/run.cjs /path/to/Unity7 7000.0.0b2
```

All three Editors reported `Variadic macros are not supported.` for `#define M(first, ...)` in both ShaderLab program types and Compute. ShaderLab `CGPROGRAM` and Compute also reported that error for `#define M(...)`. The two ShaderLab controls rendered green. Unity reported `Expected ',' between macro parameter names.` for the GNU spelling `#define M(values...)`.

The nested calls, empty tails, stringification, token pasting, `__VA_OPT__`, and GNU comma cases all failed at the variadic definition. These results cover the Built-in pipeline on Metal.

The expression controls verify `CAT(1., 5f)` in an HLSL fragment expression by reading back the color for 1.5. The separate nested conditional macro in `#if` was rejected with `Invalid conditional expression: unexpected '?'.` on all three Editors.

## Shader precision models on Unity 6.7 Metal

Pass each model to the precision fixture. The runner uses temporary Built-in
projects and reimports each asset after setting the player setting.

```sh
ADA_MACRO_OPERATORS_GROUP=precision ADA_SHADER_PRECISION_MODEL=PlatformDefault node tests/unity-macro-operators/run.cjs /path/to/Unity67 6000.7.1f1
ADA_MACRO_OPERATORS_GROUP=precision ADA_SHADER_PRECISION_MODEL=Unified node tests/unity-macro-operators/run.cjs /path/to/Unity67 6000.7.1f1
```

| Fixture | PlatformDefault | Unified |
| --- | --- | --- |
| `shaderPrecisionModel` in ProjectSettings.asset | `0` | `1` |
| `UNITY_UNIFIED_SHADER_PRECISION_MODEL` in ShaderLab and Compute | Undefined | Defined |
| ShaderLab overload pairs that report a redefinition | `half` and `float`, `fixed` and `float`, `fixed` and `half` | `half` and `min16float`, `fixed` and `half` |
| ShaderLab `Choose(float)` vs `Choose(min16float)` when called with `half` or `fixed` | `float` | `min16float` |
| Compute overload pairs that both compile and dispatch | `half` and `float`, `half` and `min16float` | `half` and `float`, `half` and `min16float` |
| Compute `Choose(float)` vs `Choose(min16float)` when called with `half` | `float` | `float` |

The ShaderLab cases use `CGPROGRAM` with the Built-in `UnityCG.cginc` header. The standalone Compute cases use no includes.


The same precision matrix includes bare `HLSLPROGRAM` passes without Unity
headers and a standalone Compute constructor control. Under both settings,
bare HLSL retains `half` overloads distinct from `float` and `min16float`. A
`half` argument selects `float` when those are the only alternatives. Bare
HLSL rejects legacy `fixed`. The macro still takes its configured value.
