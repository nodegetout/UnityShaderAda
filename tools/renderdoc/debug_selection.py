"""Validate a shader debug selection against RenderDoc's original draw state."""
import struct

from shader_debug import MAX_STEPS, ShaderDebugError, read_shader_debug
from vertices import INDEX_FORMATS, MAX_U32, MAX_U64


def _vertex(replay, state, action, selection, integer, error):
    if selection.keys() - {'element', 'instance', 'view'}:
        raise error('invalid_request', 'Unexpected vertex shader debug selection parameter.')
    element = integer(selection.get('element'), 'element', 0, MAX_U32)
    instance = integer(selection.get('instance', 0), 'instance', 0, MAX_U32)
    view = integer(selection.get('view', 0), 'view', 0, MAX_U32)
    if element >= action.numIndices or instance >= action.numInstances:
        raise error('invalid_request', 'The element or instance is outside the selected draw.')
    if view >= max(1, state.MultiviewBroadcastCount()):
        raise error('invalid_request', 'The view is outside the selected draw.')

    flags = replay.backend.ActionFlags
    index = element
    if action.flags & flags.Indexed:
        binding = state.GetIBuffer()
        stride = binding.byteStride
        if stride not in INDEX_FORMATS or binding.resourceId == replay.backend.ResourceId.Null():
            raise error('debug_selection_unsupported', 'The draw has no supported original index binding.')
        relative = (action.indexOffset + element) * stride
        position = binding.byteOffset + relative
        if not (0 <= action.indexOffset <= MAX_U32 and 0 <= binding.byteOffset <= MAX_U64 and
                0 <= relative and relative + stride <= binding.byteSize and position + stride <= MAX_U64):
            raise error('debug_selection_unsupported', 'The requested element is outside the original index buffer binding.')
        raw = replay.controller.GetBufferData(binding.resourceId, position, stride)
        if len(raw) != stride:
            raise error('debug_selection_unsupported', 'RenderDoc returned an incomplete original index.')
        index = struct.unpack('<' + INDEX_FORMATS[stride], raw)[0]
        if state.IsRestartEnabled() and index == (state.GetRestartIndex() & ((1 << (stride * 8)) - 1)):
            raise error('debug_selection_unsupported', 'The requested element is a primitive restart marker.')
        index += action.baseVertex
        if not 0 <= index <= MAX_U32:
            raise error('debug_selection_unsupported', 'The draw base vertex produces an invalid vertex index.')
    else:
        # Like BufferViewer, pass the relative element for both arguments.
        # D3D11/D3D12/Vulkan DebugVertex apply vertexOffset while fetching inputs.
        if not 0 <= action.vertexOffset <= MAX_U32 - element:
            raise error('debug_selection_unsupported', 'The draw start vertex produces an invalid vertex index.')
    return {'vertex': element, 'instance': instance, 'index': index, 'view': view}


def is_output_attachment(state, resource, mip, slice_index):
    outputs = [*state.GetOutputTargets(), state.GetDepthTarget()]
    return any(str(item.resource) == resource and item.firstMip == mip and item.firstSlice == slice_index
               for item in outputs)


def _pixel(replay, state, selection, integer, error):
    if selection.keys() - {'resourceId', 'mip', 'slice', 'x', 'y', 'sample', 'primitive', 'view'}:
        raise error('invalid_request', 'Unexpected pixel shader debug selection parameter.')
    resource = selection.get('resourceId')
    if not isinstance(resource, str) or not 1 <= len(resource) <= 256 or '\0' in resource:
        raise error('invalid_request', 'Provide the current color or depth attachment resourceId.')
    mip = integer(selection.get('mip'), 'mip', 0, 31)
    slice_index = integer(selection.get('slice'), 'slice', 0, MAX_U32)
    x = integer(selection.get('x'), 'x', 0, MAX_U32)
    y = integer(selection.get('y'), 'y', 0, MAX_U32)
    # DebugPixel's view is relative to the bound attachment, not a global array slice.
    view = integer(selection.get('view', 0), 'view', 0, 0)
    texture = replay.textures.get(resource)
    if texture is None or not is_output_attachment(state, resource, mip, slice_index):
        raise error('debug_attachment_not_bound', 'Select the current color or depth attachment mip and first slice.')
    if not (texture.depth == 1 and mip < texture.mips and slice_index < texture.arraysize and
            texture.width > 0 and texture.height > 0):
        raise error('debug_selection_unsupported', 'The selected attachment subresource is not supported.')
    width, height = max(1, texture.width >> mip), max(1, texture.height >> mip)
    if x >= width or y >= height:
        raise error('invalid_request', 'The pixel is outside the selected attachment mip.')
    native = {'x': x, 'y': y, 'view': view}
    if 'sample' in selection:
        native['sample'] = integer(selection['sample'], 'sample', 0, max(1, texture.msSamp) - 1)
    if 'primitive' in selection:
        native['primitive'] = integer(selection['primitive'], 'primitive', 0, MAX_U32)
    return native


def debug_invocation(replay, params, integer, error):
    replay.require_capture()
    if params.keys() - {'eventId', 'stage', 'selection', 'maxSteps'}:
        raise error('invalid_request', 'Unexpected shader debug request parameter.')
    stage, selection = params.get('stage'), params.get('selection')
    if stage not in ('vertex', 'pixel') or not isinstance(selection, dict):
        raise error('invalid_request', 'Specify a vertex or pixel shader debug selection.')
    event = integer(params.get('eventId'), 'eventId', 1, MAX_U32)
    max_steps = integer(params.get('maxSteps', 128), 'maxSteps', 1, MAX_STEPS)
    action = replay.native_actions.get(event)
    if action is None:
        raise error('unknown_event', 'The requested event is not an action in the open capture.')
    flags = getattr(replay.backend, 'ActionFlags', None)
    if flags is None:
        raise error('unsupported_backend', 'RenderDoc 1.43 action flags are required for shader debugging.')
    allowed = flags.Drawcall
    if stage == 'pixel':
        allowed |= getattr(flags, 'MeshDispatch', 0)
    if not (action.flags & allowed):
        raise error('debug_selection_unsupported', 'Select a draw action with a bound shader.')
    replay.controller.SetFrameEvent(event, False)
    state = replay.controller.GetPipelineState()
    reflection = state.GetShaderReflection(getattr(replay.backend.ShaderStage, stage.title()))
    if reflection is None:
        raise error('debug_unavailable', 'No {} shader is bound to the selected event.'.format(stage))
    options = (_vertex(replay, state, action, selection, integer, error) if stage == 'vertex'
               else _pixel(replay, state, selection, integer, error))
    try:
        return {'eventId': event, **read_shader_debug(replay.controller, replay.backend, stage, reflection, options, max_steps)}
    except ShaderDebugError as exc:
        raise error(exc.code, str(exc)) from exc
