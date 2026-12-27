# Unity Compute import and deferred compiler messages

This test creates a temporary project and probes only the public Unity APIs. It never dispatches a kernel. The tested editor device is Metal.

```sh
node tests/unity-compute-import-api/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-compute-import-api/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-compute-import-api/run.cjs /path/to/Unity7 7000.0.0b2
```

All three versions load assets containing a bad sibling, a missing kernel implementation or a malformed pragma. Forced synchronous import and `GetComputeShaderMessages` report the malformed pragma immediately. An undefined identifier enabled only by a kernel pragma macro and a missing kernel implementation both remain unreported after import, `HasKernel`, and `FindKernel`.

The public `ComputeShader.IsSupported(index)` forces deferred compilation of that kernel in these runs. It returns true for the valid sibling and false for the broken kernel. `GetKernelThreadGroupSizes(index)` also forces compilation and throws for the broken kernel. The valid sibling retains its known group sizes after the other kernel fails. No public `ShaderUtil` per-kernel compile method appeared in the inspected API.

Compiler messages stay with the asset. The included identifier error points to `Assets/ProbeBranch.hlsl:3` and ends with `at kernel Bad`. The absent implementation reports an empty file and line zero and ends with `at kernel Missing`. Both messages have empty `messageDetails`.

| Malformed pragma at import | Location and good sibling |
| --- | --- |
| Unity 2022.3 | Empty file, line 0. The valid sibling remains listed and reports its group size. |
| Unity 6.7 | Empty file, line 1. The valid sibling is absent from the kernel inventory. |
| Unity 7 Beta | Source asset path, line 1. The valid sibling is absent from the kernel inventory. |
