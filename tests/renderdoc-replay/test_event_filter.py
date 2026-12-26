from enum import IntFlag
import io
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from test_replay import action, adapter, backend


class ActionFlags(IntFlag):
    Drawcall = 2
    Dispatch = 4
    Indexed = 16
    PushMarker = 32
    MeshDispatch = 64
    DispatchRay = 128


def named_action(event, name, flags, children=()):
    result = action(event, children)
    result.GetName = lambda _: name
    result.flags = flags
    return result


class RenderDocEventFilterTest(unittest.TestCase):
    def setUp(self):
        self.mock = backend([])
        self.mock.ActionFlags = ActionFlags
        _, self.controller = self.mock.OpenCaptureFile().OpenCapture(None, None)
        self.controller.GetRootActions = lambda: [
            named_action(1, 'Frame', ActionFlags.PushMarker, [
                named_action(2, 'Layer', ActionFlags.PushMarker, [
                    named_action(3, 'Draw Straẞe', ActionFlags.Drawcall | ActionFlags.Indexed),
                    named_action(4, 'Dispatch STRASSE', ActionFlags.Dispatch),
                ]),
                named_action(5, 'Another draw', ActionFlags.Drawcall),
            ]),
            named_action(6, 'Draw 3 text only', ActionFlags.PushMarker),
        ]
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.file = Path(directory.name) / 'test.rdc'
        self.file.write_bytes(b'unchanged')
        self.replay = adapter.Replay(lambda: self.mock)
        self.replay.open(str(self.file))
        self.addCleanup(self.replay.shutdown)

    def test_pages_unicode_name_matches_with_original_ancestors(self):
        original = self.replay.list_actions(0, 100)['actions']
        first = self.replay.filter_actions({'query': '  STRASSE  ', 'limit': 2})
        self.assertEqual(first, {'query': 'STRASSE', 'drawsOnly': False, 'shaderQuery': '', 'actions': original[:2],
                                 'total': 4, 'matchCount': 2, 'nextOffset': 2})
        second = self.replay.filter_actions({'query': 'strasse', 'offset': 2, 'limit': 2})
        self.assertEqual(second['actions'], original[2:4])
        self.assertEqual(second['query'], 'strasse')
        self.assertEqual(second['nextOffset'], None)

    def test_numeric_search_is_exact_and_draw_only_uses_the_native_flag(self):
        numeric = self.replay.filter_actions({'query': '003'})
        self.assertEqual([row['eventId'] for row in numeric['actions']], [1, 2, 3])
        self.assertEqual(numeric['matchCount'], 1)
        self.assertEqual(self.replay.filter_actions({'query': '10000'})['actions'], [])
        draw_only = self.replay.filter_actions({'query': 'draw', 'drawsOnly': True})
        self.assertEqual([row['eventId'] for row in draw_only['actions']], [1, 2, 3, 5])
        self.assertEqual(draw_only['matchCount'], 2)
        self.assertEqual(self.replay.filter_actions({'query': '4', 'drawsOnly': True})['total'], 0)
        self.assertEqual(self.replay.filter_actions({})['matchCount'], 6)

    def test_cache_reuses_normalized_filter_once_and_clears_on_reopen(self):
        calls = []
        match = self.replay.match_actions

        def wrapped(*args):
            calls.append(args)
            return match(*args)

        self.replay.match_actions = wrapped
        self.replay.filter_actions({'query': 'STRASSE', 'limit': 2})
        self.replay.filter_actions({'query': '  strasse  ', 'offset': 2, 'limit': 1})
        self.assertEqual(calls, [('strasse', False, '')])
        self.replay.filter_actions({'query': 'strasse', 'drawsOnly': True})
        self.replay.filter_actions({'query': 'strasse'})
        self.assertEqual(len(calls), 3)

        self.controller.GetRootActions = lambda: [named_action(9, 'strasse', ActionFlags.Drawcall)]
        self.replay.open(str(self.file))
        self.assertEqual([row['eventId'] for row in self.replay.filter_actions({'query': 'strasse'})['actions']], [9])
        self.assertEqual(len(calls), 4)
        self.assertEqual(self.file.read_bytes(), b'unchanged')

    def test_protocol_rejects_bad_arguments_and_unsupported_draw_flags(self):
        requests = [
            {'query': 'x' * 257}, {'query': 'x\ny'}, {'query': False}, {'drawsOnly': 1},
            {'offset': 100001}, {'limit': 251}, {'eventId': 5}, {'query': '6'},
        ]
        source = io.BytesIO(''.join(json.dumps({'id': str(i), 'method': 'filterActions', 'params': params}) + '\n'
                                   for i, params in enumerate(requests)).encode())
        output = io.StringIO()
        adapter.serve(source, output, self.replay)
        replies = [json.loads(line) for line in output.getvalue().splitlines()]
        self.assertTrue(all(reply['error']['code'] == 'invalid_request' for reply in replies[:-1]))
        self.assertEqual(replies[-1]['result']['actions'][0]['eventId'], 6)
        self.replay.open(str(self.file))
        del self.mock.ActionFlags
        with self.assertRaises(adapter.ReplayError) as failure:
            self.replay.filter_actions({'drawsOnly': True})
        self.assertEqual(failure.exception.code, 'unsupported_backend')

    def test_bound_shader_index_is_batched_and_uses_only_the_executed_stages(self):
        resources = [SimpleNamespace(resourceId='Shader/3', name='Project/Straße'),
                     SimpleNamespace(resourceId='Shader/30', name='Project/Compute')]
        self.controller.GetResources = lambda: resources
        self.controller.GetFatalErrorStatus = lambda: self.mock.ResultCode.Succeeded
        self.mock.ShaderStage.Compute = 5
        state = self.controller.GetPipelineState()
        state.GetShader = lambda stage: {4: 'Shader/3', 5: 'Shader/30'}.get(stage, 'Null')
        state.GetShaderEntryPoint = lambda stage: {4: 'fragMain', 5: 'kernelMain'}[stage]
        self.replay.open(str(self.file))
        def result(**criteria):
            return self.replay.filter_actions(criteria)

        with self.assertRaises(adapter.ReplayError) as incomplete:
            result(shaderQuery='frag')
        self.assertEqual(incomplete.exception.code, 'index_incomplete')
        with patch.object(adapter, 'MAX_SHADER_REPLAYS_PER_BATCH', 1):
            self.assertEqual(self.replay.index_action_shaders({}), {'indexed': 3, 'total': 6})
            self.assertEqual(self.replay.index_action_shaders({}), {'indexed': 4, 'total': 6})
            self.assertEqual(self.replay.index_action_shaders({}), {'indexed': 5, 'total': 6})
            self.assertEqual(self.replay.index_action_shaders({}), {'indexed': 6, 'total': 6})
            self.assertEqual(self.replay.index_action_shaders({}), {'indexed': 6, 'total': 6})
        self.assertEqual(result(shaderQuery=' STRASSE ')['matchCount'], 2)
        self.assertEqual(result(shaderQuery='  fragmain  ')['shaderQuery'], 'fragmain')
        self.assertEqual([row['eventId'] for row in result(shaderQuery='Shader/3')['actions']], [1, 2, 3, 5])
        self.assertEqual([row['eventId'] for row in result(shaderQuery='Compute')['actions']], [1, 2, 4])
        self.assertEqual(result(shaderQuery='kernel', drawsOnly=True)['actions'], [])
        self.assertEqual(result(shaderQuery='frag', query='4')['matchCount'], 0)
        self.assertEqual(result(shaderQuery='FRAG', query='3')['matchCount'], 1)
        self.assertEqual(result(shaderQuery=' Shader/30 ', limit=1)['nextOffset'], 1)
        self.assertEqual(self.replay.inspect(3)['pipeline']['stages'][0]['name'], 'Project/Straße')
        self.replay.open(str(self.file))
        self.assertEqual(self.replay.shader_index_offset, 0)
        self.assertFalse(self.replay.action_shaders)

    def test_failed_shader_replay_keeps_a_resume_cursor_and_validates_request(self):
        with self.assertRaises(adapter.ReplayError):
            self.replay.index_action_shaders({'indexed': 2})
        for query in (False, 'x' * 257, 'texture\x85name'):
            with self.assertRaises(adapter.ReplayError):
                self.replay.filter_actions({'shaderQuery': query})
        self.controller.GetFatalErrorStatus = lambda: 'device failure'
        with self.assertRaises(adapter.ReplayError) as error:
            self.replay.index_action_shaders({})
        self.assertEqual(error.exception.code, 'replay_device_lost')
        self.assertEqual(self.replay.shader_index_offset, 2)
        self.assertFalse(self.replay.action_shaders)
