using System;
using System.IO;
using System.Text.RegularExpressions;
using UnityEditor;
using UnityEngine;

public static class SwizzleSmoke
{
    public static void Run()
    {
        try
        {
            VerifyShader();
            VerifyCompute();
            foreach (string name in new[] {
                "BadVectorBounds", "BadVectorMixed", "BadVectorLong",
                "BadMatrixBounds", "BadMatrixMixed", "BadRepeatedWrite", "BadMatrixRepeatedWrite"
            })
            {
                if (SwizzleAccepted(name))
                    throw new InvalidOperationException("Expected Unity to reject " + name);
                Debug.Log("UNITY_HLSL_SWIZZLES_REJECTED " + name);
            }
            foreach (string name in new[] {
                "ProbeScalarReplicate", "ProbeScalarY", "ProbeMatrixSingleRow", "ProbeMatrixSingleRowBounds",
                "ProbeChainWriteRepeated", "ProbeChainWriteSingle", "ProbeParenthesizedWriteRepeated"
            })
            {
                Debug.Log("UNITY_HLSL_SWIZZLES_PROBE " + name +
                    (SwizzleAccepted(name) ? " ACCEPT" : " REJECT"));
            }
            Debug.Log("UNITY_HLSL_SWIZZLES_PASS " + Application.unityVersion);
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
        const string path = "Assets/SwizzleSmoke.shader";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null || shader.name != "Hidden/UnityShaderAda/HlslSwizzles" ||
            !shader.isSupported || ShaderUtil.ShaderHasError(shader))
            throw new InvalidOperationException("The swizzle Shader failed to import.");

        var material = new Material(shader);
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        var previous = RenderTexture.active;
        try
        {
            int pass = material.FindPass("SwizzleA");
            if (pass != 0)
                throw new InvalidOperationException("Expected SwizzleA to be the first pass.");
            ShaderUtil.CompilePass(material, pass, true);
            if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                throw new InvalidOperationException("SwizzleA failed to compile.");

            Graphics.Blit(Texture2D.blackTexture, target, material, pass);
            RenderTexture.active = target;
            pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
            Color32 actual = pixel.GetPixel(0, 0);
            if (!actual.Equals(new Color32(0, 255, 0, 255)))
                throw new InvalidOperationException("Unexpected SwizzleA center pixel: " + actual);
            Debug.Log("UNITY_HLSL_SWIZZLES_SHADER SwizzleA RGBA=0,255,0,255");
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
        const string path = "Assets/SwizzleSmoke.compute";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<ComputeShader>(path);
        if (shader == null || !SystemInfo.supportsComputeShaders || !shader.HasKernel("CSMain"))
            throw new InvalidOperationException("The swizzle test requires a compute-capable device and CSMain.");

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
        Debug.Log("UNITY_HLSL_SWIZZLES_COMPUTE CSMain value=1");
    }

    private static bool SwizzleAccepted(string name)
    {
        string path = "Assets/" + name + ".shader";
        string[] source = File.ReadAllLines(Path.Combine(Application.dataPath, name + ".shader"));
        int markerLine = Array.FindIndex(source, line => line.Contains("// SWIZZLE_UNDER_TEST")) + 1;
        if (markerLine == 0)
            throw new InvalidOperationException("Missing swizzle marker in " + path);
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

        var invalidSwizzle = new Regex(
            @"swizz|component|subscript|element|vector|matrix|member|assign|l[- ]?value|writ|range",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        foreach (var message in ShaderUtil.GetShaderMessages(shader))
        {
            if (!string.Equals(message.severity.ToString(), "Error", StringComparison.OrdinalIgnoreCase))
                continue;
            Debug.Log(name + " compiler line " + message.line + ": " + message.message);
            bool probeSyntax = name.StartsWith("Probe", StringComparison.Ordinal) &&
                Regex.IsMatch(message.message, @"syntax|unexpected", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
            if (Math.Abs(message.line - markerLine) <= 1 && (invalidSwizzle.IsMatch(message.message) || probeSyntax))
                return false;
        }
        throw new InvalidOperationException("Expected a swizzle diagnostic at " + path + ":" + markerLine);
    }
}
