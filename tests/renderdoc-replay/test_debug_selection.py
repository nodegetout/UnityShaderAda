import io
import json
import struct
import unittest

from test_replay import adapter, Record
from test_shader_debug import FakeReplay, state


class ShaderDebugSelectionTests(unittest.TestCase):
    def setUp(self):
        self.calls = []
        self.native = FakeReplay([[state(0, 0)], []])
        self.shader = Record(debugInfo=Record(debuggable=True, files=[]))
        self.buffer = Record(resourceId='OriginalIndices', byteStride=2, byteSize=12, byteOffset=6)
        self.raw = struct.pack('<H', 12)
        self.state = Record(MultiviewBroadcastCount=lambda: 2, GetIBuffer=lambda: self.buffer,
                            IsRestartEnabled=lambda: False, GetRestartIndex=lambda: 0xffffffff,
                            GetOutputTargets=lambda: [Record(resource='Output', firstMip=2, firstSlice=3)],
                            GetDepthTarget=lambda: Record(resource='Depth', firstMip=0, firstSlice=0),
                            GetShaderReflection=lambda stage: self.shader)
        self.replay = adapter.Replay()
        self.action = Record(eventId=7, flags=3, numIndices=3, numInstances=2, indexOffset=2, baseVertex=-4, vertexOffset=0)
        self.replay.native_actions = {7: self.action, 8: Record(flags=0)}
        self.replay.backend = Record(ResourceId=Record(Null=lambda: 'Null'),
                                     ActionFlags=Record(Drawcall=1, Indexed=2, MeshDispatch=4),
                                     ShaderStage=Record(Vertex='Vertex', Pixel='Pixel'),
                                     DebugPixelInputs=lambda: Record(sample=0xffffffff, primitive=0xffffffff, view=0xffffffff))
        self.replay.textures = {
            'Output': Record(width=80, height=40, depth=1, mips=4, arraysize=9, msSamp=4),
            'Depth': Record(width=20, height=10, depth=1, mips=1, arraysize=1, msSamp=1),
        }
        self.replay.controller = Record(
            SetFrameEvent=lambda *args: self.calls.append(('event', *args)),
            GetPipelineState=lambda: self.state,
            GetBufferData=self.buffer_read,
            DebugVertex=self.native.DebugVertex, DebugPixel=self.native.DebugPixel,
            ContinueDebug=self.native.ContinueDebug, FreeTrace=self.native.FreeTrace, Shutdown=lambda: None)

    def buffer_read(self, *args):
        self.calls.append(('read', *args))
        return self.raw

    def debug(self, stage, selection, **params):
        return self.replay.debug({'eventId': 7, 'stage': stage, 'selection': selection, **params})

    def test_indexed_and_nonindexed_original_draw_arguments(self):
        reply = self.debug('vertex', {'element': 1, 'instance': 1, 'view': 1})
        self.assertEqual(reply['eventId'], 7)
        self.assertEqual(self.calls, [('event', 7, False), ('read', 'OriginalIndices', 12, 2)])
        self.assertEqual(self.native.selected, ('vertex', 1, 1, 8, 1))
        self.assertEqual(self.native.freed, [self.native.trace])

        self.native.batches = iter([[state(0, 0)], []])
        self.action.flags = 1
        self.action.vertexOffset = 11
        self.calls.clear()
        self.debug('vertex', {'element': 2})
        self.assertEqual(self.calls, [('event', 7, False)])
        self.assertEqual(self.native.selected, ('vertex', 2, 0, 2, 0))

    def test_invalid_vertex_selections_never_start_debug(self):
        for selection in ({'element': 3}, {'element': 1, 'view': 2}, {'element': 1, 'instance': 2},
                          {'element': 1, 'index': 0}):
            with self.subTest(selection=selection), self.assertRaises(adapter.ReplayError):
                self.debug('vertex', selection)
        self.assertIsNone(self.native.selected)
        self.state.IsRestartEnabled = lambda: True
        self.raw = b'\xff\xff'
        with self.assertRaisesRegex(adapter.ReplayError, 'primitive restart'):
            self.debug('vertex', {'element': 1})
        self.raw = struct.pack('<H', 3)
        with self.assertRaisesRegex(adapter.ReplayError, 'invalid vertex index'):
            self.debug('vertex', {'element': 1})
        self.buffer.byteSize = 6
        with self.assertRaisesRegex(adapter.ReplayError, 'outside the original index buffer'):
            self.debug('vertex', {'element': 1})
        self.assertIsNone(self.native.selected)

    def test_pixel_uses_matching_attachment_mip_and_first_slice(self):
        selection = {'resourceId': 'Output', 'mip': 2, 'slice': 3, 'x': 19, 'y': 9, 'sample': 3, 'primitive': 4}
        for changes in ({'mip': 1}, {'slice': 4}, {'x': 20}, {'y': 10}, {'sample': 4}, {'view': 1}):
            with self.subTest(changes=changes), self.assertRaises(adapter.ReplayError):
                self.debug('pixel', {**selection, **changes})
        self.assertIsNone(self.native.selected)
        self.assertEqual(self.debug('pixel', selection)['eventId'], 7)
        self.assertEqual(self.native.selected, ('pixel', 19, 9, 3, 4, 0))

        self.native.batches = iter([[state(0, 0)], []])
        self.debug('pixel', {'resourceId': 'Depth', 'mip': 0, 'slice': 0, 'x': 0, 'y': 0})
        self.assertEqual(self.native.selected, ('pixel', 0, 0, 0xffffffff, 0xffffffff, 0))

    def test_debug_protocol_dispatch_and_errors(self):
        request = io.BytesIO(b'{"id":"1","method":"debug","params":{"eventId":7,"stage":"vertex","selection":{"element":0},"maxSteps":1}}\n')
        output = io.StringIO()
        adapter.serve(request, output, self.replay)
        envelope = json.loads(output.getvalue())
        self.assertTrue(envelope['ok'])
        self.assertEqual(envelope['result']['eventId'], 7)
        self.assertEqual(envelope['result']['stage'], 'vertex')
        self.assertTrue(envelope['result']['truncated'])
        self.assertFalse(self.replay.native_actions)
