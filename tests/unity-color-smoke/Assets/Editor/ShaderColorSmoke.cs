using System;
using UnityEditor;
using UnityEngine;

public static class ShaderColorSmoke
{
    public static void Run()
    {
        const string asset = "Assets/PropertyColors.shader";
        try
        {
            AssetDatabase.ImportAsset(asset, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(asset);
            if (shader == null || shader.name != "Fixtures/PropertyColors")
                throw new InvalidOperationException("The saved Shader fixture did not import under its expected name.");

            var material = new Material(shader);
            try
            {
                CheckColor(material, "_Tint", new Color(0.125f, 0.75f, 0.25f, 0.9f));
                CheckColor(material, "_Bright", new Color(4f, 2f, 0.5f, 1f));
                var bright = shader.FindPropertyIndex("_Bright");
                if ((shader.GetPropertyFlags(bright) & UnityEngine.Rendering.ShaderPropertyFlags.HDR) == 0)
                    throw new InvalidOperationException("_Bright lost its HDR setting.");
                var vector = shader.FindPropertyIndex("_Vector");
                if (vector < 0 || shader.GetPropertyType(vector) != UnityEngine.Rendering.ShaderPropertyType.Vector)
                    throw new InvalidOperationException("_Vector did not import as a Vector property.");
                if (material.passCount == 0)
                    throw new InvalidOperationException("The imported Shader has no available pass.");

                ShaderUtil.CompilePass(material, 0, true);
                foreach (var message in ShaderUtil.GetShaderMessages(shader))
                    Debug.Log("Shader compiler " + message.severity + ": " + message.message);
                if (!ShaderUtil.IsPassCompiled(material, 0) || ShaderUtil.ShaderHasError(shader))
                    throw new InvalidOperationException("Unity did not compile the fixture's first Shader pass.");
            }
            finally
            {
                UnityEngine.Object.DestroyImmediate(material);
            }

            Debug.Log("UNITY_SHADER_COLOR_SPACE player=" + PlayerSettings.colorSpace + " active=" + QualitySettings.activeColorSpace);
            Debug.Log("UNITY_SHADER_COLOR_SMOKE_PASS " + Application.unityVersion);
            EditorApplication.Exit(0);
        }
        catch (Exception failure)
        {
            Debug.LogException(failure);
            EditorApplication.Exit(1);
        }
    }

    private static void CheckColor(Material material, string name, Color expected)
    {
        if (!material.HasProperty(name))
            throw new InvalidOperationException("Missing Material property " + name);
        var color = material.GetColor(name);
        const float tolerance = 0.0001f;
        for (var channel = 0; channel < 4; channel++)
            if (Mathf.Abs(color[channel] - expected[channel]) > tolerance)
                throw new InvalidOperationException(name + " channel " + channel + ": expected " + expected[channel] + ", got " + color[channel]);
        Debug.Log("UNITY_SHADER_COLOR_VALUE " + name + " " + color.ToString("F3"));
    }
}
