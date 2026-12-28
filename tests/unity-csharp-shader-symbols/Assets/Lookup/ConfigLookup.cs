#if UNITY_EDITOR
using Api = UnityEngine.Shader;
#else
using Api = ForeignApi.Shader;
#endif

internal static class ConfigLookup
{
    internal static object Find() => Api.Find("Hidden/UnityShaderAda/ConfigTarget");
}
