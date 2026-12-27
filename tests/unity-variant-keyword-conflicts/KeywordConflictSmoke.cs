using System;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class KeywordConflictSmoke
{
    private static readonly string[] PassNames = { "FirstOrder", "SecondOrder" };

    public static void Run()
    {
        try
        {
            if (GraphicsSettings.currentRenderPipeline != null)
                throw new InvalidOperationException("The keyword conflict fixture requires the Built-in Render Pipeline.");
            const string path = "Assets/KeywordConflicts.shader";
            AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
            if (shader == null || shader.name != "Hidden/UnityShaderAda/KeywordConflicts" ||
                !shader.isSupported || ShaderUtil.ShaderHasError(shader))
                throw new InvalidOperationException("The keyword conflict Shader did not import successfully.");

            var first = shader.keywordSpace.FindKeyword("FIRST");
            var second = shader.keywordSpace.FindKeyword("SECOND");
            if (!first.isValid || !second.isValid)
                throw new InvalidOperationException("The FIRST and SECOND local keywords did not import.");
            Debug.Log("UNITY_KEYWORD_CONFLICT_DEVICE " + SystemInfo.graphicsDeviceType);

            foreach (string name in PassNames)
            {
                Check(shader, name, "none", first, second, new Color32(0, 0, 255, 255));
                Check(shader, name, "first", first, second, new Color32(255, 0, 0, 255), first);
                Check(shader, name, "second", first, second, new Color32(0, 255, 0, 255), second);
                var expectedConflict = name == "FirstOrder" ? new Color32(255, 0, 0, 255) : new Color32(0, 255, 0, 255);
                Check(shader, name, "first-second", first, second, expectedConflict, first, second);
                Check(shader, name, "second-first", first, second, expectedConflict, second, first);
            }

            Debug.Log("UNITY_KEYWORD_CONFLICT_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }

    private static void Check(Shader shader, string passName, string order, LocalKeyword first, LocalKeyword second,
        Color32 expected, params LocalKeyword[] enabled)
    {
        var material = new Material(shader);
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        var previous = RenderTexture.active;
        try
        {
            int pass = material.FindPass(passName);
            if (pass != Array.IndexOf(PassNames, passName))
                throw new InvalidOperationException("Unexpected Pass index for " + passName);

            material.DisableKeyword(first);
            material.DisableKeyword(second);
            foreach (var keyword in enabled)
                material.EnableKeyword(keyword);

            bool firstEnabled = material.IsKeywordEnabled(first);
            bool secondEnabled = material.IsKeywordEnabled(second);
            string flags = " FIRST=" + (firstEnabled ? "1" : "0") + " SECOND=" + (secondEnabled ? "1" : "0");
            string marker = "UNITY_KEYWORD_CONFLICT_CASE " + passName + " " + order + flags;
            bool expectedFirst = Array.IndexOf(enabled, first) >= 0;
            bool expectedSecond = Array.IndexOf(enabled, second) >= 0;
            if (firstEnabled != expectedFirst || secondEnabled != expectedSecond)
                throw new InvalidOperationException("Unexpected Material keyword state: " + marker);

            ShaderUtil.CompilePass(material, pass, true);
            bool compiled = ShaderUtil.IsPassCompiled(material, pass);
            bool compilerError = ShaderUtil.ShaderHasError(shader);
            RenderTexture.active = target;
            GL.Clear(true, true, Color.clear);
            Graphics.Blit(Texture2D.blackTexture, target, material, pass);
            RenderTexture.active = target;
            pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
            Color32 actual = pixel.GetPixel(0, 0);
            string rgba = actual.r + "," + actual.g + "," + actual.b + "," + actual.a;
            bool firstAfter = material.IsKeywordEnabled(first);
            bool secondAfter = material.IsKeywordEnabled(second);
            Debug.Log(marker + " compiled=" + compiled + " shaderError=" + compilerError + " RGBA=" + rgba +
                " FIRST_AFTER=" + (firstAfter ? "1" : "0") + " SECOND_AFTER=" + (secondAfter ? "1" : "0"));

            if (!compiled || compilerError || !actual.Equals(expected) ||
                firstAfter != expectedFirst || secondAfter != expectedSecond)
                throw new InvalidOperationException("Unexpected compile, pixel or keyword state for " + marker);
        }
        finally
        {
            RenderTexture.active = previous;
            RenderTexture.ReleaseTemporary(target);
            UnityEngine.Object.DestroyImmediate(pixel);
            UnityEngine.Object.DestroyImmediate(material);
        }
    }
}
