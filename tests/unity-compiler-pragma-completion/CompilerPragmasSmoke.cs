using System;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class CompilerPragmasSmoke
{
    public static void Run()
    {
        try
        {
            if (GraphicsSettings.currentRenderPipeline != null || SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal)
                throw new InvalidOperationException("This compiler pragma fixture requires Built-in and Metal.");
            Debug.Log("UNITY_COMPILER_PRAGMAS_DEVICE " + Application.unityVersion + " " + SystemInfo.graphicsDeviceType);
            VerifyShader();
            VerifyCompute();
            Debug.Log("UNITY_COMPILER_PRAGMAS_PASS " + Application.unityVersion);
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
        const string path = "Assets/CompilerPragmas.shader";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null || shader.name != "Hidden/UnityShaderAda/CompilerPragmas" || !shader.isSupported)
            throw new InvalidOperationException("The compiler pragma Shader failed to import.");

        var material = new Material(shader);
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        var previous = RenderTexture.active;
        try
        {
            int onlyRenderers = material.FindPass("OnlyRenderers");
            int excludeGles = material.FindPass("ExcludeGles");
            if (onlyRenderers != 0 || excludeGles != 1)
                throw new InvalidOperationException("Expected OnlyRenderers and ExcludeGles passes.");
            var high = shader.keywordSpace.FindKeyword("PRAGMA_HIGH");
            if (!high.isValid)
                throw new InvalidOperationException("The PRAGMA_HIGH keyword did not import.");

            material.DisableKeyword(high);
            VerifyPixel(material, target, pixel, onlyRenderers, "OnlyRenderers off", new Color32(0, 0, 255, 255), true);
            material.EnableKeyword(high);
            VerifyPixel(material, target, pixel, onlyRenderers, "OnlyRenderers on", new Color32(0, 255, 0, 255), true);
            material.DisableKeyword(high);
            VerifyPixel(material, target, pixel, excludeGles, "ExcludeGles", new Color32(255, 0, 0, 255), false);
        }
        finally
        {
            RenderTexture.active = previous;
            RenderTexture.ReleaseTemporary(target);
            UnityEngine.Object.DestroyImmediate(pixel);
            UnityEngine.Object.DestroyImmediate(material);
        }
    }

    private static void VerifyPixel(Material material, RenderTexture target, Texture2D pixel,
        int pass, string label, Color32 expected, bool readTarget)
    {
        ShaderUtil.CompilePass(material, pass, true);
        foreach (var message in ShaderUtil.GetShaderMessages(material.shader))
            Debug.Log("UNITY_COMPILER_PRAGMAS_MESSAGE " + message.severity + " " + message.file + ":" + message.line + " " + message.message);
        if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(material.shader))
            throw new InvalidOperationException("Compiler pragma variant failed to compile: " + label);

        Graphics.Blit(Texture2D.blackTexture, target, material, pass);
        RenderTexture.active = target;
        Color32 actual = Pixel(pixel, 1);
        if (!actual.Equals(expected))
            throw new InvalidOperationException("Unexpected pixel for " + label + ": " + actual);
        Debug.Log("UNITY_COMPILER_PRAGMAS_SHADER " + label + " RGBA=" +
            actual.r + "," + actual.g + "," + actual.b + "," + actual.a);
        if (readTarget)
        {
            Color32 targetPixel = Pixel(pixel, 2);
            if (targetPixel.r == 0 || targetPixel.g != 0 || targetPixel.b != 0 || targetPixel.a != 255)
                throw new InvalidOperationException("Unexpected SHADER_TARGET probe format for " + label + ": " + targetPixel);
            Debug.Log("UNITY_COMPILER_PRAGMAS_TARGET " + label + " SHADER_TARGET=" + targetPixel.r);
        }
    }

    private static Color32 Pixel(Texture2D pixel, int x)
    {
        pixel.ReadPixels(new Rect(x, 2, 1, 1), 0, 0);
        return pixel.GetPixel(0, 0);
    }

    private static void VerifyCompute()
    {
        const string path = "Assets/CompilerPragmas.compute";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<ComputeShader>(path);
        if (shader == null || !SystemInfo.supportsComputeShaders || !shader.HasKernel("MainKernel"))
            throw new InvalidOperationException("Expected a compute-capable device and MainKernel.");
        int kernel = shader.FindKernel("MainKernel");
        var values = new uint[1];
        using (var output = new ComputeBuffer(1, sizeof(uint)))
        {
            output.SetData(values);
            shader.SetBuffer(kernel, "Output", output);
            shader.Dispatch(kernel, 1, 1, 1);
            output.GetData(values);
        }
        foreach (var message in ShaderUtil.GetComputeShaderMessages(shader))
        {
            Debug.Log("UNITY_COMPILER_PRAGMAS_COMPUTE_MESSAGE " + message.severity + " " + message.file + ":" +
                message.line + " " + message.message);
            if (message.severity.ToString() == "Error")
                throw new InvalidOperationException("The Compute pragma fixture reported a compiler error.");
        }
        if (values[0] != 23)
            throw new InvalidOperationException("Unexpected MainKernel output: " + values[0]);
        Debug.Log("UNITY_COMPILER_PRAGMAS_COMPUTE MainKernel value=23");
    }
}
