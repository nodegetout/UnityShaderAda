using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using UnityEditor;
using UnityEngine;

namespace Nodegetout.UnityShaderAda
{
    [InitializeOnLoad]
    internal static class ShaderLiveBridge
    {
        private const int Protocol = 1;
        private const int RequestBytes = 16 * 1024;
        private const int SourceBytes = 4 * 1024 * 1024;
        private const int MaxPasses = 256;
        private const int PreviewSize = 128;
        private const int PreviewPngBytes = 128 * 1024;
        private static readonly string Session = Guid.NewGuid().ToString("N");
        private static readonly string Project = Path.GetFullPath(Path.Combine(Application.dataPath, ".."));
        private static readonly string Queue = Path.Combine(Project, "Temp", "UnityShaderAda", "v1");
        private static readonly string Requests = Path.Combine(Queue, "requests");
        private static readonly string Responses = Path.Combine(Queue, "responses");
        private static readonly Regex IdPattern = new Regex(@"\A[0-9a-f]{32}\z");
        private static readonly Regex HashPattern = new Regex(@"\A[0-9a-f]{64}\z");
        private static readonly Regex KeywordPattern = new Regex(@"\A[A-Za-z_][A-Za-z0-9_]{0,127}\z");
        private static readonly Regex KernelMessage = new Regex(@"\bat kernel ([A-Za-z_][A-Za-z0-9_]*)\s*\z", RegexOptions.CultureInvariant);
        private static readonly UTF8Encoding Utf8 = new UTF8Encoding(false, true);
        private static double nextPoll;
        private static double nextHeartbeat;
        private static double nextCleanup;

        [Serializable]
        private sealed class Heartbeat
        {
            public int protocol = Protocol;
            public string session = Session;
            public long time;
            public bool includeCompile = true;
        }

        [Serializable]
        private sealed class Request
        {
            public int protocol;
            public string id;
            public string session;
            public string assetPath;
            public string operation;
            public int passIndex;
            public string kernel;
            public string[] keywords;
            public string sourceSha256;
            public string includeAssetPath;
            public string includeSha256;
            public string materialAssetPath;
            public string materialSha256;
            public MeshPreviewSelection mesh;
            public MeshPreviewCamera camera;
            public string cameraId;
        }

        [Serializable]
        private sealed class Response
        {
            public int protocol = Protocol;
            public string id;
            public string session = Session;
            public bool ok;
            public string error;
            public string assetPath;
            public string sourceSha256;
            public Pass[] passes;
            public bool compiled;
            public string kernel;
            public string[] keywords;
            public Diagnostic[] diagnostics;
            public SelectedMaterial[] materials;
            public Preview preview;
            public string materialAssetPath;
            public string materialSha256;
            public MeshPreviewSelection mesh;
            public MeshPreviewInfo[] meshes;
            public MeshPreviewCamera camera;
            public string cameraId;
            public ScenePreviewCamera[] cameras;
        }

        [Serializable]
        private sealed class Preview
        {
            public int width;
            public int height;
            public string pngBase64;
        }

        [Serializable]
        private sealed class SelectedMaterial
        {
            public string name;
            public string assetPath;
            public string[] keywords;
        }

        [Serializable]
        private sealed class Pass
        {
            public int index;
            public string name;
        }

        [Serializable]
        private sealed class Diagnostic
        {
            public string file;
            public int line;
            public string message;
            public string severity;
        }

        static ShaderLiveBridge()
        {
            EditorApplication.update += Poll;
        }

        private static void Poll()
        {
            var now = EditorApplication.timeSinceStartup;
            if (now < nextPoll || EditorApplication.isCompiling || EditorApplication.isUpdating)
                return;
            nextPoll = now + 0.25;
            try
            {
                if (!IsSafePath(Requests) || !IsSafePath(Responses))
                    return;
                Directory.CreateDirectory(Requests);
                Directory.CreateDirectory(Responses);
                if (now >= nextHeartbeat)
                {
                    PublishHeartbeat();
                }
                if (now >= nextCleanup)
                {
                    RemoveExpiredResponses();
                    nextCleanup = now + 30;
                }
                foreach (var file in Directory.EnumerateFiles(Requests, "*.json"))
                {
                    if (!IdPattern.IsMatch(Path.GetFileNameWithoutExtension(file)) || !IsSafePath(file))
                        continue;
                    ProcessRequest(file);
                    break;
                }
            }
            catch (IOException)
            {
                // The queue can disappear while the Editor or its Temp directory closes.
            }
            catch (UnauthorizedAccessException)
            {
                // A queue outside the current user's permissions is unavailable.
            }
        }

