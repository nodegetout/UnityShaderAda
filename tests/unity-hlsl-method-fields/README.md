# HLSL struct method fields

`MethodFields.shader` imports the shared `MethodFields.hlsl` header in both passes. Its methods read fields implicitly, and its passes read and write the same field explicitly. The method parameter and nested block declaration named `tone` shadow the field in their respective scopes.

Run from the repository root with the installed Unity executable and its version.

```sh
node tests/unity-hlsl-method-fields/run.cjs /path/to/Unity 6000.7.1f1
node tests/unity-hlsl-method-fields/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
ADA_METHOD_FIELDS_FIXTURE=/path/to/saved-output node tests/unity-hlsl-method-fields/run.cjs /path/to/Unity 6000.7.1f1
```

The optional saved-output directory must contain `MethodFields.shader` and `MethodFields.hlsl` with the expected eight `renamedTone` edits and the shadowed names intact. The runner reads those files, verifies their exact contents, and stages them in a new project. It imports the shader and synchronously compiles `MethodA` and `MethodB`.
