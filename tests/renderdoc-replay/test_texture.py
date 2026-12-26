import base64
import io
import json
from pathlib import Path
import struct
import tempfile
import unittest
import zlib

from test_replay import adapter, backend, Record


def png(width, height):
    def chunk(kind, payload):
        return struct.pack('>I', len(payload)) + kind + payload + struct.pack('>I', zlib.crc32(kind + payload))

    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 6, 0, 0, 0)) +
            chunk(b'IDAT', zlib.compress((b'\0' * (1 + width * 4)) * height)) + chunk(b'IEND', b''))


class RenderDocTextureTest(unittest.TestCase):
    def test_bound_texture_uses_native_resource_and_clean_temporary_mip_export(self):
        mock = backend([])
        capture = mock.OpenCaptureFile()
        _, controller = capture.OpenCapture(None, None)
        mock.OpenCaptureFile = lambda: capture
        capture.OpenCapture = lambda *args: ('success', controller)
        original, = controller.GetTextures()
        native_id = original.resourceId
        original.width, original.height, original.mips, original.arraysize = 4096, 2048, 13, 2
        unbound = Record(**vars(original))
        unbound.resourceId = 'Texture/unbound'
        controller.GetTextures = lambda: [original, unbound]
        state = controller.GetPipelineState()
        descriptor = state.GetOutputTargets()[1]
        descriptor.firstMip = 1
        descriptor.firstSlice = 1
        state.GetOutputTargets = lambda: [Record(resource='Null'), descriptor]
        state.GetReadOnlyResources = lambda *args: []
        mock.TextureSave = lambda: Record(slice=Record(sliceIndex=-1))
        mock.FileType = Record(PNG='PNG')
        exports = []

        def save_texture(options, destination):
            exports.append((options.resourceId, options.mip, options.slice.sliceIndex, Path(destination)))
            self.assertIs(options.resourceId, native_id)
            self.assertEqual(options.destType, 'PNG')
            if options.mip == 3:
                data = b'\0' * (adapter.MAX_PNG_BYTES + 1)
            else:
                data = png(original.width >> options.mip, original.height >> options.mip)
            Path(destination).write_bytes(data)
            return 'success'

        controller.SaveTexture = save_texture
        with tempfile.TemporaryDirectory() as directory:
            capture_path = Path(directory) / 'test.rdc'
            capture_path.write_bytes(b'do not touch')
            operations = [
                ('open', {'path': str(capture_path)}),
                ('texture', {'eventId':5,'resourceId':native_id}),
                ('texture', {'eventId':5,'resourceId':'Texture/unbound'}),
                ('texture', {'eventId':44,'resourceId':native_id}),
                ('texture', {'eventId':5,'resourceId':native_id,'mip':1}),
                ('texture', {'eventId':5,'resourceId':native_id,'mip':4,'slice':1,'filename':'blocked.png'}),
                ('texture', {'eventId':5,'resourceId':native_id,'mip':4,'slice':2}),
                ('shutdown', {}),
            ]
            requests = io.BytesIO(''.join(json.dumps({'id':str(i),'method':method,'params':params}) + '\n'
                                       for i, (method,params) in enumerate(operations)).encode('utf-8'))
            response = io.StringIO()
            adapter.serve(requests, response, adapter.Replay(lambda: mock))
            replies = [json.loads(line) for line in response.getvalue().splitlines()]
            preview = replies[1]['result']
            self.assertEqual(preview, {'eventId':5,'resourceId':native_id,'mip':4,'slice':1,'width':256,'height':128,
                                       'outputAttachment':False,
                                       'pngBase64':base64.b64encode(png(256,128)).decode('ascii')})
            self.assertEqual([r['error']['code'] for r in replies[2:-1]],
                             ['texture_not_bound','unknown_event','texture_preview_too_large',
                              'invalid_request','invalid_request'])
            self.assertEqual([(mip, layer) for _,mip,layer,_ in exports], [(3,1),(4,1)])
            self.assertTrue(all(not file.parent.exists() for *_,file in exports))
            self.assertEqual(capture_path.read_bytes(), b'do not touch')

            replay = adapter.Replay(lambda: mock)
            replay.open(str(capture_path))
            failed_paths = []
            def fail(options, destination):
                output = Path(destination)
                output.write_bytes(b'incomplete')
                failed_paths.append(output)
                return 'backend failed'
            controller.SaveTexture = fail
            try:
                with self.assertRaises(adapter.ReplayError) as failure:
                    replay.texture({'eventId':5,'resourceId':native_id,'mip':4})
                self.assertEqual(failure.exception.code, 'texture_save_failed')
                self.assertTrue(all(not path.parent.exists() for path in failed_paths))
            finally:
                replay.shutdown()


if __name__ == '__main__':
    unittest.main()
