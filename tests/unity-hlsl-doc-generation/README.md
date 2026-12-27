# Generated HLSL documentation in Unity

The runner copies the host fixture into a temporary Built-in project, compiles the Metal Pass, and draws a triangle. The pixel must be RGBA `64,255,0,255`.

```sh
node tests/unity-hlsl-doc-generation/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-hlsl-doc-generation/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-hlsl-doc-generation/run.cjs /path/to/Unity7 7000.0.0b2
```

For VS Code output acceptance, use `ADA_HLSL_DOC_OUTPUT` with the host test and pass the resulting directory as `ADA_HLSL_DOC_FIXTURE` to this runner. It requires an unchanged `GeneratedDocs.shader` and exact placeholder text in the `GeneratedDocs.hlsl` function XML, struct-field Doxygen, and global XML templates. The inline slash typed by the host becomes part of the existing line comment. Unity compiles temporary copies of the exported bytes, and the export directory is read only.
