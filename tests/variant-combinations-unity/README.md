# Declared variant combinations in Unity

Run with a graphics-capable Unity editor.

~~~sh
tests/variant-combinations-unity/run.sh /path/to/Unity 6000.7.1f1
~~~

The runner creates a disposable Built-In project. The pass combines two inline choices (none or ENABLED) with three shared-header choices (none, SECOND, or THIRD) from include_with_pragmas. The harness compiles and draws every declared selection and checks that the six center pixels are distinct. Red encodes ENABLED, green encodes SECOND, and blue encodes THIRD. The editor log shows each observed RGB and the count.

This verifies the six selections in the editor for the active graphics API. Player build stripping is outside the test.
