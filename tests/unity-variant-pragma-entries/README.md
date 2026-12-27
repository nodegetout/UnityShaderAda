# Unity conditional pragma entries

The runner derives four Shader assets from one fixture by changing a fixed local macro. The valid profile gets its fragment entry from `#include_with_pragmas` and renders green. Two profiles activate a missing vertex entry in the root or a missing fragment entry in the pragma-aware include. A fourth profile loads the same bad fragment pragma through a regular `#include` and records whether Unity honors it.

The Compute fixture uses a per-kernel pragma definition to write `17`. Its negative copy replaces the kernel name at the pragma and requests that kernel before checking the compiler messages. In the tested Editors, importing the negative Compute Shader alone did not emit the missing-kernel compiler diagnostic in the 6.7 probe.

```sh
npm run compile
node tests/variant-pragma-entries-host/run.cjs
ADA_PRAGMA_ENTRY_UNITY_VERSION=2022.3.62f3 node tests/variant-pragma-entries-host/run.cjs
node tests/unity-variant-pragma-entries/run.cjs /path/to/Unity 6000.7.1f1
node tests/unity-variant-pragma-entries/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-variant-pragma-entries/run.cjs /path/to/Unity7 7000.0.0b2
```

## Observed Built-in Metal results

| Editor | Valid pragma-aware include | Ordinary include of bad fragment pragma |
| --- | --- | --- |
| `2022.3.62f3` | Green `[0, 255, 0, 255]` | Honored, compiler reported `MissingFragment` |
| `6000.7.1f1` | Green `[0, 255, 0, 255]` | Ignored, compiler warned that both stages must be present |
| `7000.0.0b2` | Green `[0, 255, 0, 255]` | Ignored, compiler warned that both stages must be present |

All three explicitly reported `MissingVertex`, `MissingFragment`, and `MissingKernel` in their selected negative profiles. The 2022.3 ordinary-include result differs from the documented rule for Unity-specific pragmas in ordinary includes. This observation applies to the tested project and Editor. [Unity Manual](https://docs.unity3d.com/2022.3/Documentation/Manual/SL-PragmaDirectives.html)
