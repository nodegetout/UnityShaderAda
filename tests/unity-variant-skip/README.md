# Unity skip_variants smoke test

Run this fixture with a graphics-capable Unity editor. The runner creates a disposable Built-In project and prints the editor log location.

~~~sh
tests/unity-variant-skip/run.sh /path/to/Unity 6000.7.1f1
~~~

Both passes declare the same local keyword set and share the same fragment implementation. Filtered adds a skip_variants directive for CUT. Retained serves as the control. [Unity shader variant directives](https://docs.unity3d.com/6000.0/Documentation/Manual/SL-MultipleProgramVariants.html)

| Selected keyword | Filtered | Retained |
| --- | --- | --- |
| None | Red | Red |
| KEEP | Green | Green |
| CUT | Record the observed fallback RGBA and reject the CUT implementation's blue RGB | Blue |

The editor verifies compilation for the available selections and samples a cleared target after drawing the requested pass. For the filtered CUT request, the test checks the observed rendering rather than assuming which fallback Unity chooses. A passing result covers GPU behavior in the editor for the active graphics API.
