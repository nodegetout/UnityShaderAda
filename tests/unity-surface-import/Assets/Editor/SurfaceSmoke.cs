using System;
using UnityEditor;
using UnityEngine;

public static class SurfaceSmoke
{
    public static void Run()
    {
        try
        {
            const string path = "Assets/Smoke.shader";
            AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
            if (shader == null || shader.name != "Hidden/UnityShaderAssist/SurfaceSmoke")
                throw new InvalidOperationException("The fixture did not import.");

            int passes = shader.passCount;
            bool compiled = false;
            if (passes > 0 && !ShaderUtil.ShaderHasError(shader))
            {
                var material = new Material(shader);
                try
                {
                    ShaderUtil.CompilePass(material, 0, true);
                    compiled = ShaderUtil.IsPassCompiled(material, 0);
                }
                finally
                {
                    UnityEngine.Object.DestroyImmediate(material);
                }
            }

            bool errors = ShaderUtil.ShaderHasError(shader);
            bool surfaceRejected = false;
            foreach (var message in ShaderUtil.GetShaderMessages(shader))
            {
                Debug.Log("Surface fixture compiler " + message.severity + ": " + message.message);
                surfaceRejected |= message.severity.ToString() == "Error" &&
                    message.message.Contains("Surface shaders are no longer supported");
            }

            Debug.Log("SURFACE_RESULT " + Application.unityVersion + " passes=" + passes +
                " compiled=" + compiled + " errors=" + errors);
            bool accepted = passes > 0 && compiled && !errors;
            bool expectsAcceptance = !Application.unityVersion.StartsWith("7000.");
            bool passed = expectsAcceptance ? accepted : errors && !compiled && surfaceRejected;
            EditorApplication.Exit(passed ? 0 : 1);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }
}
