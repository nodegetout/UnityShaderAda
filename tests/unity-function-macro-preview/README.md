# Unity function-like macros in preprocessor conditions

The runner creates a temporary Built-in project and requires Metal. The Shader and the Compute asset both include `FunctionPredicates.hlsl`. The test checks direct calls to `AT_LEAST(value, limit)`, a nested wrapper invoked through the object-like alias `CHECK_ALIAS`, the zero-argument call `LIMIT()`, and bare `#if AT_LEAST`. Bare use takes the false branch.

```sh
node tests/unity-function-macro-preview/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-function-macro-preview/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-function-macro-preview/run.cjs /path/to/Unity7 7000.0.0b2
```

| Profile | Expected GPU readback |
| --- | --- |
| Shader, `MACRO_FEATURE` off | RGBA `11,255,0,255` |
| Shader, `MACRO_FEATURE` on | RGBA `31,255,0,255` |
| Compute `LowLevel` (`LEVEL=2`) | `11` |
| Compute `HighLevel` (`LEVEL=3`) | `31` |

Run the companion VS Code host scenario from the repository root. To exercise an installed VSIX, set `ADA_EXTENSION_ROOT` to its installation directory.

```sh
npm run compile
node tests/function-macro-preview-host/run.cjs
```

The runner retains the temporary project and Editor log when a check fails. The fixture uses fixed-arity integer expressions and ordinary project-local includes.
