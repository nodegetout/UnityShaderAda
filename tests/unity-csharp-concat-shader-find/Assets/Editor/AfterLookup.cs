using UnityEngine;

internal static class AfterLookup
{
    internal static Shader Find()
    {
        return Shader.Find(name: ("Hidden/UnityShaderAda/" + /* name */ @"ConcatAfter"));
    }
}
