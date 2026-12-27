# Unity stage-specific shader keywords on Metal

The Built-in fixture uses `multi_compile_local_vertex` and `multi_compile_local_fragment` for separate Material keywords. The vertex stage passes both flags it sees to the fragment stage. The fragment stage adds its own flags. The resulting RGBA values report the four observations independently.

| Channel | Compile-time flag |
| --- | --- |
| R | Vertex sees `VERTEX_FEATURE` |
| G | Vertex sees `FRAGMENT_FEATURE` |
| B | Fragment sees `FRAGMENT_FEATURE` |
| A | Fragment sees `VERTEX_FEATURE` |

The test compiles and renders a fresh Material with neither keyword, each keyword alone, and both together. It requires a Metal device, validates the Material flags, and asserts a transparent black baseline. It logs the other actual readbacks without assuming whether the opposite stage sees the keyword.

```sh
node tests/unity-variant-stage-keywords/run.cjs /path/to/Unity 6000.7.1f1
node tests/unity-variant-stage-keywords/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-variant-stage-keywords/run.cjs /path/to/Unity7 7000.0.0b2
```

The [Unity Manual on stage-specific keyword declarations](https://docs.unity3d.com/2022.3/Documentation/Manual/SL-MultipleProgramVariants.html) describes graphics API differences. This fixture exercises the vertex and fragment split on Metal in the Built-in Editor. Tessellation, other stages and graphics APIs are outside its coverage.
