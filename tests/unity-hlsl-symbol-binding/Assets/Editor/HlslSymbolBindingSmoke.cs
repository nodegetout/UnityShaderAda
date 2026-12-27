using System;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class HlslSymbolBindingSmoke
{
    public static void Run()
    {
        try
        {
            if (SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal || GraphicsSettings.currentRenderPipeline != null)
                throw new InvalidOperationException("This HLSL symbol binding test requires an Editor with Built-in and Metal.");
            Debug.Log("UNITY_HLSL_SYMBOL_BINDING_DEVICE " + Application.unityVersion + " " + SystemInfo.graphicsDeviceType);
            VerifyShader();
            VerifyCompute();
            VerifyMissingBinding();
            Debug.Log("UNITY_HLSL_SYMBOL_BINDING_PASS " + Application.unityVersion);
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
        const string path = "Assets/SymbolBinding.shader";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null || shader.name != "Hidden/UnityShaderAda/SymbolBinding" ||
            !shader.isSupported || ShaderUtil.ShaderHasError(shader))
            throw new InvalidOperationException("The HLSL symbol binding Shader failed to import.");

        var material = new Material(shader);
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        var previous = RenderTexture.active;
        try
        {
            foreach (string name in new[] { "SharedBinding", "IndependentBinding" })
            {
                int pass = material.FindPass(name);
                if (pass < 0)
                    throw new InvalidOperationException("Missing named Pass " + name);
                ShaderUtil.CompilePass(material, pass, true);
                if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                    throw new InvalidOperationException("Could not compile Pass " + name);

                Graphics.Blit(Texture2D.blackTexture, target, material, pass);
                RenderTexture.active = target;
                pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
                Color32 actual = pixel.GetPixel(0, 0);
                Debug.Log($"UNITY_HLSL_SYMBOL_BINDING_SHADER {name} RGBA={actual.r},{actual.g},{actual.b},{actual.a}");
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
        const string path = "Assets/SymbolBinding.compute";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<ComputeShader>(path);
        if (shader == null || !SystemInfo.supportsComputeShaders)
            throw new InvalidOperationException("Expected the Compute asset and a compute-capable device.");

        const string name = "ObserveBinding";
        int kernel = shader.FindKernel(name);
        var values = new[] { uint.MaxValue };
        using (var buffer = new ComputeBuffer(1, sizeof(uint)))
        {
            buffer.SetData(values);
            shader.SetBuffer(kernel, "Output", buffer);
            shader.Dispatch(kernel, 1, 1, 1);
            buffer.GetData(values);
        }
        Debug.Log($"UNITY_HLSL_SYMBOL_BINDING_COMPUTE {name} value={values[0]}");
    }
    private static void VerifyMissingBinding()
    {
        const string path = "Assets/MissingSymbolBinding.compute";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<ComputeShader>(path);
        if (shader == null)
            throw new InvalidOperationException("Expected the negative Compute asset to import with diagnostics.");

        try
        {
            int kernel = shader.FindKernel("ObserveMissing");
            using (var buffer = new ComputeBuffer(1, sizeof(float)))
            {
                shader.SetBuffer(kernel, "Output", buffer);
                shader.Dispatch(kernel, 1, 1, 1);
                buffer.GetData(new float[1]);
            }
        }
        catch (Exception error)
        {
            Debug.Log("Negative Compute dispatch: " + error.Message);
        }

        foreach (var message in ShaderUtil.GetComputeShaderMessages(shader))
        {
            if (message.severity == UnityEditor.Rendering.ShaderCompilerMessageSeverity.Error &&
                message.message.IndexOf("MissingBinding", StringComparison.Ordinal) >= 0)
            {
                Debug.Log($"Compute compiler: {message.file}:{message.line} {message.message}");
                Debug.Log("UNITY_HLSL_SYMBOL_BINDING_MISSING Error MissingBinding");
                return;
            }
        }
        throw new InvalidOperationException("Expected a compiler error naming MissingBinding.");
    }

}
