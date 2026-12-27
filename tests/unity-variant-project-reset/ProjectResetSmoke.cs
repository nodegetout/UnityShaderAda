using System;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class ProjectResetSmoke
{
    public static void Run()
    {
        try
        {
            if (SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal || GraphicsSettings.currentRenderPipeline != null)
                throw new InvalidOperationException("This variant parity test requires an Editor with Built-in and Metal.");
            Debug.Log("UNITY_PROJECT_RESET_DEVICE " + Application.unityVersion + " " + SystemInfo.graphicsDeviceType);
            VerifyShader();
            VerifyCompute();
            Debug.Log("UNITY_PROJECT_RESET_PASS " + Application.unityVersion);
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
                    Debug.Log("UNITY_PROJECT_RESET_SHADER " + (pass == 0 ? "LensA" : "LensB") +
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

    private static void VerifyCompute()
    {
        const string path = "Assets/ResetKeywords.compute";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<ComputeShader>(path);
        if (shader == null || !SystemInfo.supportsComputeShaders)
            throw new InvalidOperationException("The project reset fixture requires a compute-capable device.");
        if (!shader.HasKernel("ResetFirst") || !shader.HasKernel("ResetSecond"))
            throw new InvalidOperationException("The project reset fixture must contain both kernels.");

        try
        {
            foreach (bool enabled in new[] { false, true })
            {
                if (enabled) shader.EnableKeyword("RESET_FEATURE");
                else shader.DisableKeyword("RESET_FEATURE");
                VerifyKernel(shader, "ResetFirst", enabled, enabled ? 117u : 17u);
                VerifyKernel(shader, "ResetSecond", enabled, enabled ? 129u : 29u);
            }
        }
        finally
        {
            shader.DisableKeyword("RESET_FEATURE");
        }
    }

    private static void VerifyKernel(ComputeShader shader, string name, bool enabled, uint expected)
    {
        int kernel = shader.FindKernel(name);
        var values = new[] { uint.MaxValue };
        using (var buffer = new ComputeBuffer(values.Length, sizeof(uint)))
        {
            buffer.SetData(values);
            shader.SetBuffer(kernel, "Output", buffer);
            shader.Dispatch(kernel, 1, 1, 1);
            buffer.GetData(values);
        }
        if (values[0] != expected)
            throw new InvalidOperationException("Unexpected " + name + " output: " + values[0] + ", expected " + expected);
        Debug.Log("UNITY_PROJECT_RESET_COMPUTE " + name + " RESET_FEATURE=" + (enabled ? "1" : "0") +
            " value=" + values[0]);
    }
}
