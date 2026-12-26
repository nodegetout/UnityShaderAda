import io
import json
import struct
import unittest

from test_replay import adapter, Record


class VertexReplayTests(unittest.TestCase):
    def setUp(self):
        self.calls = []
        self.mesh = Record(status='', vertexResourceId='vertices', vertexByteOffset=8,
                           vertexByteStride=24, vertexByteSize=72, numIndices=3, unproject=True,
                           indexResourceId=None, indexByteOffset=4, indexByteStride=2,
                           indexByteSize=6, baseVertex=0, allowRestart=True, restartIndex=0xffffffff)
        self.position = Record(systemValue='position', varType='float', compCount=4)
        self.state = Record(MultiviewBroadcastCount=lambda: 2, IsRestartEnabled=lambda: False,
                            GetShaderReflection=lambda stage: Record(
                                outputSignature=[Record(systemValue='other'), self.position]))
        vertices = b''.join(struct.pack('<4f8x', i, -i, i / 2, 1) for i in range(3))
        self.buffers = {'vertices': b'V' * 8 + vertices, 'indices': b'I' * 4 + struct.pack('<3H', 3, 1, 3)}
        self.replay = adapter.Replay()
        self.replay.events = {7}
        self.replay.actions = [{'eventId': 7, 'instanceCount': 3}]
        self.replay.backend = Record(ResourceId=Record(Null=lambda: None),
                                     ShaderStage=Record(Vertex='vertex'),
                                     ShaderBuiltin=Record(Position='position'),
                                     VarType=Record(Float='float'), MeshDataStage=Record(VSOut='vs-out'))
        self.replay.controller = Record(
            SetFrameEvent=lambda *args: self.calls.append(('event', *args)),
            GetPipelineState=lambda: self.state,
            GetPostVSData=lambda *args: self.calls.append(('mesh', *args)) or self.mesh,
            GetBufferData=self.read_buffer, Shutdown=lambda: None)

    def read_buffer(self, resource, offset, length):
        self.calls.append((resource, offset, length))
        return self.buffers[resource][offset:offset + length]

    def read(self, **overrides):
        return adapter.read_vertices(self.replay, {'eventId': 7, **overrides}, adapter.integer, adapter.ReplayError)

    def test_page_for_exact_instance_and_view(self):
        reply = self.read(offset=1, limit=1, instance=1, view=1)
        self.assertEqual(reply, {
            'eventId': 7, 'instance': 1, 'view': 1, 'stage': 'vs-out', 'indexed': False,
            'offset': 1, 'total': 3, 'nextOffset': 2,
            'rows': [{'element': 1, 'vertex': 1, 'index': None, 'position': [1, -1, .5, 1]}],
        })
        self.assertEqual(self.calls, [('event', 7, False), ('mesh', 1, 1, 'vs-out'), ('vertices', 32, 16)])
        self.calls.clear()
        self.assertEqual(self.read(offset=3)['rows'], [])
        self.assertEqual(self.calls, [('event', 7, False), ('mesh', 0, 0, 'vs-out')])

    def test_index_buffer_offset_negative_base_and_duplicate_vertex(self):
        self.mesh.indexResourceId = 'indices'
        self.mesh.baseVertex = -1
        reply = self.read()
        self.assertEqual([row['index'] for row in reply['rows']], [3, 1, 3])
        self.assertEqual([row['vertex'] for row in reply['rows']], [2, 0, 2])
        self.assertEqual(reply['rows'][2]['position'], [2, -2, 1, 1])
        self.assertEqual(self.calls[2:], [('indices', 4, 6), ('vertices', 56, 16), ('vertices', 8, 16)])

    def test_bounds_are_enforced_before_buffer_read(self):
        for values, code in [
            ({'eventId': 8}, 'unknown_event'), ({'limit': 129}, 'invalid_request'),
            ({'instance': 3}, 'invalid_request'), ({'view': 2}, 'invalid_request'),
            ({'offset': 4}, 'invalid_request'), ({'view': True}, 'invalid_request'),
            ({'resourceId': 'vertices'}, 'invalid_request'),
        ]:
            with self.subTest(values=values), self.assertRaises(adapter.ReplayError) as caught:
                self.read(**values)
            self.assertEqual(caught.exception.code, code)
        self.assertFalse(any(call[0] == 'vertices' for call in self.calls))
        self.mesh.vertexByteSize = 15
        with self.assertRaisesRegex(adapter.ReplayError, 'invalid post-VS buffer range'):
            self.read()
        self.assertFalse(any(call[0] == 'vertices' for call in self.calls))

    def test_unsupported_position_truncated_data_and_restart(self):
        self.position.varType = 'double'
        with self.assertRaisesRegex(adapter.ReplayError, 'float4 system position'):
            self.read()
        self.position.varType = 'float'
        self.buffers['vertices'] = self.buffers['vertices'][:22]
        with self.assertRaisesRegex(adapter.ReplayError, 'truncated'):
            self.read()
        self.mesh.indexResourceId = 'indices'
        self.state.IsRestartEnabled = lambda: True
        self.buffers['indices'] = b'I' * 4 + struct.pack('<3H', 0xffff, 0, 0)
        with self.assertRaisesRegex(adapter.ReplayError, 'restart marker'):
            self.read()

    def test_ndjson_dispatch(self):
        source = io.BytesIO(b'{"id":"1","method":"vertices","params":{"eventId":7,"limit":1}}\n')
        target = io.StringIO()
        adapter.serve(source, target, self.replay)
        envelope = json.loads(target.getvalue())
        self.assertTrue(envelope['ok'])
        self.assertEqual(envelope['result']['nextOffset'], 1)
