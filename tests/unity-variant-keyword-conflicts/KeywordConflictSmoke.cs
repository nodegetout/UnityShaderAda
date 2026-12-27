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
                Check(shader, name, "first-second", first, second, null, first, second);
                Check(shader, name, "second-first", first, second, null, second, first);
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
        Color32? expected, params LocalKeyword[] enabled)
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
            if (expected.HasValue && (firstEnabled != (order == "first") || secondEnabled != (order == "second")))
                throw new InvalidOperationException("Unexpected Material keyword state: " + marker);

            bool compiled = false;
            bool compilerError = false;
            string compileFailure = "";
            try
            {
                ShaderUtil.CompilePass(material, pass, true);
                compiled = ShaderUtil.IsPassCompiled(material, pass);
                compilerError = ShaderUtil.ShaderHasError(shader);
            }
            catch (Exception error) when (!expected.HasValue)
            {
                compileFailure = " compileFailure=" + OneLine(error);
            }
            string compileState = " compiled=" + compiled + " shaderError=" + compilerError + compileFailure;

            try
            {
                RenderTexture.active = target;
                GL.Clear(true, true, Color.clear);
                Graphics.Blit(Texture2D.blackTexture, target, material, pass);
                RenderTexture.active = target;
                pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
                Color32 actual = pixel.GetPixel(0, 0);
                string rgba = actual.r + "," + actual.g + "," + actual.b + "," + actual.a;
                Debug.Log(marker + compileState + " RGBA=" + rgba +
                    " FIRST_AFTER=" + (material.IsKeywordEnabled(first) ? "1" : "0") +
                    " SECOND_AFTER=" + (material.IsKeywordEnabled(second) ? "1" : "0"));

                if (expected.HasValue && (!compiled || compilerError || !actual.Equals(expected.Value)))
                    throw new InvalidOperationException("Unexpected baseline compile or pixel for " + marker);
            }
            catch (Exception error) when (!expected.HasValue)
            {
                Debug.Log(marker + compileState + " renderFailure=" + OneLine(error));
            }
        }
        finally
        {
            RenderTexture.active = previous;
            RenderTexture.ReleaseTemporary(target);
            UnityEngine.Object.DestroyImmediate(pixel);
            UnityEngine.Object.DestroyImmediate(material);
        }
    }
    private static string OneLine(Exception error)
    {
        return error.GetType().Name + ": " + error.Message.Replace('\r', ' ').Replace('\n', ' ');
    }
}
