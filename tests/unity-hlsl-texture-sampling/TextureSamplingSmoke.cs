using System;
using System.IO;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

public static class TextureSamplingSmoke
{
    [Serializable]
    private sealed class Matrix
    {
        public string[] shaderNames;
    }

    public static void Run()
    {
        try
        {
            if (GraphicsSettings.currentRenderPipeline != null || SystemInfo.graphicsDeviceType != GraphicsDeviceType.Metal)
                throw new InvalidOperationException("Expected Built-in rendering on Metal.");
            var matrix = JsonUtility.FromJson<Matrix>(File.ReadAllText(Path.Combine(Application.dataPath, "../TextureSamplingCases.json")));
            var texture = new Texture2D(4, 4, TextureFormat.RGBA32, true, true)
            {
                name = "ProbeTexture",
                filterMode = FilterMode.Point,
                wrapMode = TextureWrapMode.Clamp
            };
            var array = new Texture2DArray(4, 4, 2, TextureFormat.RGBA32, true, true)
            {
                filterMode = FilterMode.Point,
                wrapMode = TextureWrapMode.Clamp
            };
            var textureMips = new[] { 17, 43, 53 };
            var arrayFirstMips = new[] { 23, 61, 67 };
            var arraySecondMips = new[] { 29, 79, 89 };
            for (int mip = 0; mip < textureMips.Length; mip++)
            {
                texture.SetPixels32(Texels(mip, textureMips[mip]), mip);
                array.SetPixels32(Texels(mip, arrayFirstMips[mip]), 0, mip);
                array.SetPixels32(Texels(mip, arraySecondMips[mip]), 1, mip);
            }
            texture.Apply(false);
            array.Apply(false);
            foreach (string name in matrix.shaderNames)
                Debug.Log($"UNITY_TEXTURE_SAMPLING_CASE {name} {ObserveShader(name, texture, array)}");
            UnityEngine.Object.DestroyImmediate(texture);
            UnityEngine.Object.DestroyImmediate(array);
            Debug.Log("UNITY_TEXTURE_SAMPLING_PASS " + Application.unityVersion + " Metal");
            EditorApplication.Exit(0);
        }
        catch (Exception error)
        {
            Debug.LogException(error);
            EditorApplication.Exit(1);
        }
    }

    private static Color32[] Texels(int mip, int red)
    {
        int size = 4 >> mip;
        var pixels = new Color32[size * size];
        for (int index = 0; index < pixels.Length; index++)
        {
            byte value = (byte)(red + 6 * (index % size));
            pixels[index] = new Color32(value, (byte)(value + 1), 0, 255);
        }
        return pixels;
    }

    private static string ObserveShader(string name, Texture texture, Texture array)
    {
        var shader = AssetDatabase.LoadAssetAtPath<Shader>("Assets/" + name + ".shader");
        if (shader == null || !shader.isSupported)
            return "unavailable";
        var material = new Material(shader);
        try
        {
            material.SetTexture("ProbeTexture", texture);
            material.SetTexture("ProbeArray", array);
            material.SetTexture("ProbeArrayPair", array);
            material.SetTexture("ProbeBareArray", array);
            int pass = material.FindPass("ObserveTextureSampling");
            if (pass < 0)
                return "missing-pass";
            ShaderUtil.CompilePass(material, pass, true);
            Report(name, ShaderUtil.GetShaderMessages(shader));
            if (ShaderUtil.ShaderHasError(shader))
                return "error";
            if (!ShaderUtil.IsPassCompiled(material, pass))
                return "uncompiled";
            return "pixel=" + ReadPixel(material, pass);
        }
        finally
        {
            UnityEngine.Object.DestroyImmediate(material);
        }
    }

    private static string ReadPixel(Material material, int pass)
    {
        var previous = RenderTexture.active;
        var mesh = new Mesh
        {
            vertices = new[] { new Vector3(-1, -1, 0), new Vector3(-1, 3, 0), new Vector3(3, -1, 0) },
            triangles = new[] { 0, 1, 2 }
        };
        var target = RenderTexture.GetTemporary(4, 4, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Linear);
        var pixel = new Texture2D(1, 1, TextureFormat.RGBA32, false, true);
        try
        {
            RenderTexture.active = target;
            GL.Clear(false, true, Color.clear);
            if (!material.SetPass(pass))
                throw new InvalidOperationException("Could not select the resource Pass.");
            Graphics.DrawMeshNow(mesh, Matrix4x4.identity);
            pixel.ReadPixels(new Rect(2, 2, 1, 1), 0, 0);
            Color32 output = pixel.GetPixel(0, 0);
            return $"{output.r},{output.g},{output.b},{output.a}";
        }
        finally
        {
            RenderTexture.active = previous;
            RenderTexture.ReleaseTemporary(target);
            UnityEngine.Object.DestroyImmediate(mesh);
            UnityEngine.Object.DestroyImmediate(pixel);
        }
    }

    private static void Report(string name, ShaderMessage[] messages)
    {
        foreach (var message in messages)
            Debug.Log($"UNITY_TEXTURE_SAMPLING_COMPILER {name} {message.severity} {message.platform} " +
                $"{message.file}:{message.line} {message.message.Replace('\r', ' ').Replace('\n', ' ')}");
    }
}
