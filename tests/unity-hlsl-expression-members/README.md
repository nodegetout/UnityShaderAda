# Unity HLSL expression members and indices

The runner generates a separate Shader per case in a temporary Built-in project. Successful cases encode the observed expression value in the red channel. Failures are checked against their actual Shader path, marked probe line and Unity compiler error. The tested ShaderMessage API did not expose a column.

| Expression | Observed Metal behavior |
| --- | --- |
| Swizzle after scalar or vector arithmetic | Legal when the result has the selected lane. Vector addition and multiplication truncate to the smaller tested shape. |
| Row and lane after matrix arithmetic or scalar broadcasting | Legal for the tested shapes. Crossed 2×3 and 3×2 addition reports a type mismatch. |
| Scalar condition with vector branches, including a scalar broadcast branch | Produces a vector result with the expected components. |
| Vector or matrix condition with matching ternary branch shapes | Selects element-wise. Scalar branches broadcast to a vector condition. A bool2 condition with float3 branches reports a dimension mismatch, and a bool3 condition with float2 branches reports a conversion error. Vector and matrix `if` conditions require a scalar. |
| Integer array, struct array, vector, and matrix indexing | Produces the expected element, scalar, or row. The following member or swizzle works for that result. |
| Float index `1.75` on an array, vector or matrix | Accepted and selects index 1. Array index `-0.75` also compiles and selects index 0, confirming truncation toward zero for these cases. |
| Scalar receiver or nonscalar index in the tested indexing cases | Rejected by the compiler. |
| Constant out-of-bounds index on arrays, vectors or matrices | Rejected at the index line. Negative constant array indexing is also rejected. |
| Out-of-range swizzle on arithmetic result or matrix row | Reports invalid subscript `z` at the probe line. |

```sh
node tests/unity-hlsl-expression-members/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-hlsl-expression-members/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-hlsl-expression-members/run.cjs /path/to/Unity7 7000.0.0b2
```

The reusable `fixtures.cjs` exports the case table, Shader generator and shared `ExpressionTypes.hlsl` contents.
