using System;
using UnityEditor;
using UnityEngine;

public static class VariantDiagnosticsSmoke
{
    public static void Run()
    {
        try
        {
            VerifyShader();
            VerifyCompute();
            Debug.Log("UNITY_HLSL_VARIANT_DIAGNOSTICS_PASS " + Application.unityVersion);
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
        const string path = "Assets/VariantDiagnostics.shader";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null || shader.name != "Hidden/UnityShaderAda/HlslVariantDiagnostics" ||
            !shader.isSupported || ShaderUtil.ShaderHasError(shader))
            throw new InvalidOperationException("The variant diagnostics Shader failed to import.");

        var material = new Material(shader);
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        var previous = RenderTexture.active;
        try
        {
            if (material.FindPass("First") != 0 || material.FindPass("Second") != 1)
                throw new InvalidOperationException("Expected named passes First and Second in source order.");

            var alt = shader.keywordSpace.FindKeyword("DIAG_ALT");
            if (!alt.isValid)
                throw new InvalidOperationException("The DIAG_ALT local keyword did not import.");
            for (int pass = 0; pass < 2; pass++)
            {
                foreach (bool enabled in new[] { false, true })
                {
                    if (enabled) material.EnableKeyword(alt);
                    else material.DisableKeyword(alt);
                    ShaderUtil.CompilePass(material, pass, true);
                    if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                        throw new InvalidOperationException("Variant diagnostics Shader Pass failed to compile.");

                    Graphics.Blit(Texture2D.blackTexture, target, material, pass);
                    RenderTexture.active = target;
                    pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
                    Color32 actual = pixel.GetPixel(0, 0);
                    var expected = new Color32(pass == 0 ? (byte)255 : (byte)0, enabled ? (byte)255 : (byte)0, 255, 255);
                    if (!actual.Equals(expected))
                        throw new InvalidOperationException("Unexpected variant center pixel: " + actual + ", expected " + expected);
                    Debug.Log("UNITY_HLSL_VARIANT_DIAGNOSTICS_SHADER " + (pass == 0 ? "First" : "Second") +
                        " DIAG_ALT=" + (enabled ? "1" : "0") + " RGBA=" + actual.r + "," + actual.g + "," + actual.b + "," + actual.a);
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
        const string path = "Assets/VariantDiagnostics.compute";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<ComputeShader>(path);
        if (shader == null || !SystemInfo.supportsComputeShaders)
            throw new InvalidOperationException("The variant diagnostics fixture requires a compute-capable device.");
        VerifyKernel(shader, "DefaultKernel", 0.25f, "0.25");
        VerifyKernel(shader, "AlternateKernel", 0.75f, "0.75");
    }

    private static void VerifyKernel(ComputeShader shader, string name, float expected, string label)
    {
        if (!shader.HasKernel(name))
            throw new InvalidOperationException("Missing compute kernel " + name);
        int kernel = shader.FindKernel(name);
        var values = new[] { -1.0f };
        using (var buffer = new ComputeBuffer(values.Length, sizeof(float)))
        {
            buffer.SetData(values);
            shader.SetBuffer(kernel, "Output", buffer);
            shader.Dispatch(kernel, 1, 1, 1);
            buffer.GetData(values);
        }
        if (values[0] != expected)
            throw new InvalidOperationException("Unexpected " + name + " output: " + values[0]);
        Debug.Log("UNITY_HLSL_VARIANT_DIAGNOSTICS_COMPUTE " + name + " value=" + label);
    }
}