        private static void ProcessRequest(string file)
        {
            var id = Path.GetFileNameWithoutExtension(file);
            Request request;
            try
            {
                var age = DateTime.UtcNow - File.GetLastWriteTimeUtc(file);
                if (age.TotalSeconds > 120 || age.TotalSeconds < -5)
                    return;
                var json = Utf8.GetString(ReadBounded(file, RequestBytes));
                // JsonUtility can instantiate omitted inline objects. Sentinels retain
                // the difference between an absent object and explicit numeric fields.
                request = new Request
                {
                    passIndex = int.MinValue,
                    mesh = new MeshPreviewSelection { subMeshIndex = int.MinValue },
                    camera = new MeshPreviewCamera { azimuth = int.MinValue, elevation = int.MinValue, fieldOfView = int.MinValue }
                };
                JsonUtility.FromJsonOverwrite(json, request);
                if (request.camera != null && request.camera.azimuth == int.MinValue &&
                    request.camera.elevation == int.MinValue && request.camera.fieldOfView == int.MinValue)
                    request.camera = null;
                if (request.mesh != null && request.mesh.subMeshIndex == int.MinValue)
                {
                    if (string.IsNullOrEmpty(request.mesh.primitive) && string.IsNullOrEmpty(request.mesh.assetPath) &&
                        string.IsNullOrEmpty(request.mesh.sha256) && string.IsNullOrEmpty(request.mesh.localId))
                        request.mesh = null;
                    else if (request.operation == "meshes")
                        request.mesh.subMeshIndex = 0;
                }
                if (request.operation != "render" && request.operation != "renderMesh" && request.operation != "meshes" &&
                    request.operation != "compileCompute" && !IsSceneOperation(request.operation) &&
                    request.passIndex == int.MinValue)
                    request.passIndex = 0;
            }
            catch (ArgumentException) { return; }
            catch (IOException) { return; }
            finally
            {
                if (IsSafePath(file))
                    File.Delete(file);
            }

            if (request == null || request.protocol != Protocol || request.session != Session || request.id != id)
                return;
            var response = new Response { id = id, assetPath = request.assetPath };
            try
            {
                Execute(request, response);
            }
            catch (Exception error)
            {
                response.error = "Unity could not process the " + (IsSceneOperation(request.operation) ? "Scene" : "Shader") +
                    " request: " + error.Message;
            }
            PublishHeartbeat();
            Publish(Path.Combine(Responses, id + ".json"), response);
        }

        private static void PublishHeartbeat()
        {
            Publish(Path.Combine(Queue, "status.json"), new Heartbeat { time = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() });
            nextHeartbeat = EditorApplication.timeSinceStartup + 1;
        }

