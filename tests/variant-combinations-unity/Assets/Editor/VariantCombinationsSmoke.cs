using System;
using System.Collections.Generic;
using UnityEditor;
using UnityEngine;

public static class VariantCombinationsSmoke
{
    public static void Run()
    {
        try
        {
            const string shaderPath = "Assets/VariantCombinationsSmoke.shader";
            AssetDatabase.ImportAsset(shaderPath,
                ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(shaderPath);
            if (shader == null || shader.name != "Hidden/UnityShaderAda/VariantCombinationsSmoke")
                throw new InvalidOperationException("The variant combinations fixture did not import.");

            var material = new Material(shader);
            var previous = RenderTexture.active;
            var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
            var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
            try
            {
                int pass = material.FindPass("Combinations");
                if (pass != 0)
                    throw new InvalidOperationException("Expected a named Combinations pass at index zero.");

                var observed = new HashSet<Color32>();
                foreach (bool enabled in new[] { false, true })
                {
                    SetKeyword(material, "ENABLED", enabled);
                    foreach (var option in new[] { "", "SECOND", "THIRD" })
                    {
                        SetKeyword(material, "SECOND", option == "SECOND");
                        SetKeyword(material, "THIRD", option == "THIRD");

                        ShaderUtil.CompilePass(material, pass, true);
                        if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                            throw new InvalidOperationException("Shader combination did not compile.");

                        RenderTexture.active = target;
                        GL.Clear(false, true, Color.white);
                        Graphics.Blit(Texture2D.blackTexture, target, material, pass);
                        RenderTexture.active = target;
                        pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
                        Color32 actual = pixel.GetPixel(0, 0);
                        var expected = new Color32(enabled ? (byte)255 : (byte)0,
                            option == "SECOND" ? (byte)255 : (byte)0,
                            option == "THIRD" ? (byte)255 : (byte)0, 255);
                        if (!actual.Equals(expected) || !observed.Add(actual))
                            throw new InvalidOperationException("Unexpected GPU pixel: " + actual + ", expected " + expected);
                        Debug.Log("UNITY_VARIANT_COMBINATION_CASE ENABLED=" + (enabled ? "1" : "0") +
                            " OPTION=" + (option.Length == 0 ? "(none)" : option) +
                            " RGB=" + actual.r + "," + actual.g + "," + actual.b);
                    }
                }
                Debug.Log("UNITY_VARIANT_COMBINATION_COUNT " + observed.Count);
            }
            finally
            {
                RenderTexture.active = previous;
                RenderTexture.ReleaseTemporary(target);
                UnityEngine.Object.DestroyImmediate(pixel);
                UnityEngine.Object.DestroyImmediate(material);
            }

            Debug.Log("UNITY_VARIANT_COMBINATION_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }

    private static void SetKeyword(Material material, string name, bool enabled)
    {
        if (enabled)
            material.EnableKeyword(name);
        else
            material.DisableKeyword(name);
    }
}
