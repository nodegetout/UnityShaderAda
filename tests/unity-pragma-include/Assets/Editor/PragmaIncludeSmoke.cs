using System;
using UnityEditor;
using UnityEngine;

public static class PragmaIncludeSmoke
{
    public static void Run()
    {
        try
        {
            const string shaderPath = "Assets/PragmaIncludeSmoke.shader";
            AssetDatabase.ImportAsset(shaderPath,
                ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(shaderPath);
            if (shader == null || shader.name != "Hidden/UnityShaderAda/PragmaIncludeSmoke")
                throw new InvalidOperationException("The variant fixture did not import.");

            var material = new Material(shader);
            var previous = RenderTexture.active;
            var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
            var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
            try
            {
                int passA = material.FindPass("A");
                int passB = material.FindPass("B");
                if (passA != 0 || passB != 1)
                    throw new InvalidOperationException("Expected named passes A and B in source order.");

                bool ordinaryPragma = Application.unityVersion.StartsWith("2022.3.", StringComparison.Ordinal);
                foreach (bool feature in new[] { false, true })
                {
                    if (feature)
                        material.EnableKeyword("FEATURE_ON");
                    else
                        material.DisableKeyword("FEATURE_ON");

                    foreach (int pass in new[] { passA, passB })
                    {
                        ShaderUtil.CompilePass(material, pass, true);
                        if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                            throw new InvalidOperationException("Shader variant compilation failed.");

                        Graphics.Blit(Texture2D.blackTexture, target, material, pass);
                        RenderTexture.active = target;
                        pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
                        Color32 actual = pixel.GetPixel(0, 0);
                        var expected = new Color32(pass == passA ? (byte)255 : (byte)0,
                            pass == passB ? (byte)255 : (byte)0, feature && (pass == passA || ordinaryPragma) ? (byte)255 : (byte)0, 255);
                        if (!actual.Equals(expected))
                            throw new InvalidOperationException("Unexpected GPU pixel: " + actual + ", expected " + expected);
                        Debug.Log("UNITY_PRAGMA_INCLUDE_CASE " + (pass == passA ? "A" : "B") +
                            " FEATURE_ON=" + (feature ? "1" : "0") +
                            " RGB=" + actual.r + "," + actual.g + "," + actual.b);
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

            Debug.Log("UNITY_PRAGMA_INCLUDE_IMPORT_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }
}
