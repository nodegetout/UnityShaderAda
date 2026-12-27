using System;
using UnityEditor;
using UnityEngine;

public static class BranchLensSmoke
{
    public static void Run()
    {
        try
        {
            VerifyShader();
            Debug.Log("UNITY_BRANCH_LENS_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }

    private static void VerifyShader()
    {
        const string path = "Assets/VariantBranchLens.shader";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null || shader.name != "Hidden/UnityShaderAda/VariantBranchLens" ||
            !shader.isSupported || ShaderUtil.ShaderHasError(shader))
            throw new InvalidOperationException("The branch lens Shader failed to import.");

        var material = new Material(shader);
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        var previous = RenderTexture.active;
        try
        {
            if (material.FindPass("LensA") != 0 || material.FindPass("LensB") != 1)
                throw new InvalidOperationException("Expected named passes LensA and LensB in source order.");

            var alt = shader.keywordSpace.FindKeyword("FEATURE_ON");
            if (!alt.isValid)
                throw new InvalidOperationException("The FEATURE_ON local keyword did not import.");
            // Each row is a Pass (LensA, LensB). Columns are FEATURE_ON off and on.
            var expectedPixels = new Color32[,] {
                { new Color32(0, 0, 255, 255), new Color32(255, 255, 0, 255) },
                { new Color32(255, 0, 255, 255), new Color32(0, 255, 255, 255) },
            };
            for (int pass = 0; pass < 2; pass++)
            {
                foreach (bool enabled in new[] { false, true })
                {
                    if (enabled) material.EnableKeyword(alt);
                    else material.DisableKeyword(alt);
                    ShaderUtil.CompilePass(material, pass, true);
                    if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                        throw new InvalidOperationException("Branch lens Shader Pass failed to compile.");

                    Graphics.Blit(Texture2D.blackTexture, target, material, pass);
                    RenderTexture.active = target;
                    pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
                    Color32 actual = pixel.GetPixel(0, 0);
                    Color32 expected = expectedPixels[pass, enabled ? 1 : 0];
                    if (!actual.Equals(expected))
                        throw new InvalidOperationException("Unexpected variant center pixel: " + actual + ", expected " + expected);
                    Debug.Log("UNITY_BRANCH_LENS_SHADER " + (pass == 0 ? "LensA" : "LensB") +
                        " FEATURE_ON=" + (enabled ? "1" : "0") + " RGBA=" + actual.r + "," + actual.g + "," + actual.b + "," + actual.a);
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
    }
}
