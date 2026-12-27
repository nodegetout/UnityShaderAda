using System;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class SurfaceEntriesSmoke
{
    public static void Run()
    {
        try
        {
            if (GraphicsSettings.currentRenderPipeline != null)
                throw new InvalidOperationException("The Surface Shader fixture requires the Built-in Render Pipeline.");

            if (Application.unityVersion.StartsWith("7000.", StringComparison.Ordinal))
            {
                Check("SurfaceEntries", "Surface shaders are no longer supported", "UNSUPPORTED");
            }
            else
            {
                Check("SurfaceEntries", null, "COMPILED");
                Check("BadSurfaceMain", "MissingPaint", "REJECTED");
                Check("BadSurfaceVertex", "MissingAdjust", "REJECTED");
                Check("BadSurfaceFinal", "MissingTint", "REJECTED");
            }

            Debug.Log("UNITY_SURFACE_ENTRIES_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }

    private static void Check(string name, string expectedDiagnostic, string expectedStatus)
    {
        string path = "Assets/" + name + ".shader";
        AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
        var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
        if (shader == null || shader.name != "Hidden/UnityShaderAda/" + name)
            throw new InvalidOperationException("Unity did not import the expected Surface Shader at " + path);

        bool compiled = false;
        var material = new Material(shader);
        try
        {
            if (material.passCount > 0 && !ShaderUtil.ShaderHasError(shader))
            {
                ShaderUtil.CompilePass(material, 0, true);
                compiled = ShaderUtil.IsPassCompiled(material, 0);
            }
        }
        finally
        {
            UnityEngine.Object.DestroyImmediate(material);
        }

        bool matched = false;
        foreach (var message in ShaderUtil.GetShaderMessages(shader))
        {
            string details = message.message.Replace('\r', ' ').Replace('\n', ' ');
            Debug.Log("UNITY_SURFACE_ENTRIES_COMPILER " + name + " " + message.severity + " " +
                message.platform + " " + message.file + ":" + message.line + " " + details);
            if (expectedDiagnostic != null && message.severity.ToString() == "Error" &&
                details.IndexOf(expectedDiagnostic, StringComparison.OrdinalIgnoreCase) >= 0)
                matched = true;
        }

        bool errors = ShaderUtil.ShaderHasError(shader);
        if (expectedDiagnostic == null ? !compiled || errors : compiled || !errors || !matched)
            throw new InvalidOperationException(name + " did not match the expected compiler outcome: " + expectedStatus);
        Debug.Log("UNITY_SURFACE_ENTRIES_CASE " + name + " " + expectedStatus +
            " passes=" + shader.passCount + " compiled=" + compiled + " errors=" + errors);
    }
}
