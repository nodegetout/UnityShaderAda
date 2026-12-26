import io
import json
from pathlib import Path
import tempfile
import unittest

from test_replay import adapter, backend, Record


class RenderDocPixelValuesTest(unittest.TestCase):
    def setUp(self):
        self.trace = []
        self.mock = backend(self.trace)
        _, self.controller = self.mock.OpenCaptureFile().OpenCapture(None, None)
        self.texture, = self.controller.GetTextures()
        self.texture.width, self.texture.height = 49, 25
        self.texture.arraysize, self.texture.msSamp = 2, 1
        self.texture.dimension, self.texture.creationFlags = 2, 0
        self.texture.format = Record(compType='Float', compCount=4, compByteWidth=4,
                                     Name=lambda: 'R32G32B32A32_FLOAT', Special=lambda: False)
        self.mock.TextureCategory = Record(DepthTarget=4)
        self.mock.CompType = Record(**{kind: kind for kind in ('Float', 'UNorm', 'SNorm', 'UNormSRGB',
                                                               'UInt', 'SInt', 'Typeless')})
        self.mock.Subresource = lambda mip, layer, sample: (mip, layer, sample)
        self.value = Record(floatValue=(0.125, float('nan'), float('inf'), float('-inf')),
                            uintValue=(4294967295, 0, 0, 0), intValue=(-2147483648, 2147483647, 0, 0))
        self.controller.PickPixel = self.pick
        self.controller.GetFatalErrorStatus = lambda: 'success'
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.capture = Path(directory.name) / 'test.rdc'
        self.capture.touch()
        self.replay = adapter.Replay(lambda: self.mock)
        self.replay.open(str(self.capture))
        self.addCleanup(self.replay.shutdown)

    def pick(self, *arguments):
        self.trace.append(('pick', *arguments))
        return self.value

    def params(self, **updates):
        return {'eventId': 5, 'resourceId': self.texture.resourceId, 'mip': 1, 'slice': 1, 'x': 23, 'y': 11, **updates}

    def read(self, **updates):
        return adapter.read_pixel(self.replay, self.params(**updates), adapter.integer,
                                  adapter.label, adapter.ReplayError)

    def test_uses_native_subresource_and_serializes_nonfinite_values_as_text(self):
        result = self.read()
        self.assertEqual(self.trace[-2:], [
            ('event', 5, False), ('pick', self.texture.resourceId, 23, 11, (1, 1, 0), 'Typeless'),
        ])
        self.assertEqual(result, {**self.params(sample=0), 'sampleCount': 1, 'width': 24, 'height': 12,
                                  'format': 'R32G32B32A32_FLOAT', 'kind': 'float',
                                  'values': [0.125, 'NaN', 'Infinity', '-Infinity']})
        request = io.BytesIO((json.dumps({'id': 'pixel', 'method': 'pixel', 'params': self.params()}) + '\n').encode())
        response = io.StringIO()
        adapter.serve(request, response, self.replay)
        envelope = json.loads(response.getvalue())
        self.assertTrue(envelope['ok'])
        self.assertEqual(envelope['result']['sample'], 0)

    def test_picks_one_explicit_multisample_without_resolving(self):
        self.texture.msSamp, self.texture.mips = 4, 1
        result = self.read(mip=0, sample=3)
        self.assertEqual(result['sampleCount'], 4)
        self.assertEqual(self.trace[-1], ('pick', self.texture.resourceId, 23, 11, (0, 1, 3), 'Typeless'))

    def test_matches_native_signed_unsigned_and_normalized_members(self):
        fmt = self.texture.format
        fmt.compCount, fmt.compType = 1, 'UInt'
        self.assertEqual(self.read()['values'], [4294967295])
        self.assertEqual(self.read()['kind'], 'uint')
        fmt.compCount, fmt.compType = 2, 'SInt'
        self.assertEqual(self.read()['values'], [-2147483648, 2147483647])
        self.assertEqual(self.read()['kind'], 'sint')
        fmt.compCount, fmt.compType, fmt.compByteWidth = 1, 'UNormSRGB', 1
        self.assertEqual(self.read()['kind'], 'float')
        self.assertEqual(self.read()['values'], [0.125])

    def test_rejects_unbound_or_out_of_range_requests_before_picking(self):
        for params, code in [
            ({'eventId': 20}, 'unknown_event'),
            ({'resourceId': 'Texture/other'}, 'texture_not_bound'),
            ({'mip': 3}, 'invalid_request'), ({'slice': 2}, 'invalid_request'),
            ({'sample': 4}, 'invalid_request'), ({'x': 24}, 'invalid_request'),
            ({'y': 12}, 'invalid_request'), ({'x': True}, 'invalid_request'),
            ({'average': True}, 'invalid_request'),
        ]:
            with self.subTest(params=params), self.assertRaises(adapter.ReplayError) as failure:
                self.read(**params)
            self.assertEqual(failure.exception.code, code)
        self.assertFalse(any(isinstance(item, tuple) and item[0] == 'pick' for item in self.trace))

    def test_rejects_unsupported_layouts_and_reports_backend_failure(self):
        for field, value in [('dimension', 3), ('depth', 2), ('creationFlags', 4)]:
            original = getattr(self.texture, field)
            setattr(self.texture, field, value)
            with self.assertRaises(adapter.ReplayError) as failure:
                self.read()
            self.assertEqual(failure.exception.code, 'pixel_format_unsupported')
            setattr(self.texture, field, original)
        for component, width, special in [('Typeless', 4, False), ('Float', 8, False), ('UNorm', 1, True)]:
            self.texture.format.compType = component
            self.texture.format.compByteWidth = width
            self.texture.format.Special = lambda: special
            with self.assertRaises(adapter.ReplayError) as failure:
                self.read()
            self.assertEqual(failure.exception.code, 'pixel_format_unsupported')
        self.texture.format.compType = 'Float'
        self.texture.format.compByteWidth = 4
        self.texture.format.Special = lambda: False
        self.assertFalse(any(isinstance(item, tuple) and item[0] == 'pick' for item in self.trace))
        statuses = iter(['success', 'device lost'])
        self.controller.GetFatalErrorStatus = lambda: next(statuses)
        with self.assertRaises(adapter.ReplayError) as failure:
            self.read()
        self.assertEqual(failure.exception.code, 'pixel_read_failed')
