using System;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class FunctionMacroSmoke
{
    public static void Run()
    {
        try
        {
            if (SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal || GraphicsSettings.currentRenderPipeline != null)
                throw new InvalidOperationException("This function macro test requires an Editor with Built-in and Metal.");
            Debug.Log("UNITY_FUNCTION_MACRO_DEVICE " + Application.unityVersion + " " + SystemInfo.graphicsDeviceType);
            VerifyShader();
            VerifyCompute();
            Debug.Log("UNITY_FUNCTION_MACRO_PASS " + Application.unityVersion);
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
        const string path = "Assets/FunctionMacros.shader";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null || shader.name != "Hidden/UnityShaderAda/FunctionMacros" ||
            !shader.isSupported || ShaderUtil.ShaderHasError(shader))
            throw new InvalidOperationException("The function macro Shader failed to import.");

        var material = new Material(shader);
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        var previous = RenderTexture.active;
        try
        {
            int pass = material.FindPass("FunctionPredicate");
            var keyword = shader.keywordSpace.FindKeyword("MACRO_FEATURE");
            if (pass < 0 || !keyword.isValid)
                throw new InvalidOperationException("Missing named Pass or local keyword.");
            foreach (bool enabled in new[] { false, true })
            {
                if (enabled) material.EnableKeyword(keyword);
                else material.DisableKeyword(keyword);
                ShaderUtil.CompilePass(material, pass, true);
                if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                    throw new InvalidOperationException("Function macro Shader Pass failed to compile.");

                Graphics.Blit(Texture2D.blackTexture, target, material, pass);
                RenderTexture.active = target;
                pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
                Color32 actual = pixel.GetPixel(0, 0);
                var expected = new Color32(enabled ? (byte)31 : (byte)11, 255, 0, 255);
                if (!actual.Equals(expected))
                    throw new InvalidOperationException("Unexpected variant center pixel: " + actual + ", expected " + expected);
                Debug.Log("UNITY_FUNCTION_MACRO_SHADER MACRO_FEATURE=" + (enabled ? "1" : "0") +
                    " RGBA=" + actual.r + "," + actual.g + "," + actual.b + "," + actual.a);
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
        const string path = "Assets/FunctionMacros.compute";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<ComputeShader>(path);
        if (shader == null || !SystemInfo.supportsComputeShaders)
            throw new InvalidOperationException("The function macro fixture requires a compute-capable device.");
        VerifyKernel(shader, "LowLevel", 11);
        VerifyKernel(shader, "HighLevel", 31);
    }

    private static void VerifyKernel(ComputeShader shader, string name, uint expected)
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
        Debug.Log("UNITY_FUNCTION_MACRO_COMPUTE " + name +
            " value=" + values[0]);
    }
}
