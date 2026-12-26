using UnityEngine;

public static class ShaderLookup
{
    public static Shader Resolve()
    {
        return Shader.Find("Hidden/UnityShaderAda/NameSource");
    }
}
