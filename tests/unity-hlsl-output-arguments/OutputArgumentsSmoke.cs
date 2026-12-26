using System;
using System.IO;
using System.Text.RegularExpressions;
using UnityEditor;
using UnityEngine;

public static class OutputArgumentsSmoke
{
    public static void Run()
    {
        try
        {
            VerifyShader();
            VerifyCompute();
            foreach (string negative in new[] { "BadLiteral", "BadExpression", "BadConst", "BadSwizzle", "BadSincos" })
                VerifyRejectedShader(negative);
            Debug.Log("UNITY_HLSL_OUTPUT_ARGUMENTS_PASS " + Application.unityVersion);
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
        const string path = "Assets/OutputArguments.shader";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null || shader.name != "Hidden/UnityShaderAda/HlslOutputArguments" ||
            !shader.isSupported || ShaderUtil.ShaderHasError(shader))
            throw new InvalidOperationException("The output-arguments Shader failed to import.");

        var material = new Material(shader);
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        var previous = RenderTexture.active;
        try
        {
            int pass = material.FindPass("OutputA");
            if (pass != 0)
                throw new InvalidOperationException("Expected OutputA to be the first pass.");
            ShaderUtil.CompilePass(material, pass, true);
            if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                throw new InvalidOperationException("OutputA failed to compile.");

            Graphics.Blit(Texture2D.blackTexture, target, material, pass);
            RenderTexture.active = target;
            pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
            Color32 actual = pixel.GetPixel(0, 0);
            if (!actual.Equals(new Color32(0, 255, 0, 255)))
                throw new InvalidOperationException("Unexpected OutputA center pixel: " + actual);
            Debug.Log("UNITY_HLSL_OUTPUT_ARGUMENTS_SHADER OutputA RGBA=0,255,0,255");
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
        const string path = "Assets/OutputArguments.compute";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<ComputeShader>(path);
        if (shader == null || !SystemInfo.supportsComputeShaders || !shader.HasKernel("CSMain"))
            throw new InvalidOperationException("The output-arguments test requires a compute-capable device and CSMain.");

        int kernel = shader.FindKernel("CSMain");
        var values = new[] { -1.0f };
        using (var buffer = new ComputeBuffer(values.Length, sizeof(float)))
        {
            buffer.SetData(values);
            shader.SetBuffer(kernel, "Output", buffer);
            shader.Dispatch(kernel, 1, 1, 1);
            buffer.GetData(values);
        }
        if (values[0] != 1.0f)
            throw new InvalidOperationException("Unexpected CSMain output: " + values[0]);
        Debug.Log("UNITY_HLSL_OUTPUT_ARGUMENTS_COMPUTE CSMain value=1");
    }

    private static void VerifyRejectedShader(string name)
    {
        string path = "Assets/" + name + ".shader";
        string[] source = File.ReadAllLines(Path.Combine(Application.dataPath, name + ".shader"));
        int markerLine = Array.FindIndex(source, line => line.Contains("// OUTPUT_ARGUMENT_ERROR")) + 1;
        if (markerLine == 0)
            throw new InvalidOperationException("Missing output-argument error marker in " + path);
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null)
            throw new InvalidOperationException("Unity did not import " + path);

        var material = new Material(shader);
        try
        {
            int pass = material.FindPass("Reject");
            if (pass >= 0)
                ShaderUtil.CompilePass(material, pass, true);
        }
        finally
        {
            UnityEngine.Object.DestroyImmediate(material);
        }

        var assignability = new Regex(
            @"l[- ]?value|assign|modifi|read[- ]only|\bconst|swizz|overload|matching|\b(?:out|inout)\b|writ",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        foreach (var message in ShaderUtil.GetShaderMessages(shader))
        {
            if (!string.Equals(message.severity.ToString(), "Error", StringComparison.OrdinalIgnoreCase))
                continue;
            Debug.Log(name + " compiler line " + message.line + ": " + message.message);
            if (Math.Abs(message.line - markerLine) <= 1 && assignability.IsMatch(message.message))
            {
                Debug.Log("UNITY_HLSL_OUTPUT_ARGUMENTS_REJECTED " + name);
                return;
            }
        }
        throw new InvalidOperationException("Expected an output-argument diagnostic at " + path + ":" + markerLine);
    }
}
