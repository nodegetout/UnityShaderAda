using System;
using System.Collections.Generic;
using System.Globalization;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

namespace Nodegetout.UnityShaderAda
{
    [Serializable]
    internal sealed class MeshPreviewSelection
    {
        public string primitive;
        public string assetPath;
        public string sha256;
        public string localId;
        public int subMeshIndex;
    }

    [Serializable]
    internal sealed class MeshPreviewCamera
    {
        public int azimuth = 25;
        public int elevation = 20;
        public int fieldOfView = 32;

        internal bool Valid => azimuth >= -180 && azimuth <= 180 && elevation >= -85 && elevation <= 85 &&
            fieldOfView >= 15 && fieldOfView <= 90;
    }

    [Serializable]
    internal sealed class MeshPreviewInfo
    {
        public string name;
        public string localId;
        public int subMeshCount;
        public bool isMain;
    }

    internal static class MeshPreviewRenderer
    {
        internal const int MaxMeshBytes = 64 * 1024 * 1024;
        internal const int MaxSubMeshes = 256;
        private const int MaxMeshCount = 64;
        private const int MaxVertices = 1000000;
        private const int MaxIndices = 3000000;

        internal static bool IsPrimitive(string name) => name == "sphere" || name == "cube" || name == "quad";

        internal static bool IsMeshExtension(string extension) =>
            extension.Equals(".asset", StringComparison.OrdinalIgnoreCase) ||
            extension.Equals(".fbx", StringComparison.OrdinalIgnoreCase) ||
            extension.Equals(".obj", StringComparison.OrdinalIgnoreCase) ||
            extension.Equals(".dae", StringComparison.OrdinalIgnoreCase);

        internal static SortedDictionary<string, Mesh> ReadMeshes(string assetPath)
        {
            AssetDatabase.ImportAsset(assetPath, ImportAssetOptions.ForceUpdate | ImportAssetOptions.ForceSynchronousImport);
            var result = new SortedDictionary<string, Mesh>(StringComparer.Ordinal);
            foreach (var asset in AssetDatabase.LoadAllAssetsAtPath(assetPath))
            {
                if (!(asset is Mesh mesh) || mesh.subMeshCount <= 0 || mesh.subMeshCount > MaxSubMeshes ||
                    !AssetDatabase.TryGetGUIDAndLocalFileIdentifier(mesh, out string _, out long localId))
                    continue;
                if (result.Count >= MaxMeshCount)
                    throw new InvalidOperationException("The asset contains more than 64 previewable meshes.");
                result.Add(localId.ToString(CultureInfo.InvariantCulture), mesh);
            }
            return result;
        }

        internal static MeshPreviewInfo Describe(string id, Mesh mesh)
        {
            var name = string.IsNullOrEmpty(mesh.name) ? "Mesh " + id : mesh.name;
            return new MeshPreviewInfo
            {
                name = name.Length <= 256 ? name : name.Substring(0, 256),
                localId = id,
                subMeshCount = mesh.subMeshCount,
                isMain = AssetDatabase.IsMainAsset(mesh)
            };
        }

        internal static Texture2D Render(Mesh mesh, int subMesh, Material material, MeshPreviewCamera view, int size)
        {
            if (SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null)
                throw new InvalidOperationException("Mesh previews require a graphics device.");
            if (subMesh < 0 || subMesh >= mesh.subMeshCount)
                throw new InvalidOperationException("The requested submesh is unavailable.");
            if (mesh.vertexCount <= 0 || mesh.vertexCount > MaxVertices || mesh.GetIndexCount(subMesh) == 0 ||
                mesh.GetIndexCount(subMesh) > MaxIndices)
                throw new InvalidOperationException("The mesh is empty or exceeds the preview geometry limit.");

            var bounds = mesh.bounds;
            float radius = bounds.extents.magnitude;
            if (!(radius > 0.0001f && radius < 100000f && bounds.center.sqrMagnitude < 1e12f))
                throw new InvalidOperationException("The mesh has unsupported preview bounds.");

            var previousTarget = RenderTexture.active;
            var previousSrgb = GL.sRGBWrite;
            var previousAsyncCompilation = ShaderUtil.allowAsyncCompilation;
            var utility = new PreviewRenderUtility();
            Texture2D pixels = null;
            try
            {
                var camera = utility.camera;
                float distance = radius / Mathf.Sin(view.fieldOfView * Mathf.Deg2Rad / 2f) * 1.12f;
                var rotation = Quaternion.Euler(view.elevation, view.azimuth, 0);
                camera.transform.SetPositionAndRotation(bounds.center + rotation * Vector3.back * distance, rotation);
                camera.fieldOfView = view.fieldOfView;
                camera.nearClipPlane = Mathf.Max(radius * 0.01f, distance - 1.25f * radius);
                camera.farClipPlane = distance + 1.25f * radius;
                camera.clearFlags = CameraClearFlags.SolidColor;
                camera.backgroundColor = Color.black;
                utility.ambientColor = new Color(0.25f, 0.25f, 0.25f);
                utility.lights[0].intensity = 1;
                utility.lights[0].transform.rotation = Quaternion.Euler(35, 25, 0);
                utility.lights[1].intensity = 0.35f;
                utility.lights[1].transform.rotation = Quaternion.Euler(315, 205, 0);

                utility.BeginStaticPreview(new Rect(0, 0, size, size));
                try
                {
                    ShaderUtil.allowAsyncCompilation = false;
                    utility.DrawMesh(mesh, Matrix4x4.identity, material, subMesh);
                    utility.Render(allowScriptableRenderPipeline: true, updatefov: false);
                }
                finally
                {
                    pixels = utility.EndStaticPreview();
                }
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
                try { utility.Cleanup(); }
                finally
                {
                    ShaderUtil.allowAsyncCompilation = previousAsyncCompilation;
                    GL.sRGBWrite = previousSrgb;
                    RenderTexture.active = previousTarget;
                }
            }
        }

