import json
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace as Item

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'tools' / 'renderdoc'))
from shader_debug import read_shader_debug, ShaderDebugError


def variable(name, value):
    return Item(name=name, type='Float', rows=1, columns=1, value=Item(f32v=(value,)), members=[])


def state(step, instruction):
    return Item(stepIndex=step, nextInstruction=instruction, callstack=['caller', 'entry'],
                changes=[Item(before=variable('x', float('nan')), after=variable('x', 1.5))])


class FakeReplay:
    def __init__(self, batches, mapped=True):
        mappings = [
            Item(instruction=0, lineInfo=Item(fileIndex=0 if mapped else -1,
                 lineStart=2, lineEnd=3, colStart=2, colEnd=5, disassemblyLine=11)),
            Item(instruction=6, lineInfo=Item(fileIndex=-1,
                 lineStart=0, lineEnd=0, colStart=0, colEnd=0, disassemblyLine=17)),
        ]
        self.trace = Item(instInfo=mappings, debugger=object(), inputs=[variable('uv', 0.5)])
        self.batches = iter(batches)
        self.selected = None
        self.freed = []
        self.continued = 0

    def DebugPixel(self, x, y, inputs):
        self.selected = ('pixel', x, y, inputs.sample, inputs.primitive, inputs.view)
        return self.trace

    def DebugVertex(self, vert, instance, idx, view):
        self.selected = ('vertex', vert, instance, idx, view)
        return self.trace

    def ContinueDebug(self, debugger):
        assert debugger is self.trace.debugger
        self.continued += 1
        return next(self.batches, [])

    def FreeTrace(self, trace):
        self.freed.append(trace)


class ShaderDebugTest(unittest.TestCase):
    def setUp(self):
        self.backend = Item(DebugPixelInputs=lambda: Item(sample=0xffffffff, primitive=0xffffffff, view=0xffffffff))
        self.shader = Item(debugInfo=Item(debuggable=True, files=[
            Item(filename='Assets/Outline.hlsl', contents='first\nfloat line;\nthird'),
        ]))

    def test_reads_actual_trace_shapes_and_sparse_source_mapping(self):
        replay = FakeReplay([[state(0, 0), state(1, 5)], [state(2, 6)], []])
        trace = read_shader_debug(replay, self.backend, 'pixel', self.shader, {'x': 4, 'y': 6, 'sample': 1})
        self.assertEqual(replay.selected, ('pixel', 4, 6, 1, 0xffffffff, 0xffffffff))
        self.assertEqual(replay.continued, 3)
        self.assertEqual(replay.freed, [replay.trace])
        self.assertTrue(trace['complete'] and trace['sourceMapping'])
        self.assertFalse(trace['truncated'])
        first, sparse, unmapped = trace['steps']
        self.assertEqual(sparse['source'], first['source'])
        self.assertEqual(first['source'], {
            'file': 'Assets/Outline.hlsl', 'line': 2, 'endLine': 3,
            'column': 2, 'endColumn': 5, 'text': 'float line;',
        })
        self.assertEqual(unmapped['disassemblyLine'], 17)
        self.assertNotIn('source', unmapped)
        self.assertEqual(first['changes'][0]['before']['values'], ['nan'])
        self.assertEqual(first['changes'][0]['after']['values'], [1.5])
        json.dumps(trace, allow_nan=False)

    def test_limits_work_preserves_disassembly_and_frees_traces_on_failure(self):
        replay = FakeReplay([[state(0, 0), state(1, 1), state(2, 2)]], mapped=False)
        trace = read_shader_debug(replay, self.backend, 'vertex', self.shader,
                                  {'vertex': 2, 'instance': 3, 'index': 18, 'view': 1}, max_steps=2)
        self.assertEqual(replay.selected, ('vertex', 2, 3, 18, 1))
        self.assertEqual(replay.freed, [replay.trace])
        self.assertEqual(replay.continued, 1)
        self.assertFalse(trace['sourceMapping'])
        self.assertIn('No source mapping', trace['reason'])
        self.assertEqual(len(trace['steps']), 2)
        self.assertTrue(trace['truncated'])

        stalled = FakeReplay([[state(0, 0)], [state(0, 0)]])
        with self.assertRaisesRegex(ShaderDebugError, 'non-progressing'):
            read_shader_debug(stalled, self.backend, 'pixel', self.shader, {'x': 0, 'y': 0})
        self.assertEqual(stalled.freed, [stalled.trace])

        invalid = FakeReplay([])
        invalid.trace.debugger = None
        with self.assertRaisesRegex(ShaderDebugError, 'could not debug'):
            read_shader_debug(invalid, self.backend, 'pixel', self.shader, {'x': 0, 'y': 0})
        self.assertEqual(invalid.freed, [invalid.trace])

        unavailable = FakeReplay([])
        self.shader.debugInfo = Item(debuggable=False, debugStatus='API-specific failure')
        with self.assertRaisesRegex(ShaderDebugError, 'API-specific failure'):
            read_shader_debug(unavailable, self.backend, 'pixel', self.shader, {'x': 0, 'y': 0})
        self.assertIsNone(unavailable.selected)
