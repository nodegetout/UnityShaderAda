"""Read-only RenderDoc 1.43 replay bridge. Requests and responses use NDJSON."""

import base64
import importlib
import json
import os
import struct
import sys
import tempfile
import time
from pathlib import Path

from pixel_values import read_pixel
from vertices import read_vertices
from debug_selection import debug_invocation, is_output_attachment

MAX_LINE = 64 * 1024
MAX_OUTPUT = 1024 * 1024
MAX_ACTIONS = 100_000
MAX_ACTION_QUERY = 256
MAX_SHADER_REPLAYS_PER_BATCH = 8
MAX_SHADER_ROWS_PER_BATCH = 1024
MAX_TEXTURES = 512
MAX_PNG_BYTES = 700 * 1024
MAX_PREVIEW_DIMENSION = 1024
MAX_PREVIEW_PIXELS = 512 * 512
UNSET = object()
STAGES = ('Vertex', 'Hull', 'Domain', 'Geometry', 'Pixel', 'Compute', 'Task', 'Mesh',
          'RayGen', 'Intersection', 'AnyHit', 'ClosestHit', 'Miss', 'Callable')
GRAPHICS_STAGES = ('Vertex', 'Hull', 'Domain', 'Geometry', 'Pixel')
MESH_STAGES = ('Task', 'Mesh', 'Pixel')


