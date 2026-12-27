# Computed includes across ShaderLab Passes

The runner imports one Shader and two project-local headers into a temporary Built-in project. It compiles each named Pass on Metal and reads the center pixel with `ROUTE_SHARED` off and on.

```sh
node tests/unity-computed-pass-owner/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-computed-pass-owner/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-computed-pass-owner/run.cjs /path/to/Unity7 7000.0.0b2
```

| Pass | Keyword off | Keyword on |
| --- | --- | --- |
| `ObjectOwner` | Shared header, red byte 17 | Shared header, red byte 17 |
| `VariantOwner` | Fallback header, red byte 5 | Shared header, red byte 29 |
| `Independent` | Local value, red byte 11 | Local value, red byte 11 |

Each expected pixel has green and alpha at 255 and blue at 0. `ObjectOwner` reaches `SharedOwner.hlsl` through a quoted object macro. `VariantOwner` stringifies the selected path, selecting the same shared header only with the keyword enabled. The fixture asserts real GPU output from the separate Pass-local macro values.
