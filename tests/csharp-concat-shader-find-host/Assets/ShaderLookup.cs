using UnityEngine;

public static class ShaderLookup
{
    public static Shader First() => Shader.Find(name: ("Hidden/UnityShaderAda/" + /* name */ @"ConcatBefore"));
    public static Shader Second() => global::UnityEngine.Shader.Find((@"Hidden/UnityShaderAda/") + ("ConcatBefore"));
    public static Shader Dynamic(string prefix) => Shader.Find(prefix + "ConcatBefore");
    public static object Foreign() => ForeignShader.Find("Hidden/UnityShaderAda/" + "ConcatBefore");

    private static class ForeignShader
    {
        public static object Find(string name) => name;
    }
}
