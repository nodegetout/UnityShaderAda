"""Bounded read of float4 clip-space positions from RenderDoc VSOut."""

import math
import struct

MAX_ROWS = 128
MAX_U32 = (1 << 32) - 1
MAX_U64 = (1 << 64) - 1
POSITION = struct.Struct('<4f')
INDEX_FORMATS = {1: 'B', 2: 'H', 4: 'I'}


def read_bytes(controller, resource, start, relative, length, size, error):
    if not (0 <= start <= MAX_U64 and 0 <= relative <= MAX_U64 and
            0 < length <= 512 and start + relative + length <= MAX_U64 and
            0 <= size <= MAX_U64 and (size == 0 or relative + length <= size)):
        raise error('vertex_data_unsupported', 'RenderDoc returned an invalid post-VS buffer range.')
    data = controller.GetBufferData(resource, start + relative, length)
    if len(data) != length:
        raise error('vertex_data_unsupported', 'RenderDoc returned a truncated post-VS buffer.')
    return data


def read_vertices(replay, params, integer, error):
    replay.require_capture()
    if params.keys() - {'eventId', 'instance', 'view', 'offset', 'limit'}:
        raise error('invalid_request', 'Unexpected vertex request parameter.')
    event_id = integer(params.get('eventId'), 'eventId', 1, MAX_U32)
    instance = integer(params.get('instance', 0), 'instance', 0, MAX_U32)
    view = integer(params.get('view', 0), 'view', 0, MAX_U32)
    offset = integer(params.get('offset', 0), 'offset', 0, MAX_U32)
    limit = integer(params.get('limit', 100), 'limit', 1, MAX_ROWS)
    if event_id not in replay.events:
        raise error('unknown_event', 'The requested event is not an action in the open capture.')
    action = next(action for action in replay.actions if action['eventId'] == event_id)
    if action['instanceCount'] <= 0:
        raise error('vertex_data_unsupported', 'The selected event has no draw instances.')
    if instance >= action['instanceCount']:
        raise error('invalid_request', 'The instance is outside the selected draw.')
    controller = replay.controller
    backend = replay.backend
    if not hasattr(controller, 'GetPostVSData') or not hasattr(controller, 'GetBufferData'):
        raise error('unsupported_backend', 'RenderDoc 1.43 vertex replay API is required.')
    controller.SetFrameEvent(event_id, False)
    state = controller.GetPipelineState()
    if not hasattr(state, 'MultiviewBroadcastCount'):
        raise error('unsupported_backend', 'RenderDoc 1.43 multiview replay API is required.')
    if view >= max(1, state.MultiviewBroadcastCount()):
        raise error('invalid_request', 'The view is outside the selected draw.')
    reflection = state.GetShaderReflection(backend.ShaderStage.Vertex)
    positions = [entry for entry in reflection.outputSignature
                 if entry.systemValue == backend.ShaderBuiltin.Position] if reflection else []
    if len(positions) != 1 or positions[0].varType != backend.VarType.Float or positions[0].compCount != 4:
        raise error('vertex_data_unsupported', 'VSOut requires a reflected float4 system position.')

    mesh = controller.GetPostVSData(instance, view, backend.MeshDataStage.VSOut)
    null_id = backend.ResourceId.Null()
    if (not mesh or mesh.status or mesh.vertexResourceId == null_id or not mesh.unproject or
            not POSITION.size <= mesh.vertexByteStride <= MAX_U32 or not 0 < mesh.numIndices <= MAX_U32):
        raise error('vertex_data_unsupported', 'RenderDoc did not expose readable VSOut clip-space positions.')
    total = mesh.numIndices
    if offset > total:
        raise error('invalid_request', 'The vertex page offset is outside VSOut.')
    end = min(offset + limit, total)
    indexed = mesh.indexResourceId != null_id
    count = end - offset
    indices = [None] * count
    if indexed:
        stride = mesh.indexByteStride
        if stride not in INDEX_FORMATS or not -(1 << 31) <= mesh.baseVertex < (1 << 31):
            raise error('vertex_data_unsupported', 'VSOut uses an unsupported index format.')
        if count:
            data = read_bytes(controller, mesh.indexResourceId, mesh.indexByteOffset,
                              offset * stride, count * stride, mesh.indexByteSize, error)
            indices = struct.unpack('<' + INDEX_FORMATS[stride] * count, data)
            restart_index = mesh.restartIndex & ((1 << (stride * 8)) - 1)
            if mesh.allowRestart and state.IsRestartEnabled() and restart_index in indices:
                raise error('vertex_data_unsupported', 'This VSOut page contains a primitive restart marker.')

    rows = []
    positions_by_vertex = {}
    for element, index in zip(range(offset, end), indices):
        vertex = element if index is None else index + mesh.baseVertex
        if not 0 <= vertex <= MAX_U32:
            raise error('vertex_data_unsupported', 'A VSOut index addresses an invalid vertex.')
        if vertex not in positions_by_vertex:
            data = read_bytes(controller, mesh.vertexResourceId, mesh.vertexByteOffset,
                              vertex * mesh.vertexByteStride, POSITION.size, mesh.vertexByteSize, error)
            position = POSITION.unpack(data)
            if not all(math.isfinite(value) for value in position):
                raise error('vertex_data_unsupported', 'VSOut contains a non-finite clip-space position.')
            positions_by_vertex[vertex] = list(position)
        rows.append({'element': element, 'vertex': vertex, 'index': index, 'position': positions_by_vertex[vertex]})
    return {'eventId': event_id, 'instance': instance, 'view': view, 'stage': 'vs-out',
            'indexed': indexed, 'offset': offset, 'total': total,
            'nextOffset': end if end < total else None, 'rows': rows}
