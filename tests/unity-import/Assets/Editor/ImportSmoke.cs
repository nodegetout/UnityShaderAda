using System;
using UnityEditor;
using UnityEngine;

public static class ImportSmoke
{
    public static void Run()
    {
        try
        {
            AssetDatabase.ImportAsset("Assets/Smoke.shader",
                ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
            var shader = AssetDatabase.LoadAssetAtPath<Shader>("Assets/Smoke.shader");
            if (shader == null || shader.name != "Hidden/UnityShaderAssist/ImportSmoke")
                throw new InvalidOperationException("The expected shader asset did not import.");

            foreach (var message in ShaderUtil.GetShaderMessages(shader))
                Debug.Log("Shader compiler " + message.severity + ": " + message.message);

            if (ShaderUtil.ShaderHasError(shader))
                throw new InvalidOperationException("The shader compiler reported an error.");

            Debug.Log("UNITY_SHADER_IMPORT_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }
}
