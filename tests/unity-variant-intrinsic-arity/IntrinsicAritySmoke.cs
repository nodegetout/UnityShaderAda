using System;
using System.IO;
using System.Text.RegularExpressions;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class IntrinsicAritySmoke
{
    public static void Run()
    {
        try
        {
            if (GraphicsSettings.currentRenderPipeline != null || SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal)
                throw new InvalidOperationException("This intrinsic arity fixture requires Built-in and Metal.");
            Debug.Log("UNITY_VARIANT_INTRINSIC_ARITY_DEVICE " + Application.unityVersion + " " + SystemInfo.graphicsDeviceType);
            VerifyShader();
            VerifyCompute();
            VerifyInvalidProfiles();
            Debug.Log("UNITY_VARIANT_INTRINSIC_ARITY_PASS " + Application.unityVersion);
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
        const string path = "Assets/IntrinsicArity.shader";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null || shader.name != "Hidden/UnityShaderAda/IntrinsicArity" ||
            !shader.isSupported || ShaderUtil.ShaderHasError(shader))
            throw new InvalidOperationException("The intrinsic arity Shader failed to import.");

        var material = new Material(shader);
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        var previous = RenderTexture.active;
        try
        {
            int pass = material.FindPass("IntrinsicArity");
            if (pass != 0)
                throw new InvalidOperationException("Expected IntrinsicArity to be the first pass.");
            ShaderUtil.CompilePass(material, pass, true);
            if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                throw new InvalidOperationException("IntrinsicArity failed to compile.");

            Graphics.Blit(Texture2D.blackTexture, target, material, pass);
            RenderTexture.active = target;
            pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
            Color32 actual = pixel.GetPixel(0, 0);
            if (!actual.Equals(new Color32(0, 255, 0, 255)))
                throw new InvalidOperationException("Unexpected IntrinsicArity center pixel: " + actual);
            Debug.Log("UNITY_VARIANT_INTRINSIC_ARITY_SHADER IntrinsicArity RGBA=0,255,0,255");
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
        var shader = LoadCompute("IntrinsicArity");
        var values = new[] { -1f };
        Dispatch(shader, values);
        if (values[0] != 1f)
            throw new InvalidOperationException("Expected the macro and conditional Compute profile to produce 1.0.");
        Debug.Log("UNITY_VARIANT_INTRINSIC_ARITY_COMPUTE MainKernel value=1");
    }

    private static void VerifyInvalidProfiles()
    {
        string[] include = File.ReadAllLines(Path.Combine(Application.dataPath, "IntrinsicArityShared.hlsl"));
        int lerpStart = FindMarker(include, "// LERP_ARITY_START");
        int lerpEnd = FindMarker(include, "// LERP_ARITY_END");
        int clamp = FindMarker(include, "// CLAMP_ARITY");

        const string shaderPath = "Assets/IntrinsicArityBadLerp.shader";
        AssetDatabase.ImportAsset(shaderPath, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var badShader = AssetDatabase.LoadAssetAtPath<Shader>(shaderPath);
        if (badShader == null || badShader.name != "Hidden/UnityShaderAda/IntrinsicArityBadLerp")
            throw new InvalidOperationException("The malformed lerp shader did not import for diagnostics.");
        var material = new Material(badShader);
        try
        {
            int pass = material.FindPass("IntrinsicArity");
            if (pass >= 0)
                ShaderUtil.CompilePass(material, pass, true);
        }
        finally
        {
            UnityEngine.Object.DestroyImmediate(material);
        }
        RequireArityError(ShaderUtil.GetShaderMessages(badShader), "Shader", "lerp", lerpStart, lerpEnd);

        var badCompute = LoadCompute("IntrinsicArityBadClamp");
        try
        {
            Dispatch(badCompute, new[] { -1f });
        }
        catch (Exception error)
        {
            Debug.Log("Invalid compute dispatch: " + error.Message);
        }
        RequireArityError(ShaderUtil.GetComputeShaderMessages(badCompute), "Compute", "clamp", clamp, clamp);
    }

    private static ComputeShader LoadCompute(string name)
    {
        string path = "Assets/" + name + ".compute";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<ComputeShader>(path);
        if (shader == null || !SystemInfo.supportsComputeShaders)
            throw new InvalidOperationException("Could not load the Compute fixture: " + path);
        return shader;
    }

    private static void Dispatch(ComputeShader shader, float[] values)
    {
        int kernel = shader.FindKernel("MainKernel");
        using (var output = new ComputeBuffer(1, sizeof(float)))
        {
            output.SetData(values);
            shader.SetBuffer(kernel, "Output", output);
            shader.Dispatch(kernel, 1, 1, 1);
            output.GetData(values);
        }
    }

    private static int FindMarker(string[] source, string marker)
    {
        int line = Array.FindIndex(source, text => text.Contains(marker)) + 1;
        if (line == 0)
            throw new InvalidOperationException("Missing fixture marker: " + marker);
        return line;
    }

    private static void RequireArityError(ShaderMessage[] messages, string profile, string name, int start, int end)
    {
        var arity = new Regex(@"argument|parameter|overload|matching", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        foreach (var message in messages)
        {
            if (message.severity.ToString() != "Error")
                continue;
            string details = message.message.Replace('\r', ' ').Replace('\n', ' ');
            Debug.Log("Compiler " + profile + " " + message.file + ":" + message.line + " " + details);
            if (message.line < start || message.line > end ||
                details.IndexOf(name, StringComparison.OrdinalIgnoreCase) < 0 || !arity.IsMatch(details))
                continue;
            Debug.Log("UNITY_VARIANT_INTRINSIC_ARITY_DIAGNOSTIC " + profile + " " + name +
                " " + message.file + ":" + message.line + " " + details);
            return;
        }
        throw new InvalidOperationException("Expected the " + profile + " compiler to report incorrect arity for " + name);
    }
}
