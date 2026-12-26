using System;
using System.IO;
using UnityEditor;
using UnityEngine;

public static class AllmanFormatSmoke
{
    public static void Run()
    {
        try
        {
            const string path = "Assets/Allman.shader";
            string source = File.ReadAllText(path);
            if (!source.Contains("\r\n        { // Color"))
                throw new InvalidOperationException("Expected the saved VS Code Allman-formatted fixture.");
            AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceSynchronousImport | ImportAssetOptions.ForceUpdate);
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
            if (shader == null || shader.name != "Hidden/UnityShaderAda/AllmanSmoke" || !shader.isSupported)
                throw new InvalidOperationException("The expected Allman shader was not imported and supported.");
            var material = new Material(shader);
            try
            {
                int pass = material.FindPass("AllmanSmoke");
                if (pass != 0)
                    throw new InvalidOperationException("Expected named AllmanSmoke pass at index zero.");
                ShaderUtil.CompilePass(material, pass, true);
                if (!ShaderUtil.IsPassCompiled(material, pass) || ShaderUtil.ShaderHasError(shader))
                    throw new InvalidOperationException("The AllmanSmoke pass did not compile.");
                Debug.Log("UNITY_ALLMAN_FORMAT_PASS " + Application.unityVersion);
            }
            finally
            {
                UnityEngine.Object.DestroyImmediate(material);
            }
            EditorApplication.Exit(0);
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }
}