        internal static Mesh BuildPrimitive(string name)
        {
            var mesh = new Mesh { name = "UnityShaderAda " + name, hideFlags = HideFlags.HideAndDontSave };
            try
            {
                if (name == "sphere") BuildSphere(mesh);
                else BuildPlanarFaces(mesh, name == "cube");
                return mesh;
            }
            catch
            {
                UnityEngine.Object.DestroyImmediate(mesh);
                throw;
            }
        }

        private static void BuildPlanarFaces(Mesh mesh, bool cube)
        {
            var corners = new[] { new Vector3(-0.5f, -0.5f, 0), new Vector3(-0.5f, 0.5f, 0),
                new Vector3(0.5f, 0.5f, 0), new Vector3(0.5f, -0.5f, 0) };
            var uvs = new[] { Vector2.zero, Vector2.up, Vector2.one, Vector2.right };
            var faceNormals = cube ? new[] { Vector3.back, Vector3.forward, Vector3.left, Vector3.right, Vector3.up, Vector3.down }
                : new[] { Vector3.back };
            var positions = new List<Vector3>();
            var normals = new List<Vector3>();
            var texCoords = new List<Vector2>();
            var triangles = new List<int>();
            foreach (var normal in faceNormals)
            {
                int start = positions.Count;
                var turn = Quaternion.FromToRotation(Vector3.back, normal);
                var center = cube ? 0.5f * normal : Vector3.zero;
                for (int index = 0; index < corners.Length; index++)
                {
                    positions.Add(center + turn * corners[index]);
                    normals.Add(normal);
                    texCoords.Add(uvs[index]);
                }
                triangles.AddRange(new[] { start, start + 1, start + 2, start, start + 2, start + 3 });
            }
            SetGeometry(mesh, positions, normals, texCoords, triangles);
        }

        private static void BuildSphere(Mesh mesh)
        {
            const int rings = 16;
            const int sectors = 24;
            const int stride = sectors + 1;
            var positions = new List<Vector3>();
            var normals = new List<Vector3>();
            var texCoords = new List<Vector2>();
            var triangles = new List<int>();
            for (int row = 0; row <= rings; row++)
            {
                float latitude = Mathf.PI * row / rings;
                for (int column = 0; column <= sectors; column++)
                {
                    float longitude = 2 * Mathf.PI * column / sectors;
                    var direction = new Vector3(Mathf.Sin(latitude) * Mathf.Sin(longitude), Mathf.Cos(latitude),
                        -Mathf.Sin(latitude) * Mathf.Cos(longitude));
                    positions.Add(0.5f * direction);
                    normals.Add(direction);
                    texCoords.Add(new Vector2((float)column / sectors, 1 - (float)row / rings));
                    if (row == rings || column == sectors)
                        continue;
                    int start = row * stride + column;
                    triangles.AddRange(new[] { start, start + 1, start + stride, start + 1, start + stride + 1, start + stride });
                }
            }
            SetGeometry(mesh, positions, normals, texCoords, triangles);
        }

        private static void SetGeometry(Mesh mesh, List<Vector3> positions, List<Vector3> normals, List<Vector2> texCoords, List<int> triangles)
        {
            mesh.SetVertices(positions);
            mesh.SetNormals(normals);
            mesh.SetUVs(0, texCoords);
            mesh.SetTriangles(triangles, 0);
            mesh.RecalculateTangents();
        }
    }
}
