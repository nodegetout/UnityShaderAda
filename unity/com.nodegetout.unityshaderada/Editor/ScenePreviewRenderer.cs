using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text.RegularExpressions;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.SceneManagement;

namespace Nodegetout.UnityShaderAda
{
    [Serializable]
    internal sealed class ScenePreviewCamera
    {
        public string id;
        public string name;
        public string hierarchyPath;
    }

    internal static class ScenePreviewRenderer
    {
        internal const int MaxSceneBytes = 64 * 1024 * 1024;
        private const int MaxCameras = 64;
        private static readonly Regex CameraIdPattern = new Regex(
            @"\A(?:0|[1-9][0-9]{0,5})(?:/(?:0|[1-9][0-9]{0,5})){0,31}:(?:0|[1-9][0-9]{0,5})\z");

        internal static bool IsCameraId(string value) =>
            !string.IsNullOrEmpty(value) && value.Length <= 230 && CameraIdPattern.IsMatch(value);

        internal static ScenePreviewCamera[] List(string assetPath)
        {
            return WithScene(assetPath, scene =>
            {
                var cameras = new List<ScenePreviewCamera>();
                foreach (var entry in Cameras(scene))
                    cameras.Add(entry.info);
                return cameras.ToArray();
            });
        }

        internal static Texture2D Render(string assetPath, string cameraId, int size)
        {
            return WithScene(assetPath, scene =>
            {
                foreach (var entry in Cameras(scene))
                    if (entry.info.id == cameraId)
                        return RenderCamera(scene, entry.camera, size);
                throw new InvalidOperationException("The requested Camera is unavailable in the saved Scene.");
            });
        }

        private static T WithScene<T>(string assetPath, Func<Scene, T> action)
        {
            var scene = EditorSceneManager.OpenPreviewScene(assetPath);
            if (!scene.IsValid() || !EditorSceneManager.IsPreviewScene(scene))
                throw new InvalidOperationException("Unity could not open the saved Scene for preview.");
            try
            {
                return action(scene);
            }
            finally
            {
                EditorSceneManager.ClosePreviewScene(scene);
            }
        }

        private static IEnumerable<(Camera camera, ScenePreviewCamera info)> Cameras(Scene scene)
        {
            int count = 0;
            foreach (var root in scene.GetRootGameObjects())
            {
                foreach (var camera in root.GetComponentsInChildren<Camera>(true))
                {
                    if (!camera.isActiveAndEnabled)
                        continue;
                    var parents = new Stack<string>();
                    var indices = new Stack<string>();
                    for (var owner = camera.transform; owner != null && indices.Count < 33; owner = owner.parent)
                    {
                        parents.Push(DisplayName(owner.name, "Unnamed"));
                        indices.Push(owner.GetSiblingIndex().ToString(CultureInfo.InvariantCulture));
                    }
                    var siblings = camera.GetComponents<Camera>();
                    int ordinal = Array.IndexOf(siblings, camera);
                    var id = string.Join("/", indices) + ":" + ordinal.ToString(CultureInfo.InvariantCulture);
                    if (!IsCameraId(id))
                        continue;
                    if (++count > MaxCameras)
                        throw new InvalidOperationException("The saved Scene contains more than 64 active Cameras.");
                    yield return (camera, new ScenePreviewCamera
                    {
                        id = id,
                        name = DisplayName(camera.name, "Camera"),
                        hierarchyPath = DisplayName(string.Join("/", parents), "Camera")
                    });
                }
            }
        }

        private static string DisplayName(string value, string fallback)
        {
            if (string.IsNullOrWhiteSpace(value))
                return fallback;
            var chars = value.Substring(0, Math.Min(1024, value.Length)).ToCharArray();
            for (int i = 0; i < chars.Length; i++)
                if (char.IsControl(chars[i]))
                    chars[i] = ' ';
            int length = chars.Length - (char.IsHighSurrogate(chars[chars.Length - 1]) ? 1 : 0);
            return length == 0 ? fallback : new string(chars, 0, length);
        }

        private static Texture2D RenderCamera(Scene scene, Camera camera, int size)
        {
            if (SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null ||
                !SystemInfo.SupportsRenderTextureFormat(RenderTextureFormat.ARGB32))
                throw new InvalidOperationException("Scene previews require a graphics device with an ARGB32 render target.");
            var sceneMask = EditorSceneManager.GetSceneCullingMask(scene);
            var exclusiveMask = EditorSceneManager.CalculateAvailableSceneCullingMask();
            if (exclusiveMask == 0)
                throw new InvalidOperationException("Unity has no available culling mask for an isolated Scene preview.");

            var cameraMask = camera.overrideSceneCullingMask;
            var cameraTarget = camera.targetTexture;
            var active = RenderTexture.active;
            var srgb = GL.sRGBWrite;
            var asyncCompilation = ShaderUtil.allowAsyncCompilation;
            RenderTexture target = null;
            Texture2D pixels = null;
            try
            {
                EditorSceneManager.SetSceneCullingMask(scene, exclusiveMask);
                camera.overrideSceneCullingMask = exclusiveMask;
                target = RenderTexture.GetTemporary(size, size, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
                if (!target.IsCreated() && !target.Create())
                    throw new InvalidOperationException("Unity could not create the Scene preview render target.");
                RenderTexture.active = target;
                GL.sRGBWrite = QualitySettings.activeColorSpace == ColorSpace.Linear;
                GL.Clear(true, true, Color.black);
                ShaderUtil.allowAsyncCompilation = false;
                if (GraphicsSettings.currentRenderPipeline == null)
                {
                    camera.targetTexture = target;
                    camera.Render();
                }
                else
                {
                    var request = new RenderPipeline.StandardRequest { destination = target };
                    if (!RenderPipeline.SupportsRenderRequest(camera, request))
                        throw new InvalidOperationException("The current render pipeline cannot submit a render request for this Camera.");
                    RenderPipeline.SubmitRenderRequest(camera, request);
                }

                RenderTexture.active = target;
                pixels = new Texture2D(size, size, TextureFormat.RGBA32, false) { hideFlags = HideFlags.HideAndDontSave };
                pixels.ReadPixels(new Rect(0, 0, size, size), 0, 0, false);
                return pixels;
            }
            catch
            {
                if (pixels != null)
                    UnityEngine.Object.DestroyImmediate(pixels);
                throw;
            }
            finally
            {
                camera.targetTexture = cameraTarget;
                camera.overrideSceneCullingMask = cameraMask;
                EditorSceneManager.SetSceneCullingMask(scene, sceneMask);
                ShaderUtil.allowAsyncCompilation = asyncCompilation;
                GL.sRGBWrite = srgb;
                RenderTexture.active = active;
                if (target != null)
                    RenderTexture.ReleaseTemporary(target);
            }
        }
    }
}
