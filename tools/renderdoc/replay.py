"""Read-only RenderDoc 1.43 replay bridge. Requests and responses use NDJSON."""

import importlib
import json
import os
import sys
from pathlib import Path

MAX_LINE = 64 * 1024
MAX_OUTPUT = 1024 * 1024
MAX_ACTIONS = 100_000
MAX_TEXTURES = 512
STAGES = ('Vertex', 'Hull', 'Domain', 'Geometry', 'Pixel', 'Compute', 'Task', 'Mesh',
          'RayGen', 'Intersection', 'AnyHit', 'ClosestHit', 'Miss', 'Callable')


class ReplayError(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def label(value, limit=256):
    return ''.join(' ' if ord(char) < 32 or 127 <= ord(char) <= 159 else char for char in str(value)[:limit])


def enum_label(value):
    return label(getattr(value, 'name', value))


def integer(value, name, minimum, maximum):
    if type(value) is not int or not minimum <= value <= maximum:
        raise ReplayError('invalid_request', '{} must be an integer between {} and {}.'.format(name, minimum, maximum))
    return value


def capture_path(value):
    if not isinstance(value, str) or not value or len(value) > 4096 or '\0' in value:
        raise ReplayError('invalid_path', 'Provide an absolute path to a local .rdc capture.')
    raw = Path(value)
    if not raw.is_absolute() or raw.suffix.lower() != '.rdc' or value.startswith(('//', '\\\\')):
        raise ReplayError('invalid_path', 'Only local .rdc capture files are supported.')
    try:
        resolved = raw.resolve(strict=True)
        if not resolved.is_file() or str(resolved).startswith(('//', '\\\\')):
            raise OSError('Not a local regular file.')
        if resolved.suffix.lower() != '.rdc':
            raise OSError('Resolved file is not an .rdc capture.')
    except (OSError, RuntimeError, ValueError) as exc:
        raise ReplayError('invalid_path', 'Cannot open the local .rdc file: {}'.format(label(exc)))
    return resolved


class Replay:
    def __init__(self, load_backend=None):
        self.load_backend = load_backend or (lambda: importlib.import_module('renderdoc'))
        self.backend = None
        self.initialized = False
        self.capture = None
        self.controller = None
        self.clear_capture()

    def clear_capture(self):
        self.actions = []
        self.events = set()
        self.graphics_api = None
        self.textures = {}
        self.resources = {}

    def initialize(self):
        if self.initialized:
            return
        try:
            self.backend = self.load_backend()
            self.backend.InitialiseReplay(self.backend.GlobalEnvironment(), [])
        except (ImportError, OSError, AttributeError) as exc:
            raise ReplayError('backend_unavailable',
                              'Install a matching RenderDoc 1.43 Python replay build, DLL, and interpreter: {}'.format(label(exc)))
        self.initialized = True

    def close(self):
        controller, capture = self.controller, self.capture
        self.controller = None
        self.capture = None
        self.clear_capture()
        try:
            if controller is not None:
                controller.Shutdown()
        finally:
            if capture is not None:
                capture.Shutdown()
        return {}

    def shutdown(self):
        try:
            self.close()
        finally:
            if self.initialized:
                self.initialized = False
                self.backend.ShutdownReplay()
        return {}

    def open(self, path):
        path = capture_path(path)
        self.close()
        self.initialize()
        rd = self.backend
        try:
            self.capture = rd.OpenCaptureFile()
            result = self.capture.OpenFile(str(path), '', None)
            if result != rd.ResultCode.Succeeded:
                raise ReplayError('capture_open_failed', 'RenderDoc could not open the capture: ' + label(result))
            if self.capture.LocalReplaySupport() != rd.ReplaySupport.Supported:
                raise ReplayError('local_replay_unavailable', 'This capture API or GPU cannot be replayed locally.')
            result, self.controller = self.capture.OpenCapture(rd.ReplayOptions(), None)
            if result != rd.ResultCode.Succeeded or self.controller is None:
                raise ReplayError('replay_open_failed', 'RenderDoc could not initialize replay: ' + label(result))
            self.graphics_api = enum_label(self.controller.GetAPIProperties().pipelineType)
            self.index_actions()
            self.resources = {str(resource.resourceId): label(resource.name)
                              for resource in self.controller.GetResources()}
            self.textures = {str(texture.resourceId): texture for texture in self.controller.GetTextures()}
        except Exception:
            try:
                self.close()
            except Exception as exc:
                print('RenderDoc cleanup: ' + label(exc), file=sys.stderr)
            raise
        return {'graphicsApi': self.graphics_api, 'actionCount': len(self.actions)}

    def index_actions(self):
        structured = self.controller.GetStructuredFile()
        pending = [iter(self.controller.GetRootActions())]
        parents = [None]
        while pending:
            action = next(pending[-1], None)
            if action is None:
                pending.pop()
                parents.pop()
                continue
            if len(self.actions) >= MAX_ACTIONS:
                raise ReplayError('capture_too_large', 'The capture exceeds the supported action count.')
            event_id = int(action.eventId)
            self.actions.append({
                'eventId': event_id, 'actionId': int(action.actionId), 'parentEventId': parents[-1],
                'depth': len(parents) - 1, 'name': label(action.GetName(structured), 512),
                'flags': enum_label(action.flags), 'indexCount': int(action.numIndices),
                'instanceCount': int(action.numInstances)
            })
            if event_id > 0:
                self.events.add(event_id)
            if action.children:
                pending.append(iter(action.children))
                parents.append(event_id)

    def list_actions(self, offset, limit):
        self.require_capture()
        offset = integer(offset, 'offset', 0, MAX_ACTIONS)
        limit = integer(limit, 'limit', 1, 250)
        end = min(offset + limit, len(self.actions))
        return {'actions': self.actions[offset:end], 'total': len(self.actions),
                'nextOffset': end if end < len(self.actions) else None}

    def require_capture(self):
        if self.controller is None:
            raise ReplayError('no_capture', 'Open a local RenderDoc capture first.')

    def inspect(self, event_id):
        self.require_capture()
        event_id = integer(event_id, 'eventId', 1, 0xffffffff)
        if event_id not in self.events:
            raise ReplayError('unknown_event', 'The requested event is not an action in the open capture.')
        self.controller.SetFrameEvent(event_id, False)
        state = self.controller.GetPipelineState()
        if not hasattr(state, 'GetAllUsedDescriptors'):
            raise ReplayError('unsupported_backend', 'RenderDoc 1.43 descriptor replay API is required.')
        null_id = self.backend.ResourceId.Null()
        stages = []
        textures = []
        truncated = False

        def add_texture(descriptor, usage, stage, slot, array_element=None):
            nonlocal truncated
            key = str(descriptor.resource)
            texture = self.textures.get(key)
            if texture is None:
                return
            if len(textures) >= MAX_TEXTURES:
                truncated = True
                return
            textures.append({
                'usage': usage, 'stage': stage, 'slot': slot, 'arrayElement': array_element,
                'resourceId': key, 'name': self.resources.get(key, key),
                'width': int(texture.width), 'height': int(texture.height), 'depth': int(texture.depth),
                'mips': int(texture.mips), 'arraySize': int(texture.arraysize),
                'format': label(texture.format.Name())
            })

        for stage_name in STAGES:
            stage = getattr(self.backend.ShaderStage, stage_name, None)
            if stage is None:
                continue
            shader = state.GetShader(stage)
            if shader == null_id:
                continue
            stages.append({'stage': stage_name, 'resourceId': str(shader),
                           'entryPoint': label(state.GetShaderEntryPoint(stage))})
            for usage, descriptors in (('read-only', state.GetReadOnlyResources(stage, True)),
                                       ('read-write', state.GetReadWriteResources(stage, True))):
                for used in descriptors:
                    add_texture(used.descriptor, usage, stage_name,
                                int(used.access.index), int(used.access.arrayElement))

        for slot, descriptor in enumerate(state.GetOutputTargets()):
            add_texture(descriptor, 'color-target', None, slot)
        add_texture(state.GetDepthTarget(), 'depth-target', None, 0)

        return {'eventId': event_id, 'pipeline': {'graphicsApi': self.graphics_api,
                'topology': enum_label(state.GetPrimitiveTopology()), 'stages': stages},
                'textures': textures, 'truncated': truncated}


def reply(output, envelope):
    line = json.dumps(envelope, ensure_ascii=True, separators=(',', ':')) + '\n'
    if len(line) > MAX_OUTPUT:
        line = json.dumps({'id': envelope['id'], 'ok': False, 'error': {
            'code': 'result_too_large', 'message': 'Result exceeds the protocol frame limit.'
        }}, separators=(',', ':')) + '\n'
    output.write(line)
    output.flush()


def serve(stdin, output, replay):
    dispatch = {
        'open': lambda p: replay.open(p.get('path')),
        'actions': lambda p: replay.list_actions(p.get('offset', 0), p.get('limit', 100)),
        'inspect': lambda p: replay.inspect(p.get('eventId')),
        'close': lambda p: replay.close(),
        'shutdown': lambda p: replay.shutdown(),
    }
    try:
        while True:
            line = stdin.readline(MAX_LINE + 1)
            if not line:
                break
            request_id = None
            try:
                if len(line) > MAX_LINE:
                    while line and not line.endswith(b'\n'):
                        line = stdin.readline(MAX_LINE + 1)
                    raise ReplayError('invalid_request', 'Request size exceeds the line limit.')
                try:
                    data = json.loads(line.decode('utf-8'))
                except (UnicodeDecodeError, ValueError, RecursionError):
                    raise ReplayError('invalid_request', 'Expected one UTF-8 JSON object per line.')
                if not isinstance(data, dict):
                    raise ReplayError('invalid_request', 'Expected a JSON object.')
                request_id = data.get('id')
                if not isinstance(request_id, str) or not 1 <= len(request_id) <= 128:
                    request_id = None
                    raise ReplayError('invalid_request', 'Expected an id string of at most 128 characters.')
                method, params = data.get('method'), data.get('params', {})
                if not isinstance(method, str) or method not in dispatch or not isinstance(params, dict):
                    raise ReplayError('invalid_request', 'Unknown method or invalid params object.')
                result = dispatch[method](params)
                reply(output, {'id': request_id, 'ok': True, 'result': result})
                if method == 'shutdown':
                    break
            except ReplayError as exc:
                reply(output, {'id': request_id, 'ok': False, 'error': {'code': exc.code, 'message': str(exc)}})
            except Exception as exc:
                reply(output, {'id': request_id, 'ok': False,
                               'error': {'code': 'replay_failed', 'message': 'RenderDoc replay failed: ' + label(exc)}})
    finally:
        replay.shutdown()


if __name__ == '__main__':
    # Preserve the protocol pipe and give Python/native diagnostics a separate fd.
    protocol_fd = os.dup(sys.stdout.fileno())
    os.dup2(sys.stderr.fileno(), sys.stdout.fileno())
    if os.name == 'nt':
        import ctypes
        import msvcrt
        ctypes.windll.kernel32.SetStdHandle(-11, ctypes.c_void_p(msvcrt.get_osfhandle(sys.stderr.fileno())))
    with os.fdopen(protocol_fd, 'w', encoding='utf-8', newline='\n') as protocol:
        serve(sys.stdin.buffer, protocol, Replay())