        private static void Execute(Request request, Response response)
        {
            if (!PrepareInclude(request, response, out var includeSource))
                return;
            if (includeSource != null)
                AssetDatabase.Refresh(ImportAssetOptions.ForceSynchronousImport);
            if (request.operation == "compileCompute")
            {
                ExecuteCompute(request, response, includeSource);
                return;
            }
            if (IsSceneOperation(request.operation))
            {
                ExecuteScene(request, response);
                return;
            }
            if (!Validate(request, out var source, out var materialSource, out var meshSource))
            {
                response.error = "Invalid operation, pass, keywords, SHA-256, or project-local Shader or Material path.";
                return;
            }

            response.sourceSha256 = Hash(source);
            if (!string.IsNullOrEmpty(request.sourceSha256) && request.sourceSha256 != response.sourceSha256)
            {
                response.error = "The Shader file changed after the request was created.";
                return;
            }
            if (includeSource != null)
                AssetDatabase.ImportAsset(request.includeAssetPath, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);

            if (request.operation == "materials")
            {
                ReadMaterials(request, response, source);
                return;
            }
            if (meshSource != null && !MatchesSource(meshSource, request.mesh.sha256, MeshPreviewRenderer.MaxMeshBytes))
            {
                response.error = "The Mesh asset changed or exceeded the supported size after the request was created.";
                return;
            }
            if (request.operation == "meshes")
            {
                var entries = new List<MeshPreviewInfo>();
                foreach (var entry in MeshPreviewRenderer.ReadMeshes(request.mesh.assetPath))
                    entries.Add(MeshPreviewRenderer.Describe(entry.Key, entry.Value));
                if (!MatchesSource(source, response.sourceSha256) ||
                    !MatchesSource(meshSource, request.mesh.sha256, MeshPreviewRenderer.MaxMeshBytes))
                {
                    response.error = "The Shader or Mesh asset changed during enumeration.";
                    return;
                }
                response.mesh = request.mesh;
                response.meshes = entries.ToArray();
                response.ok = true;
                return;
            }

            AssetDatabase.ImportAsset(request.assetPath, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(request.assetPath);
            if (shader == null)
            {
                response.error = "Unity could not load the Shader asset.";
                return;
            }
            response.diagnostics = Messages(shader, request.assetPath);
            Material savedMaterial = null;
            if (materialSource != null)
            {
                if (!MatchesSource(materialSource, request.materialSha256))
                {
                    response.error = "The saved Material changed after the request was created.";
                    return;
                }
                savedMaterial = AssetDatabase.LoadAssetAtPath<Material>(request.materialAssetPath);
                if (savedMaterial != null && EditorUtility.IsDirty(savedMaterial))
                {
                    response.error = "Save the Material in Unity before previewing it.";
                    return;
                }
                AssetDatabase.ImportAsset(request.materialAssetPath, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
                savedMaterial = AssetDatabase.LoadAssetAtPath<Material>(request.materialAssetPath);
                if (savedMaterial == null || savedMaterial.shader != shader)
                {
                    response.error = "The saved Material does not use the requested Shader.";
                    return;
                }
                if (EditorUtility.IsDirty(savedMaterial) || !MatchesSource(materialSource, request.materialSha256))
                {
                    response.error = "The Material changed while Unity was importing it.";
                    return;
                }
                response.materialAssetPath = request.materialAssetPath;
                response.materialSha256 = request.materialSha256;
            }
            var material = savedMaterial == null ? new Material(shader) : new Material(savedMaterial);
            material.hideFlags = HideFlags.HideAndDontSave;
            try
            {
                var passes = new List<Pass>();
                for (var index = 0; index < Math.Min(MaxPasses, material.passCount); index++)
                    passes.Add(new Pass { index = index, name = material.GetPassName(index) });
                response.passes = passes.ToArray();
                if (request.operation == "inspect")
                {
                    response.ok = true;
                    return;
                }

                if (request.operation != "renderMesh" && request.passIndex >= material.passCount)
                {
                    response.error = "The requested pass is unavailable in this Shader.";
                    return;
                }

                if (savedMaterial != null && request.keywords != null)
                    foreach (var keyword in material.enabledKeywords)
                        material.DisableKeyword(keyword);
                foreach (var name in request.keywords ?? Array.Empty<string>())
                {
                    var keyword = shader.keywordSpace.FindKeyword(name);
                    if (!keyword.isValid)
                    {
                        response.error = "The Shader does not declare keyword " + name + ".";
                        return;
                    }
                    material.EnableKeyword(keyword);
                }
                response.keywords = material.shaderKeywords;
                if (request.operation == "renderMesh")
                {
                    RenderMesh(request, response, material);
                    return;
                }
                ShaderUtil.CompilePass(material, request.passIndex, true);
                response.diagnostics = Messages(shader, request.assetPath);
                response.compiled = ShaderUtil.IsPassCompiled(material, request.passIndex) && !ShaderUtil.ShaderHasError(shader);
                if (!response.compiled)
                {
                    response.error = "Unity did not compile the requested Shader pass.";
                    return;
                }
                if (request.operation == "render")
                {
                    var input = savedMaterial != null && material.HasProperty("_MainTex")
                        ? material.GetTexture("_MainTex") : null;
                    response.preview = RenderPreview(material, request.passIndex, input ?? Texture2D.whiteTexture);
                }
                response.ok = true;
            }
            finally
            {
                UnityEngine.Object.DestroyImmediate(material);
                var shaderCurrent = MatchesSource(source, response.sourceSha256);
                var materialCurrent = savedMaterial == null ||
                    (!EditorUtility.IsDirty(savedMaterial) && MatchesSource(materialSource, request.materialSha256));
                var meshCurrent = meshSource == null || MatchesSource(meshSource, request.mesh.sha256, MeshPreviewRenderer.MaxMeshBytes);
                var includeCurrent = includeSource == null || MatchesSource(includeSource, request.includeSha256);
                if (!shaderCurrent || !materialCurrent || !meshCurrent || !includeCurrent)
                {
                    response.ok = false;
                    response.compiled = false;
                    response.error = !shaderCurrent ? "The Shader source changed during the request." :
                        !includeCurrent ? "The shader include changed during compilation." :
                        !materialCurrent ? "The Material changed during the request." : "The Mesh asset changed during the request.";
                    response.diagnostics = null;
                    response.preview = null;
                }
            }
        }

        private static bool IsSceneOperation(string operation) => operation == "sceneCameras" || operation == "renderScene";

        private static bool PrepareInclude(Request request, Response response, out string source)
        {
            source = null;
            if (request.includeAssetPath == null && request.includeSha256 == null)
                return true;
            if ((request.operation != "inspect" && request.operation != "compile" && request.operation != "compileCompute") ||
                !IsPublicAssetPath(request.includeAssetPath) || !HashPattern.IsMatch(request.includeSha256 ?? "") ||
                !Regex.IsMatch(request.includeAssetPath, @"\.(?:hlsl|cginc|hlslinc|hlsli|glslinc)\z", RegexOptions.IgnoreCase))
            {
                response.error = "Invalid shader include path or SHA-256.";
                return false;
            }
            foreach (var part in request.includeAssetPath.Split('/'))
                if (part.EndsWith(".") || part.EndsWith(" ") || Array.Exists(part.ToCharArray(), character => character < 32))
                {
                    response.error = "Invalid shader include path or SHA-256.";
                    return false;
                }
            source = Path.Combine(Project, request.includeAssetPath);
            if (MatchesSource(source, request.includeSha256))
                return true;
            response.error = "The shader include changed after the request was created.";
            return false;
        }

        private static void ExecuteCompute(Request request, Response response, string includeSource)
        {
            if (!IsProjectAssetPath(request.assetPath, ".compute") || !KeywordPattern.IsMatch(request.kernel ?? "") ||
                !HashPattern.IsMatch(request.sourceSha256 ?? "") || request.passIndex != int.MinValue || request.keywords != null ||
                request.materialAssetPath != null || request.materialSha256 != null ||
                request.mesh != null || request.camera != null || request.cameraId != null)
            {
                response.error = "Invalid Compute Kernel, SHA-256, or project-local Compute Shader path.";
                return;
            }

            var source = Path.Combine(Project, request.assetPath);
            if (!IsSafePath(source) || !File.Exists(source))
            {
                response.error = "The Compute Shader asset is unavailable.";
                return;
            }
            response.sourceSha256 = Hash(source);
            if (request.sourceSha256 != response.sourceSha256)
            {
                response.error = "The Compute Shader file changed after the request was created.";
                return;
            }

            if (includeSource != null)
                AssetDatabase.ImportAsset(request.includeAssetPath, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
            AssetDatabase.ImportAsset(request.assetPath, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
            var shader = AssetDatabase.LoadAssetAtPath<ComputeShader>(request.assetPath);
            if (shader == null)
            {
                response.error = "Unity could not load the Compute Shader asset.";
                return;
            }
            // Querying support compiles this kernel on the Editor's graphics device
            // without dispatching it. A fresh instance avoids reusing the imported
            // object's kernel result when only a conditional include changed.
            var probe = includeSource == null ? shader : UnityEngine.Object.Instantiate(shader);
            bool supported;
            Diagnostic[] diagnostics;
            try
            {
                supported = probe.HasKernel(request.kernel) && probe.IsSupported(probe.FindKernel(request.kernel));
                diagnostics = Messages(ShaderUtil.GetComputeShaderMessages(probe), request.assetPath, request.kernel);
            }
            finally
            {
                if (probe != shader) UnityEngine.Object.DestroyImmediate(probe);
            }
            if (!MatchesSource(source, response.sourceSha256) || includeSource != null && !MatchesSource(includeSource, request.includeSha256))
            {
                response.error = "The Compute Shader or shader include changed during compilation.";
                return;
            }
            response.kernel = request.kernel;
            response.diagnostics = diagnostics;
            response.compiled = supported && !Array.Exists(diagnostics, item => item.severity == "error");
            if (!response.compiled && diagnostics.Length == 0)
                response.error = "The selected Compute Kernel is unavailable on the Editor's graphics device.";
            response.ok = true;
        }

        private static void ExecuteScene(Request request, Response response)
        {
            var render = request.operation == "renderScene";
            if (!IsProjectAssetPath(request.assetPath, ".unity") || !HashPattern.IsMatch(request.sourceSha256 ?? "") ||
                request.passIndex != int.MinValue || request.keywords != null || request.materialAssetPath != null ||
                request.materialSha256 != null || request.mesh != null || request.camera != null ||
                (render ? !ScenePreviewRenderer.IsCameraId(request.cameraId) : request.cameraId != null))
            {
                response.error = "Invalid Scene path, SHA-256, or Camera ID.";
                return;
            }

            var source = Path.Combine(Project, request.assetPath);
            if (!MatchesSource(source, request.sourceSha256, ScenePreviewRenderer.MaxSceneBytes))
            {
                response.error = "The saved Scene is unavailable, changed, or exceeds the 64 MiB preview limit.";
                return;
            }
            response.sourceSha256 = request.sourceSha256;
            if (render)
            {
                Texture2D pixels = null;
                try
                {
                    pixels = ScenePreviewRenderer.Render(request.assetPath, request.cameraId, PreviewSize);
                    response.preview = EncodePreview(pixels);
                    response.cameraId = request.cameraId;
                }
                finally
                {
                    if (pixels != null)
                        UnityEngine.Object.DestroyImmediate(pixels);
                }
            }
            else response.cameras = ScenePreviewRenderer.List(request.assetPath);

            if (!MatchesSource(source, request.sourceSha256, ScenePreviewRenderer.MaxSceneBytes))
            {
                response.error = "The saved Scene changed during the request.";
                response.preview = null;
                response.cameras = null;
                return;
            }
            response.ok = true;
        }

        private static void RenderMesh(Request request, Response response, Material material)
        {
            var selection = request.mesh;
            var camera = request.camera ?? new MeshPreviewCamera();
            if (!material.shader.isSupported || material.passCount == 0 || ShaderUtil.ShaderHasError(material.shader))
            {
                response.error = "The Shader is unavailable for mesh preview in the current render pipeline.";
                return;
            }

            Mesh mesh = null;
            Texture2D pixels = null;
            var generated = !string.IsNullOrEmpty(selection.primitive);
            try
            {
                if (generated) mesh = MeshPreviewRenderer.BuildPrimitive(selection.primitive);
                else
                {
                    var entries = MeshPreviewRenderer.ReadMeshes(selection.assetPath);
                    if (string.IsNullOrEmpty(selection.localId) && entries.Count == 1)
                        foreach (var entry in entries)
                            selection.localId = entry.Key;
                    if (string.IsNullOrEmpty(selection.localId) || !entries.TryGetValue(selection.localId, out mesh))
                    {
                        response.error = "The requested Mesh is unavailable. Choose a Mesh subasset from the asset.";
                        return;
                    }
                }
                pixels = MeshPreviewRenderer.Render(mesh, selection.subMeshIndex, material, camera, PreviewSize);
                response.diagnostics = Messages(material.shader, request.assetPath);
                if (ShaderUtil.ShaderHasError(material.shader))
                {
                    response.error = "Unity reported a Shader compile error while rendering the Mesh.";
                    return;
                }
                response.preview = EncodePreview(pixels);
                response.compiled = true;
                response.mesh = selection;
                response.camera = camera;
                response.ok = true;
            }
            finally
            {
                if (pixels != null) UnityEngine.Object.DestroyImmediate(pixels);
                if (generated && mesh != null) UnityEngine.Object.DestroyImmediate(mesh);
            }
        }

        private static Preview EncodePreview(Texture2D pixels)
        {
            if (pixels == null || pixels.width != PreviewSize || pixels.height != PreviewSize)
                throw new InvalidOperationException("Unity did not produce a 128 × 128 preview.");
            var png = pixels.EncodeToPNG();
            if (png == null || png.Length == 0 || png.Length > PreviewPngBytes)
                throw new InvalidOperationException("Unity could not encode the preview within its size limit.");
            return new Preview { width = PreviewSize, height = PreviewSize, pngBase64 = Convert.ToBase64String(png) };
        }

        private static Preview RenderPreview(Material material, int passIndex, Texture input)
        {
            const int size = PreviewSize;
            if (SystemInfo.graphicsDeviceType == UnityEngine.Rendering.GraphicsDeviceType.Null ||
                !SystemInfo.SupportsRenderTextureFormat(RenderTextureFormat.ARGB32))
                throw new InvalidOperationException("Shader previews require a graphics device with an ARGB32 render target.");

            var previousTarget = RenderTexture.active;
            var previousSrgb = GL.sRGBWrite;
            RenderTexture target = null;
            Texture2D pixels = null;
            try
            {
                target = RenderTexture.GetTemporary(size, size, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
                if (!target.IsCreated() && !target.Create())
                    throw new InvalidOperationException("Unity could not create the preview render target.");
                RenderTexture.active = target;
                GL.sRGBWrite = QualitySettings.activeColorSpace == ColorSpace.Linear;
                GL.Clear(false, true, Color.clear);
                Graphics.Blit(input, target, material, passIndex);

                RenderTexture.active = target;
                pixels = new Texture2D(size, size, TextureFormat.RGBA32, false) { hideFlags = HideFlags.HideAndDontSave };
                pixels.ReadPixels(new Rect(0, 0, size, size), 0, 0, false);
                return EncodePreview(pixels);
            }
            finally
            {
                GL.sRGBWrite = previousSrgb;
                RenderTexture.active = previousTarget;
                if (pixels != null)
                    UnityEngine.Object.DestroyImmediate(pixels);
                if (target != null)
                    RenderTexture.ReleaseTemporary(target);
            }
        }

        private static void ReadMaterials(Request request, Response response, string source)
        {
            const int selectionLimit = 256;
            const int materialLimit = 32;
            const int keywordLimit = 64;
            var shader = AssetDatabase.LoadAssetAtPath<Shader>(request.assetPath);
            if (shader == null)
            {
                response.error = "Unity has not imported the requested Shader asset.";
                return;
            }

            var selected = Selection.objects;
            if (selected.Length > selectionLimit)
            {
                response.error = "The Unity selection contains too many objects.";
                return;
            }

            var seen = new HashSet<Material>();
            var matches = new List<SelectedMaterial>();
            foreach (var material in EnumerateSelectedMaterials(selected))
            {
                if (material == null || material.shader != shader || !seen.Add(material))
                    continue;

                if (matches.Count >= materialLimit)
                {
                    response.error = "The Unity selection contains too many matching Materials.";
                    return;
                }

                var keywords = new SortedSet<string>(StringComparer.Ordinal);
                foreach (var keyword in material.enabledKeywords)
                {
                    if (!keyword.isValid || !KeywordPattern.IsMatch(keyword.name) || keywords.Count >= keywordLimit)
                    {
                        response.error = "The selected Material has too many or unsupported enabled local keywords.";
                        return;
                    }
                    keywords.Add(keyword.name);
                }

                var assetPath = AssetDatabase.GetAssetPath(material);
                if (!IsPublicAssetPath(assetPath))
                    assetPath = "";
                var name = material.name ?? "";
                matches.Add(new SelectedMaterial
                {
                    name = name.Length > 256 ? name.Substring(0, 256) : name,
                    assetPath = assetPath,
                    keywords = new List<string>(keywords).ToArray()
                });
            }

            if (!IsSafePath(source) || response.sourceSha256 != Hash(source))
            {
                response.error = "The Shader source changed during the request.";
                return;
            }

            response.materials = matches.ToArray();
            response.ok = true;
        }

        private static IEnumerable<Material> EnumerateSelectedMaterials(UnityEngine.Object[] selected)
        {
            foreach (var item in selected)
            {
                if (item is Material direct)
                    yield return direct;
                else if (item is GameObject gameObject)
                    foreach (var renderer in gameObject.GetComponents<Renderer>())
                        foreach (var material in renderer.sharedMaterials)
                            yield return material;
            }
        }

        private static bool IsPublicAssetPath(string asset)
        {
            if (string.IsNullOrEmpty(asset) || asset.Length > 1024 ||
                (!asset.StartsWith("Assets/", StringComparison.Ordinal) && !asset.StartsWith("Packages/", StringComparison.Ordinal)) ||
                asset.IndexOfAny(new[] { '\\', ':', '\0', '\r', '\n' }) >= 0)
                return false;

            foreach (var part in asset.Split('/'))
                if (part.Length == 0 || part == "." || part == "..")
                    return false;
            return true;
        }

        private static bool IsProjectAssetPath(string asset, string extension)
        {
            if (!IsPublicAssetPath(asset) || !asset.StartsWith("Assets/", StringComparison.Ordinal) ||
                !asset.EndsWith(extension, StringComparison.OrdinalIgnoreCase))
                return false;
            foreach (var character in asset)
                if (character < 32)
                    return false;
            foreach (var part in asset.Split('/'))
                if (part.EndsWith(".") || part.EndsWith(" "))
                    return false;
            return true;
        }

        private static bool Validate(Request request, out string source, out string materialSource, out string meshSource)
        {
            source = null;
            materialSource = null;
            meshSource = null;
            var asset = request.assetPath;
            var meshOperation = request.operation == "renderMesh" || request.operation == "meshes";
            if ((request.operation != "inspect" && request.operation != "compile" &&
                 request.operation != "materials" && request.operation != "render" && !meshOperation) ||
                (meshOperation ? request.passIndex != int.MinValue : request.passIndex < 0 || request.passIndex >= MaxPasses) ||
                !IsProjectAssetPath(asset, ".shader") || request.cameraId != null || request.kernel != null)
                return false;

            if (request.materialAssetPath != null || request.materialSha256 != null)
            {
                if ((request.operation != "render" && request.operation != "renderMesh") ||
                    !IsProjectAssetPath(request.materialAssetPath, ".mat") ||
                    !HashPattern.IsMatch(request.materialSha256 ?? ""))
                    return false;
                materialSource = Path.Combine(Project, request.materialAssetPath);
                if (!IsSafePath(materialSource) || !File.Exists(materialSource))
                    return false;
            }
            if (meshOperation)
            {
                var mesh = request.mesh;
                if (mesh == null || mesh.subMeshIndex < 0 || mesh.subMeshIndex >= MeshPreviewRenderer.MaxSubMeshes ||
                    (request.camera != null && (request.operation != "renderMesh" || !request.camera.Valid)))
                    return false;
                if (!string.IsNullOrEmpty(mesh.primitive))
                {
                    if (request.operation != "renderMesh" || !MeshPreviewRenderer.IsPrimitive(mesh.primitive) || mesh.subMeshIndex != 0 ||
                        !string.IsNullOrEmpty(mesh.assetPath) || !string.IsNullOrEmpty(mesh.sha256) || !string.IsNullOrEmpty(mesh.localId))
                        return false;
                }
                else
                {
                    var extension = Path.GetExtension(mesh.assetPath) ?? "";
                    if (!MeshPreviewRenderer.IsMeshExtension(extension) || !IsProjectAssetPath(mesh.assetPath, extension) ||
                        !HashPattern.IsMatch(mesh.sha256 ?? "") ||
                        (!string.IsNullOrEmpty(mesh.localId) && (!long.TryParse(mesh.localId, NumberStyles.AllowLeadingSign,
                            CultureInfo.InvariantCulture, out long localId) || localId.ToString(CultureInfo.InvariantCulture) != mesh.localId)) ||
                        (request.operation == "meshes" && (!string.IsNullOrEmpty(mesh.localId) || mesh.subMeshIndex != 0 || request.keywords != null)))
                        return false;
                    meshSource = Path.Combine(Project, mesh.assetPath);
                    if (!IsSafePath(meshSource) || !File.Exists(meshSource) ||
                        new FileInfo(meshSource).Length > MeshPreviewRenderer.MaxMeshBytes)
                        return false;
                }
            }
            else if (request.mesh != null || request.camera != null)
                return false;

            var hash = request.sourceSha256 ?? "";
            if ((request.operation == "compile" || request.operation == "render" || meshOperation || hash.Length > 0) && !HashPattern.IsMatch(hash))
                return false;
            if (request.keywords != null)
            {
                if (request.keywords.Length > 32)
                    return false;
                foreach (var keyword in request.keywords)
                    if (keyword == null || !KeywordPattern.IsMatch(keyword))
                        return false;
            }

            source = Path.Combine(Project, asset);
            return IsSafePath(source) && File.Exists(source);
        }

        private static Diagnostic[] Messages(Shader shader, string asset)
        {
            return Messages(ShaderUtil.GetShaderMessages(shader), asset);
        }

        private static Diagnostic[] Messages(ShaderMessage[] messages, string asset, string kernel = null)
        {
            var items = new List<Diagnostic>();
            foreach (var item in messages)
            {
                if (items.Count >= 100)
                    break;
                if (kernel != null)
                {
                    var match = KernelMessage.Match(item.message ?? "");
                    if (match.Success && !string.Equals(match.Groups[1].Value, kernel, StringComparison.Ordinal))
                        continue;
                }
                items.Add(new Diagnostic {
                    file = string.IsNullOrEmpty(item.file) ? asset : item.file,
                    line = Math.Max(1, item.line),
                    message = item.message,
                    severity = item.severity.ToString().Equals("Error", StringComparison.OrdinalIgnoreCase) ? "error" : "warning"
                });
            }
            return items.ToArray();
        }

        private static bool IsSafePath(string path)
        {
            var prefix = Project.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
            var full = Path.GetFullPath(path);
            if (!full.StartsWith(prefix, StringComparison.Ordinal))
                return false;
            var cursor = Project;
            foreach (var part in full.Substring(prefix.Length).Split(Path.DirectorySeparatorChar))
            {
                cursor = Path.Combine(cursor, part);
                try
                {
                    if ((File.GetAttributes(cursor) & FileAttributes.ReparsePoint) != 0)
                        return false;
                }
                catch (FileNotFoundException) { }
                catch (DirectoryNotFoundException) { }
            }
            return true;
        }

        private static byte[] ReadBounded(string file, int maximum)
        {
            using (var input = File.OpenRead(file))
            {
                if (input.Length > maximum)
                    throw new IOException("The file exceeds its size limit.");
                var data = new byte[(int)input.Length];
                var offset = 0;
                while (offset < data.Length)
                {
                    var count = input.Read(data, offset, data.Length - offset);
                    if (count == 0)
                        throw new IOException("The file changed while it was being read.");
                    offset += count;
                }
                if (input.ReadByte() != -1)
                    throw new IOException("The file grew while it was being read.");
                return data;
            }
        }

        private static string Hash(string file)
        {
            using (var digest = SHA256.Create())
                return BitConverter.ToString(digest.ComputeHash(ReadBounded(file, SourceBytes))).Replace("-", "").ToLowerInvariant();
        }

        private static bool MatchesSource(string file, string expected, int maximum = SourceBytes)
        {
            try
            {
                if (!IsSafePath(file))
                    return false;
                if (maximum == SourceBytes)
                    return expected == Hash(file);
                using (var digest = SHA256.Create())
                using (var stream = File.OpenRead(file))
                {
                    long size = stream.Length;
                    if (size > maximum)
                        return false;
                    var buffer = new byte[64 * 1024];
                    int count;
                    while ((count = stream.Read(buffer, 0, buffer.Length)) > 0)
                    {
                        if (stream.Position > size)
                            return false;
                        digest.TransformBlock(buffer, 0, count, null, 0);
                    }
                    if (stream.Position != size || stream.Length != size)
                        return false;
                    digest.TransformFinalBlock(Array.Empty<byte>(), 0, 0);
                    return expected == BitConverter.ToString(digest.Hash).Replace("-", "").ToLowerInvariant();
                }
            }
            catch (IOException) { return false; }
            catch (UnauthorizedAccessException) { return false; }
        }

        private static void Publish(string path, object data)
        {
            if (!IsSafePath(path))
                return;
            var temporary = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                using (var output = new StreamWriter(new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None), Utf8))
                    output.Write(JsonUtility.ToJson(data));
                if (File.Exists(path))
                    File.Replace(temporary, path, null);
                else
                    File.Move(temporary, path);
            }
            finally
            {
                if (File.Exists(temporary))
                    File.Delete(temporary);
            }
        }

        private static void RemoveExpiredResponses()
        {
            var cutoff = DateTime.UtcNow.AddMinutes(-5);
            var examined = 0;
            foreach (var file in Directory.EnumerateFiles(Responses, "*.json"))
            {
                if (++examined > 32)
                    break;
                if (IdPattern.IsMatch(Path.GetFileNameWithoutExtension(file)) && IsSafePath(file) &&
                    File.GetLastWriteTimeUtc(file) < cutoff)
                    File.Delete(file);
            }
        }
    }
}
