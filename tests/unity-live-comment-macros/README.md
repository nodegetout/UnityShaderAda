# Live Testing comment macros on Unity Metal

The runner copies the three checked-in assets byte-for-byte into a temporary Built-in project. It compiles and draws both Shader Passes and dispatches both Compute kernels. It then inserts equivalent preprocessor definitions after the comments in a second temporary copy, reimports those assets, and repeats the readbacks. The inserted lines preserve the comment markers and all other source bytes. The shared header supplies `ADA_LEVEL=1` only when the owning program has not defined it. Each Compute kernel keeps its own pragma macro.

| Case | Original source | Equivalent definitions |
| --- | --- | --- |
| `LiveA` red byte | 7 | 23 |
| `LiveB` red byte | 11 | 17 |
| `LiveKernelA` buffer | 37 | 53 |
| `LiveKernelB` buffer | 47 | 63 |

Both Shader pixels have green and alpha 255 and blue 0. The Unity run checks the original compiler behavior and the equivalent preprocessing inputs. VS Code behavior is exercised by the independent host test.

```sh
node tests/unity-live-comment-macros/run.cjs /path/to/Unity2022 2022.3.62f3 -noUpm
node tests/unity-live-comment-macros/run.cjs /path/to/Unity67 6000.7.1f1
node tests/unity-live-comment-macros/run.cjs /path/to/Unity7 7000.0.0b2
```

Set `ADA_LIVE_COMMENT_MACROS_FIXTURE` to the directory containing the three restored source files exported by the VS Code host test. Before starting Unity the runner checks that each exported asset is byte-identical to its checked-in baseline, then uses the exported bytes for both runs. The export directory is read only.
