using System;
using UnityEditor;
using UnityEngine;

public static class VariantSkipSmoke
{
    private static readonly Color32 DefaultColor = new Color32(255, 0, 0, 255);
    private static readonly Color32 KeepColor = new Color32(0, 255, 0, 255);
    private static readonly Color32 CutColor = new Color32(0, 0, 255, 255);

    public static void Run()
    {
        try
        {
            const string path = "Assets/VariantSkipSmoke.shader";
            AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
            if (shader == null || shader.name != "Hidden/UnityShaderAda/VariantSkipSmoke")
                throw new InvalidOperationException("The variant skip fixture did not import.");

            var material = new Material(shader);
            var previous = RenderTexture.active;
            var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
            var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
            try
            {
                int filtered = material.FindPass("Filtered");
                int retained = material.FindPass("Retained");
                if (filtered != 0 || retained != 1)
                    throw new InvalidOperationException("Expected Filtered and Retained passes in source order.");

                foreach (string keyword in new[] { "", "KEEP", "CUT" })
                {
                    material.DisableKeyword("KEEP");
                    material.DisableKeyword("CUT");
                    if (keyword.Length != 0)
                        material.EnableKeyword(keyword);
                    foreach (int pass in new[] { filtered, retained })
                    {
                        bool filteredCut = pass == filtered && keyword == "CUT";
                        if (!filteredCut)
                        {
                            ShaderUtil.CompilePass(material, pass, true);
                            if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                                throw new InvalidOperationException("Expected the requested variant to compile.");
                        }

                        RenderTexture.active = target;
                        GL.Clear(false, true, Color.black);
                        Graphics.Blit(Texture2D.blackTexture, target, material, pass);
                        RenderTexture.active = target;
                        pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
                        Color32 actual = pixel.GetPixel(0, 0);
                        string context = (pass == filtered ? "Filtered" : "Retained") +
                            " keyword=" + (keyword.Length == 0 ? "(none)" : keyword);
                        Debug.Log("UNITY_VARIANT_SKIP_CASE " + context +
                            " RGBA=" + actual.r + "," + actual.g + "," + actual.b + "," + actual.a);

                        if (filteredCut)
                        {
                            // Compare RGB because fallback alpha can depend on how Unity resolved the request.
                            if (actual.r == CutColor.r && actual.g == CutColor.g && actual.b == CutColor.b)
                                throw new InvalidOperationException("The filtered pass still rendered the CUT implementation.");
                        }
                        else
                        {
                            Color32 expected = keyword == "KEEP" ? KeepColor : keyword == "CUT" ? CutColor : DefaultColor;
                            if (!actual.Equals(expected))
                                throw new InvalidOperationException(context + " rendered " + actual + ", expected " + expected);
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

            Debug.Log("UNITY_VARIANT_SKIP_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }
}