class ReplayError(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def label(value, limit=256):
    return ''.join(' ' if ord(char) < 32 or 127 <= ord(char) <= 159 else char for char in str(value)[:limit])


def enum_label(value):
    return label(getattr(value, 'name', value))


def action_query(value):
    if (not isinstance(value, str) or len(value) > MAX_ACTION_QUERY or
            any(ord(char) < 32 or 127 <= ord(char) <= 159 for char in value)):
        raise ReplayError('invalid_request', 'Provide a query of at most 256 characters without controls.')
    return value.strip()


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
        self.filtered_actions = None
        self.shader_index_offset = 0
        self.action_shaders = {}
        self.native_actions = {}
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
                self.native_actions[event_id] = action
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

    def filter_actions(self, params):
        self.require_capture()
        if params.keys() - {'query', 'drawsOnly', 'shaderQuery', 'offset', 'limit'}:
            raise ReplayError('invalid_request', 'Unknown action filter parameter.')
        query = action_query(params.get('query', ''))
        shader_query = action_query(params.get('shaderQuery', ''))
        draws_only = params.get('drawsOnly', False)
        if type(draws_only) is not bool:
            raise ReplayError('invalid_request', 'drawsOnly must be a boolean.')
        offset = integer(params.get('offset', 0), 'offset', 0, MAX_ACTIONS)
        limit = integer(params.get('limit', 100), 'limit', 1, 250)
        if shader_query and self.shader_index_offset != len(self.actions):
            raise ReplayError('index_incomplete', 'Finish indexing bound shaders before applying the filter.')
        key = (query.casefold(), draws_only, shader_query.casefold())
        if self.filtered_actions is None or self.filtered_actions[0] != key:
            rows, count = self.match_actions(*key)
            self.filtered_actions = (key, rows, count)
        _, rows, count = self.filtered_actions
        end = min(offset + limit, len(rows))
        return {'query': query, 'drawsOnly': draws_only, 'shaderQuery': shader_query, 'actions': rows[offset:end],
                'total': len(rows), 'matchCount': count, 'nextOffset': end if end < len(rows) else None}

    def index_action_shaders(self, params):
        self.require_capture()
        if params:
            raise ReplayError('invalid_request', 'The shader index step takes no parameters.')
        flags = getattr(self.backend, 'ActionFlags', None)
        if flags is None or getattr(flags, 'Drawcall', None) is None or getattr(flags, 'Dispatch', None) is None:
            raise ReplayError('unsupported_backend', 'RenderDoc 1.43 action flags are required to index shaders.')
        action_count = len(self.actions)
        end = min(self.shader_index_offset + MAX_SHADER_ROWS_PER_BATCH, action_count)
        replayed = 0
        deadline = time.monotonic() + 0.5
        while self.shader_index_offset < end:
            event_id = self.actions[self.shader_index_offset]['eventId']
            native = self.native_actions.get(event_id)
            stage_names = self.executed_stages(native.flags, flags) if native is not None else ()
            if stage_names:
                self.controller.SetFrameEvent(event_id, False)
                fatal_status = self.controller.GetFatalErrorStatus()
                if fatal_status != self.backend.ResultCode.Succeeded:
                    raise ReplayError('replay_device_lost', 'RenderDoc could not replay an event: ' + label(fatal_status))
                state = self.controller.GetPipelineState()
                self.action_shaders[event_id] = tuple(
                    (shader['resourceId'].casefold(), shader['name'].casefold(), shader['entryPoint'].casefold())
                    for shader in self.bound_shaders(state, stage_names))
                replayed += 1
            self.shader_index_offset += 1
            if replayed >= MAX_SHADER_REPLAYS_PER_BATCH or time.monotonic() >= deadline:
                break
        return {'indexed': self.shader_index_offset, 'total': action_count}

    @staticmethod
    def executed_stages(action_flags, flags):
        if action_flags & getattr(flags, 'DispatchRay', 0):
            return ()
        if action_flags & getattr(flags, 'MeshDispatch', 0):
            return MESH_STAGES
        if action_flags & flags.Dispatch:
            return ('Compute',)
        if action_flags & flags.Drawcall:
            return GRAPHICS_STAGES
        return ()

    def bound_shaders(self, state, stage_names):
        null_id = self.backend.ResourceId.Null()
        for stage_name in stage_names:
            stage = getattr(self.backend.ShaderStage, stage_name, None)
            if stage is None:
                continue
            shader = state.GetShader(stage)
            if shader == null_id:
                continue
            resource = str(shader)
            yield {'stage': stage_name, 'resourceId': resource, 'name': self.resources.get(resource, ''),
                   'entryPoint': label(state.GetShaderEntryPoint(stage))}

    def match_actions(self, query, draws_only, shader_query):
        if not query and not draws_only and not shader_query:
            return self.actions, len(self.actions)
        drawcall = getattr(getattr(self.backend, 'ActionFlags', None), 'Drawcall', None)
        if draws_only and drawcall is None:
            raise ReplayError('unsupported_backend', 'RenderDoc 1.43 action flags are required to filter draws.')
        numeric = int(query) if query.isascii() and query.isdecimal() else None
        ancestors = []
        visible = set()
        count = 0
        for index, row in enumerate(self.actions):
            del ancestors[row['depth']:]
            native = self.native_actions.get(row['eventId'])
            draw_matches = not draws_only or (native is not None and native.flags & drawcall)
            query_matches = row['eventId'] == numeric if numeric is not None else query in row['name'].casefold()
            shader_matches = not shader_query or any(
                shader_query == resource or shader_query in name or shader_query in entry_point
                for resource, name, entry_point in self.action_shaders.get(row['eventId'], ()))
            if draw_matches and query_matches and shader_matches:
                count += 1
                visible.add(index)
                for ancestor in reversed(ancestors):
                    if ancestor in visible:
                        break
                    visible.add(ancestor)
            ancestors.append(index)
        return [row for index, row in enumerate(self.actions) if index in visible], count

    def require_capture(self):
        if self.controller is None:
            raise ReplayError('no_capture', 'Open a local RenderDoc capture first.')

    def inspect(self, event_id, bound_views=None):
        self.require_capture()
        event_id = integer(event_id, 'eventId', 1, 0xffffffff)
        if event_id not in self.events:
            raise ReplayError('unknown_event', 'The requested event is not an action in the open capture.')
        self.controller.SetFrameEvent(event_id, False)
        state = self.controller.GetPipelineState()
        if not hasattr(state, 'GetAllUsedDescriptors'):
            raise ReplayError('unsupported_backend', 'RenderDoc 1.43 descriptor replay API is required.')
        stages = list(self.bound_shaders(state, STAGES))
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
            if bound_views is not None:
                bound_views.setdefault(key, descriptor)
            textures.append({
                'usage': usage, 'stage': stage, 'slot': slot, 'arrayElement': array_element,
                'resourceId': key, 'name': self.resources.get(key, key),
                'width': int(texture.width), 'height': int(texture.height), 'depth': int(texture.depth),
                'mips': int(texture.mips), 'arraySize': int(texture.arraysize),
                'format': label(texture.format.Name())
            })

        for shader in stages:
            stage_name = shader['stage']
            stage = getattr(self.backend.ShaderStage, stage_name)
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


    def debug(self, params):
        return debug_invocation(self, params, integer, ReplayError)

    def texture(self, params):
        if params.keys() - {'eventId', 'resourceId', 'mip', 'slice'}:
            raise ReplayError('invalid_request', 'Unknown texture preview parameter.')
        event_id = integer(params.get('eventId'), 'eventId', 1, 0xffffffff)
        resource = params.get('resourceId')
        if not isinstance(resource, str) or not 1 <= len(resource) <= 256 or '\0' in resource:
            raise ReplayError('invalid_request', 'Provide the bound texture resourceId.')
        requested_mip = params.get('mip', UNSET)
        requested_slice = params.get('slice', UNSET)
        if requested_mip is not UNSET:
            integer(requested_mip, 'mip', 0, 31)
        if requested_slice is not UNSET:
            integer(requested_slice, 'slice', 0, 0x7fffffff)

        views = {}
        details = self.inspect(event_id, views)
        if resource not in views:
            raise ReplayError('texture_not_bound', 'The texture is not listed in the selected event bindings.')
        texture, view = self.textures[resource], views[resource]
        if int(texture.depth) != 1:
            raise ReplayError('texture_preview_unsupported', '3D texture volume readback is not supported.')
        array_size = integer(int(texture.arraysize), 'texture arraySize', 1, 0x7fffffff)
        mip_count = integer(int(texture.mips), 'texture mip count', 1, 32)
        slice_index = integer(int(view.firstSlice) if requested_slice is UNSET else requested_slice,
                              'slice', 0, array_size - 1)
        start = integer(int(view.firstMip) if requested_mip is UNSET else requested_mip, 'mip', 0, mip_count - 1)
        end = mip_count if requested_mip is UNSET else start + 1
        texture_width = integer(int(texture.width), 'texture width', 1, 0xffffffff)
        texture_height = integer(int(texture.height), 'texture height', 1, 0xffffffff)
        for mip in range(start, end):
            width, height = max(1, texture_width >> mip), max(1, texture_height >> mip)
            if max(width, height) > MAX_PREVIEW_DIMENSION or width * height > MAX_PREVIEW_PIXELS:
                continue
            png = self.save_png(texture.resourceId, mip, slice_index, width, height)
            if png is not None:
                output = any(stage['stage'] == 'Pixel' for stage in details['pipeline']['stages']) and is_output_attachment(
                    self.controller.GetPipelineState(), resource, mip, slice_index)
                return {'eventId': event_id, 'resourceId': resource, 'mip': mip, 'slice': slice_index,
                        'width': width, 'height': height, 'outputAttachment': output,
                        'pngBase64': base64.b64encode(png).decode('ascii')}
        raise ReplayError('texture_preview_too_large', 'The requested texture has no selected mip within the PNG preview limits.')

    def save_png(self, resource_id, mip, slice_index, width, height):
        rd = self.backend
        save = rd.TextureSave()
        save.resourceId = resource_id
        save.destType = rd.FileType.PNG
        save.mip = mip
        save.slice.sliceIndex = slice_index
        try:
            with tempfile.TemporaryDirectory(prefix='unityshaderada-rdoc-') as directory:
                target = Path(directory) / 'texture.png'
                result = self.controller.SaveTexture(save, str(target))
                if result != rd.ResultCode.Succeeded:
                    raise ReplayError('texture_save_failed', 'RenderDoc could not save the texture: ' + label(result))
                with target.open('rb') as output:
                    png = output.read(MAX_PNG_BYTES + 1)
        except OSError as exc:
            raise ReplayError('texture_save_failed', 'Cannot read the temporary RenderDoc PNG: ' + label(exc))
        if len(png) > MAX_PNG_BYTES:
            return None
        if (len(png) < 45 or png[:16] != b'\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR' or
                struct.unpack('>II', png[16:24]) != (width, height) or
                png[24] != 8 or png[25] not in (0, 2, 4, 6) or png[26:29] != b'\0\0\0' or
                png[-12:] != b'\x00\x00\x00\x00IEND\xae\x42\x60\x82'):
            raise ReplayError('texture_save_failed', 'RenderDoc returned a PNG with unexpected dimensions or encoding.')
        return png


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
        'indexActionShaders': replay.index_action_shaders,
        'filterActions': replay.filter_actions,
        'inspect': lambda p: replay.inspect(p.get('eventId')),
        'texture': replay.texture,
        'pixel': lambda p: read_pixel(replay, p, integer, label, ReplayError),
        'vertices': lambda p: read_vertices(replay, p, integer, ReplayError),
        'debug': replay.debug,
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
