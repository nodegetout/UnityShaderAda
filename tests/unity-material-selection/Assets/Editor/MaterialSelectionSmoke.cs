using System;
using System.IO;
using UnityEditor;
using UnityEngine;

public static class MaterialSelectionSmoke
{
    private static readonly string ClearFlag = Path.Combine(Application.dataPath, "../Temp/ClearMaterialSmokeSelection");

    public static void Setup()
    {
        var shader = AssetDatabase.LoadAssetAtPath<Shader>("Assets/Selected.shader");
        var decoyShader = AssetDatabase.LoadAssetAtPath<Shader>("Assets/Decoy.shader");
        if (shader == null || decoyShader == null)
            throw new InvalidOperationException("Shader fixtures did not import.");

        var direct = new Material(shader) { name = "Direct asset" };
        direct.EnableKeyword(shader.keywordSpace.FindKeyword("SELECTED_RED"));
        AssetDatabase.CreateAsset(direct, "Assets/Direct asset.mat");
        var scene = new Material(shader) { name = "Scene shared material" };
        scene.EnableKeyword(shader.keywordSpace.FindKeyword("SELECTED_BLUE"));
        var decoy = new Material(decoyShader) { name = "Unrelated material" };
        var gameObject = new GameObject("Selected Renderer");
        gameObject.AddComponent<MeshRenderer>().sharedMaterials = new[] { direct, scene, direct, decoy };
        Selection.objects = new UnityEngine.Object[] { direct, gameObject, decoy };
        EditorApplication.update += ClearWhenRequested;
        Debug.Log("UNITY_ADA_MATERIAL_SELECTION_READY");
    }

    public static void SetupConflicted()
    {
        var shader = AssetDatabase.LoadAssetAtPath<Shader>("Assets/Selected.shader");
        if (shader == null)
            throw new InvalidOperationException("The conflicted Material Shader did not import.");

        var direct = new Material(shader) { name = "Direct asset" };
        var blue = shader.keywordSpace.FindKeyword("SELECTED_BLUE");
        var red = shader.keywordSpace.FindKeyword("SELECTED_RED");
        if (!blue.isValid || !red.isValid)
            throw new InvalidOperationException("Expected both local keyword definitions.");
        direct.EnableKeyword(blue);
        direct.EnableKeyword(red);
        if (!direct.IsKeywordEnabled(blue) || !direct.IsKeywordEnabled(red))
            throw new InvalidOperationException("The Material must retain both enabled local keywords.");

        AssetDatabase.CreateAsset(direct, "Assets/Direct asset.mat");
        AssetDatabase.SaveAssets();
        Selection.activeObject = direct;
        EditorApplication.update += ClearWhenRequested;
        Debug.Log("UNITY_ADA_MATERIAL_SELECTION_READY");
    }

    private static void ClearWhenRequested()
    {
        if (!File.Exists(ClearFlag))
            return;
        File.Delete(ClearFlag);
        Selection.objects = Array.Empty<UnityEngine.Object>();
        EditorApplication.update -= ClearWhenRequested;
        Debug.Log("UNITY_ADA_MATERIAL_SELECTION_CLEARED");
    }
}
