using EngineShader = UnityEngine.Shader;
using Values = Ada.Names.ShaderNames;

namespace Ada
{
    public static partial class ShaderLookup
    {
        private const string SameFile = "Hidden/UnityShaderAda/" + "SymbolTarget";
        public static EngineShader Local() => EngineShader.Find(SameFile);
        public static EngineShader CrossFile() => EngineShader.Find(OtherPart);
        public static EngineShader CrossAssembly() => global::UnityEngine.Shader.Find(Values.Shared);
        public static EngineShader Interpolation() => EngineShader.Find($"{Values.Prefix}{Values.Suffix}");
        public static EngineShader Literal() => EngineShader.Find(name: (Values.Prefix + "SymbolTarget"));
#if !UNITY_EDITOR
        public static EngineShader PlayerOnly() => EngineShader.Find(Values.Shared);
#if !UNITY_7000_0_OR_NEWER
#if DEVELOPMENT_BUILD
        public static EngineShader DevelopmentOnly() => EngineShader.Find(Values.Shared);
#else
        public static EngineShader ReleaseOnly() => EngineShader.Find(Values.Shared);
#endif
#endif
#endif
        public static EngineShader Dynamic(string suffix) => EngineShader.Find(Values.Prefix + suffix);
        public static string SharedNonShaderUse() => Values.Shared;
        public static object Foreign() => ForeignApi.Shader.Find("Hidden/UnityShaderAda/SymbolTarget");

#if ADA_ACTIVE_SHADER_LOOKUP
        public static EngineShader ActiveBranch() => EngineShader.Find(Values.Shared);
#else
        public static EngineShader InactiveBranch() => EngineShader.Find("Hidden/UnityShaderAda/SymbolTarget");
#endif
    }
}

namespace Ada.Scoped
{
    using UnityEngine;

    public static class Shader
    {
        public static string Find(string name) => name;
    }

    public static class Lookup
    {
        public static object Shadow() => Shader.Find("Hidden/UnityShaderAda/SymbolTarget");
        public static global::UnityEngine.Shader Qualified() => global::UnityEngine.Shader.Find(Ada.Names.ShaderNames.Shared);
    }
}
