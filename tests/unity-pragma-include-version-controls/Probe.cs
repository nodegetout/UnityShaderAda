using System;
using System.IO;
using System.Reflection;
using UnityEditor;
using UnityEngine;

public static class PragmaIncludeVersionProbe
{
    public static void Run()
    {
        try
        {
            string probe = File.ReadAllText(Path.Combine(Application.dataPath, "..", "ProbeCase.txt")).Trim();
            const string path = "Assets/PragmaIncludeSmoke.shader";
            AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
            if (shader == null || shader.name != "Hidden/UnityShaderAda/PragmaIncludeSmoke")
                throw new InvalidOperationException("Missing shader fixture.");

            bool valid = shader.keywordSpace.FindKeyword("FEATURE_ON").isValid;
            Debug.Log("UNITY_PRAGMA_PROBE_SHADER case=" + probe + " version=" + Application.unityVersion +
                " api=" + SystemInfo.graphicsDeviceType + " localKeywordValid=" + valid +
                " cachingShaderPreprocessor=" + CachingPreprocessor());

            var material = new Material(shader);
            var previous = RenderTexture.active;
            var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
            var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
            try
            {
                string[] expectedPasses = IsSinglePass(probe) ? new[] { "B" } :
                    probe == "reversed" ? new[] { "B", "A" } : new[] { "A", "B" };
                foreach (bool on in new[] { false, true })
                {
                    if (on)
                        material.EnableKeyword("FEATURE_ON");
                    else
                        material.DisableKeyword("FEATURE_ON");

                    for (int i = 0; i < expectedPasses.Length; i++)
                    {
                        string pass = expectedPasses[i];
                        if (material.FindPass(pass) != i)
                            throw new InvalidOperationException("Unexpected pass order for " + pass);

                        bool baseline = pass == "A" || !on;
                        if (baseline)
                        {
                            ShaderUtil.CompilePass(material, i, true);
                            if (!ShaderUtil.IsPassCompiled(material, i) || ShaderUtil.ShaderHasError(shader))
                                throw new InvalidOperationException("Unable to compile baseline " + pass + " FEATURE_ON=" + on);
                        }

                        RenderTexture.active = target;
                        GL.Clear(false, true, Color.black);
                        Graphics.Blit(Texture2D.blackTexture, target, material, i);
                        RenderTexture.active = target;
                        pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
                        Color32 actual = pixel.GetPixel(0, 0);
                        Debug.Log("UNITY_PRAGMA_PROBE_PIXEL case=" + probe + " pass=" + pass + " index=" + i +
                            " requested=" + (on ? "on" : "off") +
                            " materialEnabled=" + material.IsKeywordEnabled("FEATURE_ON") +
                            " RGB=" + actual.r + "," + actual.g + "," + actual.b);

                        if (baseline)
                        {
                            var expected = pass == "A"
                                ? new Color32(255, 0, on ? (byte)255 : (byte)0, 255)
                                : new Color32(0, 255, 0, 255);
                            if (!actual.Equals(expected))
                                throw new InvalidOperationException("Unexpected baseline pixel for " + pass + ": " + actual);
                        }
                    }
                }
            }
            finally
            {
                RenderTexture.active = previous;
                RenderTexture.ReleaseTemporary(target);
                UnityEngine.Object.DestroyImmediate(pixel);
                UnityEngine.Object.DestroyImmediate(material);
            }

            Debug.Log("UNITY_PRAGMA_PROBE_PASS " + Application.unityVersion + " " + probe);
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }

    private static bool IsSinglePass(string probe)
    {
        return probe == "ordinary-only" || probe == "nested-ordinary" || probe == "nested-mixed";
    }

    private static string CachingPreprocessor()
    {
        try
        {
            var setting = typeof(EditorSettings).GetProperty(
                "cachingShaderPreprocessor", BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static);
            return setting?.GetValue(null) is bool enabled ? (enabled ? "true" : "false") : "unavailable";
        }
        catch (Exception exception)
        {
            Debug.Log("UNITY_PRAGMA_PROBE_SETTING_ERROR " + exception.GetType().Name);
            return "unavailable";
        }
    }
}
