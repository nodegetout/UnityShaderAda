# Unity HLSL compound overload arguments

The ShaderLab fragment and Compute kernel call `Scope::Build` with the same arguments and access fields unique to the selected return struct. The ordinary `float2` variable is the control. The other arguments cover vector addition with truncation, a conditional with scalar broadcasting, vector indexing, array indexing, and a field on an indexed struct. Their results sum to `143` in the ShaderLab red channel and the Compute buffer.

```sh
node tests/unity-hlsl-compound-overloads/run.cjs /path/to/Unity 6000.7.1f1
```

The runner launches an isolated Built-in project on Metal. `fixtures.cjs` exports the same four fixture files for editor feature tests. See the [Rider expression acceptance notes](../../docs/rider-expression-acceptance.md) for the original comparison.
