# Unity Surface Shader pragma entries

The fixture uses `#pragma surface Paint Lambert vertex:Adjust finalcolor:Tint` in a temporary Built-in project. In Unity 2022.3 and 6.7 the runner requires Unity to generate and synchronously compile a Pass. It derives three separate assets by misspelling one pragma symbol at a time and requires compiler diagnostics for the missing main, vertex, and final-color functions.

For Unity 7 Beta the runner imports only the correctly spelled fixture and requires the platform-level `Surface shaders are no longer supported` compiler diagnostic.

```sh
npm run compile
node tests/shader-pragma-entries-host/run.cjs
node tests/unity-shader-pragma-entries/run.cjs /path/to/Unity 6000.7.1f1
node tests/unity-shader-pragma-entries/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-shader-pragma-entries/run.cjs /path/to/Unity7 7000.0.0b2
```

The runner prints diagnostic file, line, platform, and compiler message. This fixture verifies Unity import and compilation. The VS Code host uses separate editor diagnostics fixtures.

## Observed compiler results

| Editor | Correctly spelled pragma | Misspelled pragma entries |
| --- | --- | --- |
| `2022.3.62f3` | Four generated passes, first Pass compiled | Compiler identified the missing main, vertex, and final-color names |
| `6000.7.1f1` | Four generated passes, first Pass compiled | Compiler identified the missing main, vertex, and final-color names |
| `7000.0.0b2` | No Pass compiled. Compiler reported `Surface shaders are no longer supported` alongside other diagnostics. | Legacy entry-name cases skipped |
