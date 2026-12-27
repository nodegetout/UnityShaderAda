using System;
using System.Collections.Generic;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class VariantPragmaEntriesSmoke
{
    public static void Run()
    {
        try
        {
            if (GraphicsSettings.currentRenderPipeline != null || SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal)
                throw new InvalidOperationException("This pragma entry fixture requires Built-in and Metal.");
            Debug.Log("UNITY_VARIANT_PRAGMA_ENTRIES_DEVICE " + Application.unityVersion + " " + SystemInfo.graphicsDeviceType);
            VerifyShader();
            CheckGraphicsProfile("PragmaEntriesBadVertex", "MissingVertex");
            CheckGraphicsProfile("PragmaEntriesBadFragment", "MissingFragment");
            CheckGraphicsProfile("PragmaEntriesOrdinaryInclude", null);
            VerifyCompute();
            Debug.Log("UNITY_VARIANT_PRAGMA_ENTRIES_PASS " + Application.unityVersion);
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
        const string path = "Assets/PragmaEntries.shader";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null || shader.name != "Hidden/UnityShaderAda/PragmaEntries" ||
            !shader.isSupported || ShaderUtil.ShaderHasError(shader))
            throw new InvalidOperationException("The conditional pragma Shader failed to import.");

        var material = new Material(shader);
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        var previous = RenderTexture.active;
        try
        {
            int pass = material.FindPass("PragmaEntries");
            if (pass != 0)
                throw new InvalidOperationException("Expected PragmaEntries to be the first pass.");
            ShaderUtil.CompilePass(material, pass, true);
            if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                throw new InvalidOperationException("PragmaEntries failed to compile.");

            Graphics.Blit(Texture2D.blackTexture, target, material, pass);
            RenderTexture.active = target;
            pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
            Color32 actual = pixel.GetPixel(0, 0);
            if (!actual.Equals(new Color32(0, 255, 0, 255)))
                throw new InvalidOperationException("Unexpected PragmaEntries center pixel: " + actual);
            Debug.Log("UNITY_VARIANT_PRAGMA_ENTRIES_SHADER PragmaEntries RGBA=0,255,0,255");
        }
        finally
        {
            RenderTexture.active = previous;
            RenderTexture.ReleaseTemporary(target);
            UnityEngine.Object.DestroyImmediate(pixel);
            UnityEngine.Object.DestroyImmediate(material);
        }
    }

    private static void CheckGraphicsProfile(string name, string missing)
    {
        string path = "Assets/" + name + ".shader";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null || shader.name != "Hidden/UnityShaderAda/" + name)
            throw new InvalidOperationException("Unity did not import " + path);

        bool compiled = false;
        var material = new Material(shader);
        try
        {
            int pass = material.FindPass("PragmaEntries");
            if (pass >= 0 && !ShaderUtil.ShaderHasError(shader))
            {
                ShaderUtil.CompilePass(material, pass, true);
                compiled = ShaderUtil.IsPassCompiled(material, pass);
            }
        }
        finally
        {
            UnityEngine.Object.DestroyImmediate(material);
        }

        var messages = ShaderUtil.GetShaderMessages(shader);
        bool named = false;
        bool missingPragmas = false;
        foreach (var message in messages)
        {
            LogCompiler(name, message);
            named |= IsError(message) &&
                message.message.IndexOf(missing ?? "MissingFragment", StringComparison.Ordinal) >= 0;
            missingPragmas |= message.message.IndexOf("Both vertex and fragment programs", StringComparison.OrdinalIgnoreCase) >= 0;
        }
        if (missing == null)
        {
            // A regular include has no root fragment pragma. Record the evidence in either case.
            string observation = named ? "HONORED" : missingPragmas ? "IGNORED" : "UNCLASSIFIED";
            Debug.Log("UNITY_VARIANT_PRAGMA_ENTRIES_ORDINARY " + observation +
                " compiled=" + compiled + " errors=" + ShaderUtil.ShaderHasError(shader));
            if (observation == "UNCLASSIFIED" || compiled)
                throw new InvalidOperationException("Unexpected regular include compiler result.");
        }
        else
        {
            if (compiled || !named)
                throw new InvalidOperationException("The compiler did not reject the missing graphics entry: " + missing);
            Debug.Log("UNITY_VARIANT_PRAGMA_ENTRIES_REJECT " + name + " " + missing);
        }
    }

    private static void VerifyCompute()
    {
        const string path = "Assets/PragmaKernel.compute";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<ComputeShader>(path);
        if (shader == null || !SystemInfo.supportsComputeShaders || !shader.HasKernel("MainKernel"))
            throw new InvalidOperationException("MainKernel and a compute-capable device are required.");
        int kernel = shader.FindKernel("MainKernel");
        var values = new uint[1];
        using (var output = new ComputeBuffer(1, sizeof(uint)))
        {
            output.SetData(values);
            shader.SetBuffer(kernel, "Output", output);
            shader.Dispatch(kernel, 1, 1, 1);
            output.GetData(values);
        }
        if (values[0] != 17)
            throw new InvalidOperationException("Unexpected per-kernel define result: " + values[0]);
        Debug.Log("UNITY_VARIANT_PRAGMA_ENTRIES_COMPUTE MainKernel value=17");

        const string badPath = "Assets/PragmaKernelMissing.compute";
        AssetDatabase.ImportAsset(badPath, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var bad = AssetDatabase.LoadAssetAtPath<ComputeShader>(badPath);
        if (bad == null)
            throw new InvalidOperationException("The faulty Compute Shader did not import for diagnostics.");
        var dispatchDiagnostics = new List<string>();
        Application.LogCallback onLog = (condition, stackTrace, type) =>
        {
            if (type == LogType.Error || type == LogType.Exception)
                dispatchDiagnostics.Add(condition);
        };
        Application.logMessageReceived += onLog;
        try
        {
            int missingKernel = bad.FindKernel("MissingKernel");
            if (missingKernel >= 0)
            {
                using (var output = new ComputeBuffer(1, sizeof(uint)))
                {
                    output.SetData(new[] { uint.MaxValue });
                    bad.SetBuffer(missingKernel, "Output", output);
                    bad.Dispatch(missingKernel, 1, 1, 1);
                    output.GetData(values);
                }
            }
        }
        catch (Exception error)
        {
            dispatchDiagnostics.Add(error.Message);
        }
        finally
        {
            Application.logMessageReceived -= onLog;
        }
        foreach (string diagnostic in dispatchDiagnostics)
            Debug.Log("UNITY_VARIANT_PRAGMA_ENTRIES_COMPUTE_DISPATCH " + diagnostic.Replace('\r', ' ').Replace('\n', ' '));

        foreach (var message in ShaderUtil.GetComputeShaderMessages(bad))
        {
            LogCompiler("PragmaKernelMissing", message);
            if (IsError(message) && message.message.IndexOf("MissingKernel", StringComparison.Ordinal) >= 0)
            {
                Debug.Log("UNITY_VARIANT_PRAGMA_ENTRIES_REJECT PragmaKernelMissing MissingKernel");
                return;
            }
        }
        throw new InvalidOperationException("The compiler did not report the missing Compute kernel.");
    }

    private static bool IsError(ShaderMessage message)
    {
        return string.Equals(message.severity.ToString(), "Error", StringComparison.OrdinalIgnoreCase);
    }

    private static void LogCompiler(string name, ShaderMessage message)
    {
        Debug.Log("UNITY_VARIANT_PRAGMA_ENTRIES_COMPILER " + name + " " + message.severity + " " +
            message.platform + " " + message.file + ":" + message.line + " " +
            message.message.Replace('\r', ' ').Replace('\n', ' '));
    }
}
