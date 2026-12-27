using EngineShader = UnityEngine.Shader;

namespace Ada.Scoped
{
    public static class RenameLookup
    {
        public static EngineShader Literal() => EngineShader.Find(@"Hidden/UnityShaderAda/" + /* keep */ "RenameTarget");
        public static object Shadow() => Shader.Find("Hidden/UnityShaderAda/RenameTarget");
    }
}

namespace Ada.StaticImport
{
    using static UnityEngine.Shader;

    public static class RenameLookup
    {
        public static UnityEngine.Shader Literal() => Find("Hidden/UnityShaderAda/RenameTarget");
    }
}
