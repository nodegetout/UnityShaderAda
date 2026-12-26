using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;
using UnityEditor;
using UnityEngine;

public static class UnityVersionMacroSmoke
{
    public static void Run()
    {
        const string path = "Assets/Probe.shader";
        try
        {
            AssetDatabase.ImportAsset(path, ImportAssetOptions.ForceSynchronousImport | ImportAssetOptions.ForceUpdate);
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(path);
            if (shader == null)
                throw new InvalidOperationException("Shader macro fixture did not import.");
            var material = new Material(shader);
            try
            {
                if (material.passCount > 0)
                    ShaderUtil.CompilePass(material, 0, true);
            }
            finally
            {
                UnityEngine.Object.DestroyImmediate(material);
            }

            var values = new HashSet<string>();
            foreach (var message in ShaderUtil.GetShaderMessages(shader))
            {
                var match = Regex.Match(message.message, @"\bADA_UNITY_VERSION_([0-9]+)\b");
                if (match.Success)
                    values.Add(match.Groups[1].Value);
            }
            if (values.Count != 1)
                throw new InvalidOperationException("Did not find exactly one numeric expansion from Unity's Shader compiler.");
            foreach (var value in values)
                Debug.Log("ADA_UNITY_VERSION " + Application.unityVersion + " " + value);
            EditorApplication.Exit(0);
        }
        catch (Exception error)
        {
            Debug.LogException(error);
            EditorApplication.Exit(1);
        }
    }
}
