from enum import IntFlag
import json
import os
from pathlib import Path
import runpy
import struct
from types import SimpleNamespace
import zlib

fixtures = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'test_replay.py'))
trace = []
mock = fixtures['backend'](trace)
original_open = mock.OpenCaptureFile


def open_file():
    capture = original_open()
    original_capture = capture.OpenCapture

    def open_capture(*args):
        result, controller = original_capture(*args)
        earlier = controller.GetRootActions()
        earlier[0].children[0].numInstances = 2
        earlier[0].children[0].numIndices = 105
        later = [fixtures['action'](i) for i in range(8, 158)]
        if os.environ.get('ADA_RENDERDOC_FILTER_FIXTURE') == '1':
            earlier[0].flags = ActionFlags.PushMarker
            earlier[0].children[0].flags = ActionFlags.Drawcall
            earlier[1].flags = ActionFlags.Dispatch
            for action in later:
                action.flags = ActionFlags.Drawcall
        if os.environ.get('ADA_RENDERDOC_SHADER_FILTER_FIXTURE') == '1':
            from bound_shader_fixture import install
            install(controller, earlier, later, mock.ResultCode.Succeeded)
        controller.GetRootActions = lambda: earlier + later
        texture = controller.GetTextures()[0]
        texture.arraysize = 2
        state = controller.GetPipelineState()
        if os.environ.get('ADA_RENDERDOC_VERTEX_FIXTURE') == '1':
            shader = state.GetShader
            entry_point = state.GetShaderEntryPoint
            read_only = state.GetReadOnlyResources
            state.GetShader = lambda stage: 'Shader/2' if stage == mock.ShaderStage.Vertex else shader(stage)
            state.GetShaderEntryPoint = lambda stage: 'vert' if stage == mock.ShaderStage.Vertex else entry_point(stage)
            state.GetReadOnlyResources = lambda stage, only: [] if stage == mock.ShaderStage.Vertex else read_only(stage, only)
        for bound in state.GetReadOnlyResources(4, True):
            bound.descriptor.firstMip = 1
            bound.descriptor.firstSlice = 1
        if os.environ.get('ADA_RENDERDOC_PIXEL_FIXTURE') == '1':
            texture.format = SimpleNamespace(Name=lambda: 'R32G32B32A32_FLOAT',
                                             compType=CompType.Float, compCount=4, compByteWidth=4,
                                             Special=lambda: False)
            texture.msSamp = 1
            texture.dimension = 2
            texture.creationFlags = 0
            controller.GetFatalErrorStatus = lambda: mock.ResultCode.Succeeded
            controller.PickPixel = pick_pixel
        controller.SaveTexture = save_texture
        state.GetShaderReflection = lambda stage: SimpleNamespace(
            outputSignature=[SimpleNamespace(systemValue='Position', varType='Float', compCount=4)])
        state.MultiviewBroadcastCount = lambda: 2
        state.IsRestartEnabled = lambda: False
        controller.GetPostVSData = post_vs
        controller.GetBufferData = buffer_bytes
        if os.environ.get('ADA_RENDERDOC_DEBUG_SOURCE'):
            from shader_debug_fixture import install
            install(controller, state, trace, os.environ['ADA_RENDERDOC_DEBUG_SOURCE'])
        return result, controller

    capture.OpenCapture = open_capture
    return capture


def post_vs(instance, view, stage):
    trace.append(('vertices', instance, view, stage))
    vertex_resource = 'VSOut/{}/{}'.format(instance, view)
    return SimpleNamespace(status='', vertexResourceId=vertex_resource, vertexByteOffset=8,
                           vertexByteStride=16, vertexByteSize=105 * 16, numIndices=105,
                           unproject=True, indexResourceId='Null', indexByteOffset=0,
                           indexByteStride=0, indexByteSize=0, baseVertex=0, allowRestart=False,
                           restartIndex=0)


def buffer_bytes(resource, byte_offset, length):
    prefix, instance, view = resource.split('/')
    assert prefix == 'VSOut' and byte_offset >= 8 and (byte_offset - 8) % 16 == 0 and length == 16
    row = (byte_offset - 8) // 16
    assert 0 <= row < 105
    return struct.pack('<4f', row, int(instance), int(view), 1)


def pick_pixel(resource, x, y, subresource, type_cast):
    assert resource == 'Texture/1' and type_cast == CompType.Typeless
    trace.append(('pick-pixel', resource, x, y, subresource.mip, subresource.slice, subresource.sample))
    assert 0 <= x < (48 >> subresource.mip) and 0 <= y < (24 >> subresource.mip)
    return SimpleNamespace(floatValue=[-0.5, x + 0.125, y + 0.25, subresource.slice + 0.5])


def save_texture(options, filename):
    trace.append(('texture', options.mip, options.slice.sliceIndex))
    width, height = 48 >> options.mip, 24 >> options.mip
    pixel = b'\xff\x00\x00\xff' if options.slice.sliceIndex else b'\x00\x00\xff\xff'

    def chunk(name, data):
        return struct.pack('>I', len(data)) + name + data + struct.pack('>I', zlib.crc32(name + data))

    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 6, 0, 0, 0))
    png += chunk(b'IDAT', zlib.compress((b'\x00' + pixel * width) * height)) + chunk(b'IEND', b'')
    Path(filename).write_bytes(png)
    return mock.ResultCode.Succeeded


def shutdown_replay():
    trace.append('shutdown')
    Path(os.environ['ADA_RENDERDOC_TRACE']).write_text(json.dumps(trace), encoding='utf-8')


globals().update(vars(mock))
OpenCaptureFile = open_file
ShutdownReplay = shutdown_replay
TextureSave = lambda: SimpleNamespace(slice=SimpleNamespace(sliceIndex=0))
FileType = SimpleNamespace(PNG='PNG')

ShaderBuiltin = SimpleNamespace(Position='Position')
VarType = SimpleNamespace(Float='Float')
MeshDataStage = SimpleNamespace(VSOut='VSOut')
if os.environ.get('ADA_RENDERDOC_DEBUG_SOURCE'):
    from shader_debug_fixture import ActionFlags
    DebugPixelInputs = lambda: SimpleNamespace(sample=0xffffffff, primitive=0xffffffff, view=0xffffffff)
elif os.environ.get('ADA_RENDERDOC_SHADER_FILTER_FIXTURE') == '1':
    from bound_shader_fixture import ActionFlags, ShaderStage
elif os.environ.get('ADA_RENDERDOC_FILTER_FIXTURE') == '1':
    class ActionFlags(IntFlag):
        Drawcall = 1
        Dispatch = 2
        PushMarker = 4

if os.environ.get('ADA_RENDERDOC_PIXEL_FIXTURE') == '1':
    CompType = SimpleNamespace(Typeless='Typeless', Float='Float', UNorm='UNorm', SNorm='SNorm',
                               UInt='UInt', SInt='SInt', Depth='Depth', UNormSRGB='UNormSRGB')
    TextureCategory = SimpleNamespace(DepthTarget=1)
    Subresource = lambda mip=0, slice=0, sample=0: SimpleNamespace(mip=mip, slice=slice, sample=sample)
