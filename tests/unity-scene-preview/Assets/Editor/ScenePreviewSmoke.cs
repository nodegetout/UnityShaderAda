using System;
using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;

public static class ScenePreviewSmoke
{
    private const string PreviewPath = "Assets/PreviewScene.unity";
    private const string ActivePath = "Assets/ActiveScene.unity";
    private static readonly string GuardDirectory = Path.GetFullPath(Path.Combine(Application.dataPath, "../Temp"));
    private static readonly string GuardRequest = Path.Combine(GuardDirectory, "ScenePreviewGuardRequest");
    private static readonly string GuardResponse = Path.Combine(GuardDirectory, "ScenePreviewGuardResponse");

    public static void Setup()
    {
        try
        {
            EditorSettings.serializationMode = SerializationMode.ForceText;
            var shader = AssetDatabase.LoadAssetAtPath<Shader>("Assets/PreviewScene.shader");
            if (shader == null)
                throw new InvalidOperationException("The scene preview Shader did not import.");
            var red = CreateMaterial(shader, "Red", Color.red);
            var blue = CreateMaterial(shader, "Blue", Color.blue);
            var green = CreateMaterial(shader, "Green", Color.green);
            AssetDatabase.SaveAssets();

            var preview = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            var rig = new GameObject("Preview Cameras");
            CreateCamera(rig.transform, "Red Camera", -3);
            CreateCamera(rig.transform, "Blue Camera", 3);
            CreateCube("Red Target", red, new Vector3(-3, 0, 0), Vector3.one);
            CreateCube("Blue Target", blue, new Vector3(3, 0, 0), Vector3.one);
            if (!EditorSceneManager.SaveScene(preview, PreviewPath))
                throw new InvalidOperationException("Could not save the preview fixture scene.");

            var active = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            var occluder = CreateCube("Green Occluder", green, new Vector3(0, 0, -2), new Vector3(10, 3, 0.5f));
            if (!EditorSceneManager.SaveScene(active, ActivePath))
                throw new InvalidOperationException("Could not save the active fixture scene.");

            var unsaved = new GameObject("Unsaved Scene Marker");
            EditorSceneManager.MarkSceneDirty(active);
            if (!active.isDirty || SceneManager.GetActiveScene() != active)
                throw new InvalidOperationException("The active fixture scene must be dirty before preview requests.");

            int sceneCount = SceneManager.sceneCount;
            EditorApplication.update += () => PublishGuard(active, sceneCount, occluder, unsaved);
            Debug.Log("UNITY_ADA_SCENE_PREVIEW_READY");
        }
        catch (Exception exception)
        {
            Debug.LogException(exception);
            EditorApplication.Exit(1);
        }
    }

    private static Material CreateMaterial(Shader shader, string name, Color color)
    {
        var material = new Material(shader) { name = name };
        material.SetColor("_Tint", color);
        AssetDatabase.CreateAsset(material, "Assets/" + name + ".mat");
        return material;
    }

    private static void CreateCamera(Transform parent, string name, float x)
    {
        var cameraObject = new GameObject(name, typeof(Camera));
        cameraObject.transform.SetParent(parent);
        cameraObject.transform.position = new Vector3(x, 0, -5);
        var camera = cameraObject.GetComponent<Camera>();
        camera.orthographic = true;
        camera.orthographicSize = 1.5f;
        camera.clearFlags = CameraClearFlags.SolidColor;
        camera.backgroundColor = Color.black;
        camera.allowHDR = false;
        camera.allowMSAA = false;
        camera.nearClipPlane = 0.1f;
        camera.farClipPlane = 20;
    }

    private static GameObject CreateCube(string name, Material material, Vector3 position, Vector3 scale)
    {
        var cube = GameObject.CreatePrimitive(PrimitiveType.Cube);
        cube.name = name;
        cube.transform.SetPositionAndRotation(position, Quaternion.identity);
        cube.transform.localScale = scale;
        cube.GetComponent<MeshRenderer>().sharedMaterial = material;
        return cube;
    }

    private static void PublishGuard(Scene active, int count, GameObject occluder, GameObject unsaved)
    {
        if (!File.Exists(GuardRequest))
            return;
        File.Delete(GuardRequest);
        var current = SceneManager.GetActiveScene();
        bool unchanged = current == active && current.path == ActivePath && current.isDirty &&
            SceneManager.sceneCount == count && !SceneManager.GetSceneByPath(PreviewPath).isLoaded &&
            occluder != null && occluder.scene == active && occluder.transform.position == new Vector3(0, 0, -2) &&
            unsaved != null && unsaved.scene == active && unsaved.name == "Unsaved Scene Marker";
        string temporary = GuardResponse + ".tmp";
        File.WriteAllText(temporary, unchanged ? "unchanged" :
            "active=" + current.path + " dirty=" + current.isDirty + " sceneCount=" + SceneManager.sceneCount);
        File.Move(temporary, GuardResponse);
    }
}
