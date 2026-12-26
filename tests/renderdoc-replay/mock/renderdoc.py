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
        controller.GetRootActions = lambda: earlier + [fixtures['action'](i) for i in range(8, 158)]
        texture = controller.GetTextures()[0]
        texture.arraysize = 2
        state = controller.GetPipelineState()
        for bound in state.GetReadOnlyResources(4, True):
            bound.descriptor.firstMip = 1
            bound.descriptor.firstSlice = 1
        controller.SaveTexture = save_texture
        return result, controller

    capture.OpenCapture = open_capture
    return capture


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
