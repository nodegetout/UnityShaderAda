# Unity HLSL compound overload arguments

The ShaderLab fragment and Compute kernel call `Scope::Build` with the same arguments and access fields unique to the selected return struct. The ordinary `float2` variable is the control. The other arguments cover vector addition with truncation, a conditional with scalar broadcasting, vector indexing, array indexing, and a field on an indexed struct. Their results sum to `143` in the ShaderLab red channel and the Compute buffer.

```sh
node tests/unity-hlsl-compound-overloads/run.cjs /path/to/Unity 6000.7.1f1
npm run compile
node tests/hlsl-compound-overloads-host/run.cjs
```

Native readback passed on Metal in temporary Built-in projects with Unity 2022.3.62f3, 6000.7.1f1, and 7000.0.0b2. `fixtures.cjs` exports the same four fixture files for the isolated VS Code host. The host checks signatures, hover, definitions, references, and exact rename edits. Set `ADA_EXTENSION_ROOT` to the `extension` directory of an extracted VSIX to test the packaged build. See the [Rider expression acceptance notes](../../docs/rider-expression-acceptance.md) for the comparison.
