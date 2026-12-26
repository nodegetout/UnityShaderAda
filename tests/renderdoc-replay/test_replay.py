import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace as Record
import unittest

PATH = Path(__file__).resolve().parents[2] / 'tools/renderdoc/replay.py'
sys.path.insert(0, str(PATH.parent))
SPEC = importlib.util.spec_from_file_location('ada_replay', PATH)
adapter = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(adapter)


def action(event_id, children=()):
    return Record(eventId=event_id, actionId=event_id, children=children, flags='Drawcall',
                  numIndices=3, numInstances=1, GetName=lambda structured: 'Action {}'.format(event_id))


def backend(trace, supported=True):
    texture = Record(resourceId='Texture/1', width=48, height=24, depth=1, mips=3,
                     arraysize=1, format=Record(Name=lambda: 'RGBA8'))
    descriptor = Record(resource='Texture/1')
    used = Record(descriptor=descriptor, access=Record(index=4, arrayElement=2))
    nil = Record(resource='Null')
    vertex, pixel = 0, 4
    state = Record(GetAllUsedDescriptors=lambda: [],
                   GetShader=lambda stage: 'Shader/3' if stage == pixel else 'Null',
                   GetShaderEntryPoint=lambda stage: 'frag',
                   GetReadOnlyResources=lambda stage, only: [used] if only else [],
                   GetReadWriteResources=lambda stage, only: [],
                   GetOutputTargets=lambda: [nil, descriptor],
                   GetDepthTarget=lambda: nil, GetPrimitiveTopology=lambda: 'TriangleList')
    controller = Record(GetAPIProperties=lambda: Record(pipelineType='D3D11'),
                        GetStructuredFile=lambda: None, GetRootActions=lambda: [action(2, [action(5)]), action(7)],
                        GetResources=lambda: [Record(resourceId='Texture/1', name='Local output')],
                        GetTextures=lambda: [texture], SetFrameEvent=lambda event, force: trace.append(('event', event, force)),
                        GetPipelineState=lambda: state, Shutdown=lambda: trace.append('controller-close'))
    capture = Record(OpenFile=lambda *args: trace.append(('file', args[0])) or 'success',
                     LocalReplaySupport=lambda: 'supported' if supported else 'unsupported',
                     OpenCapture=lambda *args: ('success', controller),
                     Shutdown=lambda: trace.append('capture-close'))
    return Record(GlobalEnvironment=lambda: None, ReplayOptions=lambda: None,
                  InitialiseReplay=lambda *args: trace.append('init'), ShutdownReplay=lambda: trace.append('shutdown'),
                  OpenCaptureFile=lambda: capture, ResultCode=Record(Succeeded='success'),
                  ReplaySupport=Record(Supported='supported'), ResourceId=Record(Null=lambda: 'Null'),
                  ShaderStage=Record(Vertex=vertex, Pixel=pixel))


class ReplayProtocolTest(unittest.TestCase):
    def test_requests_pagination_bindings_and_cleanup(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'Fixture.rdc'
            path.touch()
            calls = [
                ('open', {'path':str(path)}), ('actions', {'limit':2}), ('actions', {'offset':2}),
                ('inspect', {'eventId':5}), ('inspect', {'eventId':0}), ('inspect', {'eventId':44}),
                ('close', {}), ('inspect', {'eventId':5}), ('shutdown', {}),
            ]
            requests = io.BytesIO(''.join(json.dumps({'id':str(i),'method':method,'params':params}) + '\n'
                                       for i, (method,params) in enumerate(calls)).encode('utf-8'))
            response = io.StringIO()
            trace = []
            adapter.serve(requests, response, adapter.Replay(lambda: backend(trace)))
            opened, first, second, inspect, bad_event, unknown, closed, absent, ended = [
                json.loads(line) for line in response.getvalue().splitlines()
            ]
            self.assertEqual(opened['result'], {'graphicsApi':'D3D11','actionCount':3})
            self.assertEqual(first['result']['nextOffset'], 2)
            self.assertEqual(first['result']['actions'][1]['parentEventId'], 2)
            self.assertEqual(first['result']['actions'][1]['depth'], 1)
            self.assertEqual(second['result']['actions'][0]['eventId'], 7)
            self.assertIsNone(second['result']['nextOffset'])
            self.assertEqual(inspect['result']['pipeline']['stages'],
                             [{'stage':'Pixel','resourceId':'Shader/3','name':'','entryPoint':'frag'}])
            self.assertEqual([(item['usage'], item['slot'], item['arrayElement'], item['name'])
                              for item in inspect['result']['textures']],
                             [('read-only',4,2,'Local output'),('color-target',1,None,'Local output')])
            self.assertEqual(bad_event['error']['code'], 'invalid_request')
            self.assertEqual(unknown['error']['code'], 'unknown_event')
            self.assertTrue(closed['ok'] and ended['ok'])
            self.assertEqual(absent['error']['code'], 'no_capture')
            self.assertEqual(trace, ['init', ('file', str(path.resolve())), ('event',5,False),
                                     'controller-close', 'capture-close', 'shutdown'])
            trace.clear()
            replay = adapter.Replay(lambda: backend(trace, supported=False))
            with self.assertRaises(adapter.ReplayError) as error:
                replay.open(str(path))
            self.assertEqual(error.exception.code, 'local_replay_unavailable')
            replay.shutdown()
            self.assertEqual(trace[-2:], ['capture-close','shutdown'])

    def test_subprocess_stdout_is_only_protocol_even_with_backend_noise(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'fixture.rdc'
            path.touch()
            mock = Path(directory) / 'renderdoc.py'
            mock.write_text("import os\nos.write(1,b'native replay log\\n')\nraise ImportError('mock unsupported binary')\n", encoding='utf-8')
            messages = ['x' * (adapter.MAX_LINE + 10), '{', json.dumps({'id':'open','method':'open','params':{'path':str(path)}}),
                        json.dumps({'id':'end','method':'shutdown'})]
            result = subprocess.run([sys.executable, str(PATH)], input=('\n'.join(messages) + '\n').encode('utf-8'),
                                    stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True, timeout=10,
                                    env={**os.environ, 'PYTHONPATH':directory, 'PYTHONDONTWRITEBYTECODE':'1'})
            output = [json.loads(line) for line in result.stdout.splitlines()]
            self.assertEqual([item['error']['code'] for item in output[:-1]],
                             ['invalid_request','invalid_request','backend_unavailable'])
            self.assertIn(b'native replay log', result.stderr)
            self.assertEqual(output[-1], {'id':'end','ok':True,'result':{}})


if __name__ == '__main__':
    unittest.main()
