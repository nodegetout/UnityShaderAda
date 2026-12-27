# Unity pragma-aware computed includes

The runner generates eight one-Pass shaders in a temporary Built-in project and renders on Metal. The red channel records `SHADER_TARGET`, green records a header-defined macro, and blue shows whether the header-declared local keyword is active. The runner asserts the presence of the keyword and renders both variants when available.

```sh
node tests/unity-macro-pragma-include/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-macro-pragma-include/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-macro-pragma-include/run.cjs /path/to/Unity7 7000.0.0b2
```

The no-include control reads `30,0,0,255`. All three Editors import the project-local header and forward its `target 4.5` and `multi_compile_local` directives through `#include_with_pragmas`. Literal quotes, a quoted object macro, and a stringifying function macro each read `45,255,0,255` with the keyword off and `45,255,255,255` with it on.

Ordinary `#include` with a literal or macro-produced path also imports the project-local header in all three versions. This covers quotes and angle brackets. Unity 2022.3 forwards both pragmas in these ordinary-include probes. 6.7 and 7 Beta read `30,255,0,255` and report no local keyword. No tested profile emitted a compiler error.

Run the VS Code extension host fixture from the repository root.

```sh
npm run compile
node tests/macro-pragma-include-host/run.cjs
ADA_UNITY_VERSION=2022.3.62f3 node tests/macro-pragma-include-host/run.cjs
ADA_UNITY_VERSION=7000.0.0b2 node tests/macro-pragma-include-host/run.cjs
```

Set `ADA_EXTENSION_ROOT` to the installation directory to test a VSIX.
