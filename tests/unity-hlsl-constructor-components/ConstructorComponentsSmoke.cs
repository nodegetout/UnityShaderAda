using System;
using System.IO;
using System.Text.RegularExpressions;
using UnityEditor;
using UnityEngine;

public static class ConstructorComponentsSmoke
{
    public static void Run()
    {
        try
        {
            VerifyShader();
            VerifyCompute();
            foreach (string name in new[] { "BadVectorShort", "BadVectorLong", "BadMatrix", "BadNested" })
            {
                if (ConstructorAccepted(name))
                    throw new InvalidOperationException("Expected Unity to reject " + name);
                Debug.Log("UNITY_HLSL_CONSTRUCTOR_COMPONENTS_REJECTED " + name);
            }
            foreach (string name in new[] {
                "ProbeVectorSplat", "ProbeMatrixSplat", "ProbeTruncate", "ProbeGrow", "ProbeMatrixSingleRow"
            })
            {
                if (ConstructorAccepted(name))
                    throw new InvalidOperationException("Expected Unity to reject " + name);
                Debug.Log("UNITY_HLSL_CONSTRUCTOR_COMPONENTS_PROBE " + name + " REJECT");
            }
            foreach (string name in new[] { "ProbeHlslVectorSplat", "ProbeVectorEmpty" })
            {
                Debug.Log("UNITY_HLSL_CONSTRUCTOR_COMPONENTS_PROBE " + name +
                    (ConstructorAccepted(name) ? " ACCEPT" : " REJECT"));
            }
            Debug.Log("UNITY_HLSL_CONSTRUCTOR_COMPONENTS_PASS " + Application.unityVersion);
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
        const string path = "Assets/ConstructorComponents.shader";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null || shader.name != "Hidden/UnityShaderAda/HlslConstructorComponents" ||
            !shader.isSupported || ShaderUtil.ShaderHasError(shader))
            throw new InvalidOperationException("The constructor-components Shader failed to import.");

        var material = new Material(shader);
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        var previous = RenderTexture.active;
        try
        {
            int pass = material.FindPass("ConstructorA");
            if (pass != 0)
                throw new InvalidOperationException("Expected ConstructorA to be the first pass.");
            ShaderUtil.CompilePass(material, pass, true);
            if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                throw new InvalidOperationException("ConstructorA failed to compile.");

            Graphics.Blit(Texture2D.blackTexture, target, material, pass);
            RenderTexture.active = target;
            pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
            Color32 actual = pixel.GetPixel(0, 0);
            if (!actual.Equals(new Color32(0, 255, 0, 255)))
                throw new InvalidOperationException("Unexpected ConstructorA center pixel: " + actual);
            Debug.Log("UNITY_HLSL_CONSTRUCTOR_COMPONENTS_SHADER ConstructorA RGBA=0,255,0,255");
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
        const string path = "Assets/ConstructorComponents.compute";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<ComputeShader>(path);
        if (shader == null || !SystemInfo.supportsComputeShaders || !shader.HasKernel("CSMain"))
            throw new InvalidOperationException("The constructor-components test requires a compute-capable device and CSMain.");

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
        Debug.Log("UNITY_HLSL_CONSTRUCTOR_COMPONENTS_COMPUTE CSMain value=1");
    }

    private static bool ConstructorAccepted(string name)
    {
        string path = "Assets/" + name + ".shader";
        string[] source = File.ReadAllLines(Path.Combine(Application.dataPath, name + ".shader"));
        int markerLine = Array.FindIndex(source, line => line.Contains("// CONSTRUCTOR_UNDER_TEST")) + 1;
        if (markerLine == 0)
            throw new InvalidOperationException("Missing constructor marker in " + path);
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null)
            throw new InvalidOperationException("Unity did not import " + path);

        var material = new Material(shader);
        try
        {
            int pass = material.FindPass("Probe");
            if (pass >= 0)
                ShaderUtil.CompilePass(material, pass, true);
            if (pass >= 0 && ShaderUtil.IsPassCompiled(material, pass) && !ShaderUtil.ShaderHasError(shader))
                return true;
        }
        finally
        {
            UnityEngine.Object.DestroyImmediate(material);
        }

        var componentCount = new Regex(@"constructor|component|element|argument|vector|matrix|convert",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        foreach (var message in ShaderUtil.GetShaderMessages(shader))
        {
            if (!string.Equals(message.severity.ToString(), "Error", StringComparison.OrdinalIgnoreCase))
                continue;
            Debug.Log(name + " compiler line " + message.line + ": " + message.message);
            bool emptySyntax = name == "ProbeVectorEmpty" && Regex.IsMatch(message.message,
                @"syntax|unexpected|expected", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
            if (Math.Abs(message.line - markerLine) <= 1 && (componentCount.IsMatch(message.message) || emptySyntax))
                return false;
        }
        throw new InvalidOperationException("Expected a constructor diagnostic at " + path + ":" + markerLine);
    }
}
