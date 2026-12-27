void Adjust(inout appdata_full vertex)
{
    vertex.vertex.xyz += vertex.normal * 0.01;
}

void Tint(Input data, SurfaceOutput output, inout fixed4 color)
{
    color.rgb *= output.Albedo;
}
