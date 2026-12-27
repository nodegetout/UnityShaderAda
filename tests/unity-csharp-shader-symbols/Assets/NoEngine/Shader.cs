namespace UnityEngine
{
    public static class Shader
    {
        public static string Find(string name) => name;
    }
}

public static class ShaderWithoutUnity
{
    public static string Lookup() => global::UnityEngine.Shader.Find("Hidden/UnityShaderAda/SymbolTarget");
}
