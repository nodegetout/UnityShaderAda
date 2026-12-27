using UnityEngine;

internal static class BeforeLookup
{
    internal static Shader Find()
    {
        return Shader.Find(name: ("Hidden/UnityShaderAda/" + /* name */ @"ConcatBefore"));
    }
}
