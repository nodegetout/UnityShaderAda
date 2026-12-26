using System;
using UnityEditor;
using UnityEngine;

public static class MeshPreviewSmoke
{
    public static void Setup()
    {
        var shader = AssetDatabase.LoadAssetAtPath<Shader>("Assets/PreviewMesh.shader");
        if (shader == null)
            throw new InvalidOperationException("The Mesh preview Shader did not import.");

        var main = new Mesh { name = "Preview Shapes" };
        main.vertices = new[] {
            new Vector3(-1.25f, -0.55f, 0), new Vector3(1.25f, -0.55f, 0),
            new Vector3(1.25f, 0.55f, 0), new Vector3(-1.25f, 0.55f, 0),
            new Vector3(-0.65f, -0.75f, 0), new Vector3(0.65f, -0.75f, 0), new Vector3(0.18f, 1.05f, 0),
        };
        main.subMeshCount = 2;
        main.SetTriangles(new[] { 0, 1, 2, 0, 2, 3 }, 0);
        main.SetTriangles(new[] { 4, 5, 6 }, 1);
        main.RecalculateBounds();
        main.RecalculateNormals();
        AssetDatabase.CreateAsset(main, "Assets/Shapes.asset");

        var extra = new Mesh { name = "Extra Shape" };
        extra.vertices = new[] {
            new Vector3(0, -1, 0), new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(-1, 0, 0),
        };
        extra.triangles = new[] { 0, 1, 2, 0, 2, 3 };
        extra.RecalculateBounds();
        extra.RecalculateNormals();
        AssetDatabase.AddObjectToAsset(extra, "Assets/Shapes.asset");

        var cyan = new Material(shader) { name = "Cyan" };
        cyan.SetColor("_Tint", Color.cyan);
        AssetDatabase.CreateAsset(cyan, "Assets/Cyan.mat");

        AssetDatabase.SaveAssets();
        Debug.Log("UNITY_ADA_MESH_PREVIEW_READY");
    }
}
