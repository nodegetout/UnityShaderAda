using System;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class StageKeywordsSmoke
{
    public static void Run()
    {
        try
        {
            if (GraphicsSettings.currentRenderPipeline != null || SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal)
                throw new InvalidOperationException("This stage keyword observation requires Built-in and Metal.");

            const string path = "Assets/StageKeywords.shader";
            AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
            if (shader == null || shader.name != "Hidden/UnityShaderAda/StageKeywords" ||
                !shader.isSupported || ShaderUtil.ShaderHasError(shader))
                throw new InvalidOperationException("The stage keyword Shader did not import successfully.");

            var vertex = shader.keywordSpace.FindKeyword("VERTEX_FEATURE");
            var fragment = shader.keywordSpace.FindKeyword("FRAGMENT_FEATURE");
            if (!vertex.isValid || !fragment.isValid)
                throw new InvalidOperationException("Expected both stage-specific local keyword definitions.");

            Debug.Log("UNITY_STAGE_KEYWORDS_DEVICE " + Application.unityVersion + " " + SystemInfo.graphicsDeviceType);
            Check(shader, vertex, fragment, false, false, "none");
            Check(shader, vertex, fragment, true, false, "vertex");
            Check(shader, vertex, fragment, false, true, "fragment");
            Check(shader, vertex, fragment, true, true, "both");

            Debug.Log("UNITY_STAGE_KEYWORDS_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }

    private static void Check(Shader shader, LocalKeyword vertex, LocalKeyword fragment,
        bool enableVertex, bool enableFragment, string label)
    {
        var material = new Material(shader);
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        var previous = RenderTexture.active;
        try
        {
            int pass = material.FindPass("StageKeywords");
            if (pass != 0)
                throw new InvalidOperationException("Expected StageKeywords to be the first Pass.");
            if (enableVertex) material.EnableKeyword(vertex);
            if (enableFragment) material.EnableKeyword(fragment);
            bool vertexEnabled = material.IsKeywordEnabled(vertex);
            bool fragmentEnabled = material.IsKeywordEnabled(fragment);
            if (vertexEnabled != enableVertex || fragmentEnabled != enableFragment)
                throw new InvalidOperationException("Unexpected material keyword state for " + label);

            ShaderUtil.CompilePass(material, pass, true);
            if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                throw new InvalidOperationException("StageKeywords failed to compile for " + label);

            RenderTexture.active = target;
            GL.Clear(true, true, Color.magenta);
            Graphics.Blit(Texture2D.blackTexture, target, material, pass);
            RenderTexture.active = target;
            pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
            Color32 actual = pixel.GetPixel(0, 0);
            if (!IsFlag(actual.r) || !IsFlag(actual.g) || !IsFlag(actual.b) || !IsFlag(actual.a))
                throw new InvalidOperationException("Expected four binary channels for " + label + ": " + actual);
            if (label == "none" && !actual.Equals(new Color32(0, 0, 0, 0)))
                throw new InvalidOperationException("The none variant must render with all flags clear: " + actual);

            Debug.Log("UNITY_STAGE_KEYWORDS_CASE " + label + " MaterialV=" + (vertexEnabled ? "1" : "0") +
                " MaterialF=" + (fragmentEnabled ? "1" : "0") + " RGBA=" +
                actual.r + "," + actual.g + "," + actual.b + "," + actual.a +
                " seen=vertV:" + actual.r / 255 + ",vertF:" + actual.g / 255 +
                ",fragF:" + actual.b / 255 + ",fragV:" + actual.a / 255);
        }
        finally
        {
            RenderTexture.active = previous;
            RenderTexture.ReleaseTemporary(target);
            UnityEngine.Object.DestroyImmediate(pixel);
            UnityEngine.Object.DestroyImmediate(material);
        }
    }

    private static bool IsFlag(byte channel)
    {
        return channel == 0 || channel == 255;
    }
}
