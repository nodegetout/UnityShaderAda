using System;
using UnityEditor;
using UnityEngine;

public static class MaterialPreviewSmoke
{
    public static void Setup()
    {
        EditorSettings.serializationMode = SerializationMode.ForceText;
        var shader = AssetDatabase.LoadAssetAtPath<Shader>("Assets/PreviewMaterial.shader");
        if (shader == null)
            throw new InvalidOperationException("The preview fixture shader did not import.");

        var green = new Texture2D(2, 2, TextureFormat.RGBA32, false, true) { name = "Green" };
        green.SetPixels(new[] { Color.green, Color.green, Color.green, Color.green });
        green.Apply();
        AssetDatabase.CreateAsset(green, "Assets/Green.asset");

        var plain = new Material(shader) { name = "Plain" };
        plain.SetTexture("_MainTex", green);
        plain.SetColor("_Tint", Color.white);
        AssetDatabase.CreateAsset(plain, "Assets/Plain.mat");

        var featured = new Material(shader) { name = "Featured" };
        featured.SetTexture("_MainTex", green);
        var keyword = shader.keywordSpace.FindKeyword("PREVIEW_RED");
        if (!keyword.isValid)
            throw new InvalidOperationException("The preview fixture local keyword did not compile.");
        featured.EnableKeyword(keyword);
        AssetDatabase.CreateAsset(featured, "Assets/Featured.mat");

        var tinted = new Material(shader) { name = "Tinted" };
        tinted.SetTexture("_MainTex", green);
        tinted.SetColor("_Tint", Color.magenta);
        AssetDatabase.CreateAsset(tinted, "Assets/Tinted.mat");

        AssetDatabase.SaveAssets();
        Selection.activeObject = featured;
        Debug.Log("UNITY_ADA_MATERIAL_PREVIEW_READY");
    }
}
