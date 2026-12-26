"""Read one typed color pixel using RenderDoc's native replay coordinates."""

import math

MAX_U32 = (1 << 32) - 1
MAX_SLICE = (1 << 31) - 1
MAX_SAMPLES = 64
# Each entry identifies the PixelValue union member and supported component byte widths.
COMPONENT_TYPES = {
    'Float': ('float', 'floatValue', (2, 4)),
    'UNorm': ('float', 'floatValue', (1, 2)),
    'SNorm': ('float', 'floatValue', (1, 2)),
    'UNormSRGB': ('float', 'floatValue', (1,)),
    'UInt': ('uint', 'uintValue', (1, 2, 4)),
    'SInt': ('sint', 'intValue', (1, 2, 4)),
}


def channel_value(value, kind, byte_width, error):
    if kind == 'float' and type(value) in (float, int):
        if math.isfinite(value):
            return value
        if math.isnan(value):
            return 'NaN'
        return '-Infinity' if value < 0 else 'Infinity'
    if kind in ('uint', 'sint') and type(value) is int:
        bits = byte_width * 8
        minimum, maximum = (0, (1 << bits) - 1) if kind == 'uint' else (-(1 << (bits - 1)), (1 << (bits - 1)) - 1)
        if minimum <= value <= maximum:
            return value
    raise error('pixel_read_failed', 'RenderDoc returned an invalid pixel component.')


def read_pixel(replay, params, integer, label, error):
    replay.require_capture()
    if params.keys() - {'eventId', 'resourceId', 'mip', 'slice', 'x', 'y', 'sample'}:
        raise error('invalid_request', 'Unknown pixel sampling parameter.')
    event_id = integer(params.get('eventId'), 'eventId', 1, MAX_U32)
    resource = params.get('resourceId')
    if not isinstance(resource, str) or not 1 <= len(resource) <= 256 or '\0' in resource:
        raise error('invalid_request', 'Provide the bound texture resourceId.')
    mip = integer(params.get('mip'), 'mip', 0, 31)
    slice_index = integer(params.get('slice'), 'slice', 0, MAX_SLICE)
    x = integer(params.get('x'), 'x', 0, MAX_U32)
    y = integer(params.get('y'), 'y', 0, MAX_U32)
    sample = integer(params.get('sample', 0), 'sample', 0, MAX_SAMPLES - 1)

    bound = {}
    replay.inspect(event_id, bound)
    if resource not in bound:
        raise error('texture_not_bound', 'The texture is not listed in the selected event bindings.')
    rd = replay.backend
    controller = replay.controller
    if not all(hasattr(controller, name) for name in ('PickPixel', 'GetFatalErrorStatus')) or not hasattr(rd, 'Subresource'):
        raise error('unsupported_backend', 'RenderDoc 1.43 pixel sampling replay API is required.')
    texture = replay.textures[resource]
    if texture.dimension != 2 or texture.depth != 1 or texture.creationFlags & rd.TextureCategory.DepthTarget:
        raise error('pixel_format_unsupported', 'Pixel sampling requires a 2D color texture.')
    fmt = texture.format
    component = next((spec for name, spec in COMPONENT_TYPES.items()
                      if fmt.compType == getattr(rd.CompType, name)), None)
    if fmt.Special() or component is None or not 1 <= fmt.compCount <= 4 or fmt.compByteWidth not in component[2]:
        raise error('pixel_format_unsupported', 'Pixel sampling requires a regular typed color format.')

    mip_count = integer(texture.mips, 'texture mip count', 1, 32)
    array_size = integer(texture.arraysize, 'texture array size', 1, MAX_SLICE)
    sample_count = integer(texture.msSamp, 'texture sample count', 1, MAX_SAMPLES)
    integer(mip, 'mip', 0, mip_count - 1)
    integer(slice_index, 'slice', 0, array_size - 1)
    integer(sample, 'sample', 0, sample_count - 1)
    width = max(1, integer(texture.width, 'texture width', 1, MAX_U32) >> mip)
    height = max(1, integer(texture.height, 'texture height', 1, MAX_U32) >> mip)
    integer(x, 'x', 0, width - 1)
    integer(y, 'y', 0, height - 1)

    if controller.GetFatalErrorStatus() != rd.ResultCode.Succeeded:
        raise error('pixel_read_failed', 'RenderDoc replay is already in a failed state.')
    pixel = controller.PickPixel(texture.resourceId, x, y, rd.Subresource(mip, slice_index, sample),
                                 rd.CompType.Typeless)
    if pixel is None or controller.GetFatalErrorStatus() != rd.ResultCode.Succeeded:
        raise error('pixel_read_failed', 'RenderDoc could not read the requested pixel.')
    kind, field, _ = component
    try:
        channels = getattr(pixel, field)
        values = [channel_value(channels[index], kind, fmt.compByteWidth, error) for index in range(fmt.compCount)]
    except (AttributeError, IndexError, TypeError):
        raise error('pixel_read_failed', 'RenderDoc returned an incomplete pixel value.')
    return {'eventId': event_id, 'resourceId': resource, 'mip': mip, 'slice': slice_index, 'x': x, 'y': y,
            'sample': sample, 'sampleCount': sample_count, 'width': width, 'height': height,
            'format': label(fmt.Name()), 'kind': kind, 'values': values}
