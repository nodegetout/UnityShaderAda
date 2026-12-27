# Unity HLSL namespace binding

The runner creates a temporary Built-in project and reads back a Shader pixel and a Compute buffer on Metal. Both consumers reach the same project-local include using qualified names.

The include declares `First::Shade` and `Second::Shade` with distinct values, and declares incompatible `Payload` fields in `First`, `Second` and `First::Nested`. A reopened `First` binds an unqualified read to `First::Shade` in one function and to its own local `Shade` in a different function. The Shader must render RGBA `56,255,0,255` and the Compute kernel must write `59`.

```sh
node tests/unity-hlsl-namespace-binding/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-hlsl-namespace-binding/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-hlsl-namespace-binding/run.cjs /path/to/Unity7 7000.0.0b2
```

To recompile actual VS Code rename output, set `ADA_HLSL_NAMESPACE_FIXTURE` to the flat `ADA_HLSL_NAMESPACE_OUTPUT` export. The runner asserts the two exact renames `First::Shade → First::RenamedShade` and `First::Payload → First::RenamedPayload`, including the reopened unqualified namespace reference. The shadow, other namespaces, nested type and unrelated source bytes are checked against the original fixture. Unity reads temporary copies.
