"""Bounded RenderDoc 1.43 shader invocation trace serialization.

The caller selects an event before invoking this module. Source snippets come
only from captured debug information. No source files are opened here.
"""

import json
import math
import struct
from bisect import bisect_right
from itertools import islice

MAX_STEPS = 512
MAX_BATCHES = 512
MAX_TRACE_BYTES = 240 * 1024
MAX_INPUT_BYTES = 24 * 1024
MAX_SOURCE_FILE_CHARS = 256 * 1024
MAX_SOURCE_FILE_CACHE = 16
MAX_MAPPINGS = 262144
UINT32_MAX = (1 << 32) - 1


class ShaderDebugError(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def _text(value, limit=256):
    return ''.join(' ' if ord(char) < 32 or 127 <= ord(char) <= 159 else char
                   for char in str(value)[:limit])


def _enum(value):
    return _text(getattr(value, 'name', value), 64).rsplit('.', 1)[-1]


def _unsigned(value, name, maximum=UINT32_MAX):
    if type(value) is not int or not 0 <= value <= maximum:
        raise ShaderDebugError('invalid_request', '{} must be an integer from 0 to {}.'.format(name, maximum))
    return value


def _selection(controller, backend, stage, options):
    if stage == 'vertex':
        return controller.DebugVertex(
            _unsigned(options.get('vertex'), 'vertex'),
            _unsigned(options.get('instance', 0), 'instance'),
            _unsigned(options.get('index'), 'index'),
            _unsigned(options.get('view', 0), 'view'),
        )
    x = _unsigned(options.get('x'), 'x')
    y = _unsigned(options.get('y'), 'y')
    inputs = backend.DebugPixelInputs()
    for name in ('sample', 'primitive', 'view'):
        if name in options:
            setattr(inputs, name, _unsigned(options[name], name))
    return controller.DebugPixel(x, y, inputs)


_value_fields = {
    'Float': 'f32v', 'Double': 'f64v', 'Half': 'f16v',
    'SInt': 's32v', 'UInt': 'u32v', 'SLong': 's64v', 'ULong': 'u64v',
    'SShort': 's16v', 'UShort': 'u16v', 'SByte': 's8v', 'UByte': 'u8v', 'Bool': 'u32v',
}


def _number(value):
    if isinstance(value, float) and not math.isfinite(value):
        return str(value)
    if isinstance(value, int) and abs(value) > 9007199254740991:
        return str(value)
    return value


def _variable(variable, depth=0):
    if variable is None or not variable.name:
        return None
    kind = _enum(variable.type)
    count = min(16, max(0, int(variable.rows) * int(variable.columns)))
    result = {'name': _text(variable.name, 128), 'type': kind,
              'rows': int(variable.rows), 'columns': int(variable.columns)}
    field = _value_fields.get(kind)
    values = getattr(variable.value, field, ()) if field else ()
    numbers = []
    for raw in islice(values, count):
        if kind == 'Half' and isinstance(raw, int):
            raw = struct.unpack('<e', struct.pack('<H', raw & 0xffff))[0]
        numbers.append(_number(raw))
    if numbers:
        result['values'] = numbers
    if depth < 2:
        members = [_variable(member, depth + 1) for member in islice(variable.members, 3)]
        if any(member is not None for member in members):
            result['members'] = [member for member in members if member is not None]
    return result


def _encoded_size(value):
    return len(json.dumps(value, ensure_ascii=True, allow_nan=False))


class _SourceMap:
    def __init__(self, trace, reflection):
        self.info = trace.instInfo
        size = min(len(self.info), MAX_MAPPINGS)
        self.instructions = [self.info[index].instruction for index in range(size)]
        self.complete = size == len(self.info)
        self.files = getattr(getattr(reflection, 'debugInfo', None), 'files', [])
        self._line_cache = {}

    def lookup(self, instruction, step):
        if not self.instructions or (not self.complete and instruction > self.instructions[-1]):
            return
        index = bisect_right(self.instructions, instruction) - 1
        if index < 0:
            return
        line = self.info[index].lineInfo
        if line.disassemblyLine > 0:
            step['disassemblyLine'] = line.disassemblyLine
        if not (0 <= line.fileIndex < len(self.files) and line.lineStart > 0):
            return
        file = self.files[line.fileIndex]
        if not file.filename:
            return
        info = {'file': _text(file.filename, 1024), 'line': line.lineStart}
        for python_name, json_name in (('colStart', 'column'), ('lineEnd', 'endLine'), ('colEnd', 'endColumn')):
            value = getattr(line, python_name)
            if value:
                info[json_name] = value
        if line.fileIndex not in self._line_cache and len(self._line_cache) < MAX_SOURCE_FILE_CACHE:
            contents = file.contents
            self._line_cache[line.fileIndex] = contents.splitlines() if len(contents) <= MAX_SOURCE_FILE_CHARS else ()
        lines = self._line_cache.get(line.fileIndex, ())
        if line.lineStart <= len(lines):
            info['text'] = _text(lines[line.lineStart - 1], 350)
        step['source'] = info


def _step(state, mappings):
    item = {'step': state.stepIndex, 'instruction': state.nextInstruction, 'callstack': [
        _text(name, 128) for name in islice(state.callstack, 12)], 'changes': []}
    for change in islice(state.changes, 16):
        before, after = _variable(change.before), _variable(change.after)
        if before is not None or after is not None:
            item['changes'].append({key: value for key, value in (('before', before), ('after', after))
                                    if value is not None})
    if len(state.changes) > 16:
        item['changesTruncated'] = True
    mappings.lookup(state.nextInstruction, item)
    return item


def _serialize(controller, trace, reflection, stage, max_steps):
    mappings = _SourceMap(trace, reflection)
    inputs = []
    input_bytes = 0
    for variable in islice(trace.inputs, 32):
        item = _variable(variable)
        if item is None:
            continue
        input_bytes += _encoded_size(item) + 1
        if input_bytes > MAX_INPUT_BYTES:
            break
        inputs.append(item)
    steps = []
    limit = MAX_TRACE_BYTES - min(input_bytes, MAX_INPUT_BYTES)
    used = 0
    complete = False
    stopped = False
    for _ in range(min(MAX_BATCHES, max_steps)):
        batch = controller.ContinueDebug(trace.debugger)
        if not batch:
            complete = True
            break
        for state in batch:
            if len(steps) >= max_steps:
                stopped = True
                break
            if steps and state.stepIndex <= steps[-1]['step']:
                raise ShaderDebugError('debug_trace_invalid', 'RenderDoc returned non-progressing shader debug steps.')
            item = _step(state, mappings)
            used += _encoded_size(item) + 1
            if used > limit:
                stopped = True
                break
            steps.append(item)
        if stopped or len(steps) >= max_steps:
            break
    if not steps:
        raise ShaderDebugError('debug_unavailable', 'RenderDoc returned no readable shader debug steps.')
    source = any('source' in step for step in steps)
    result = {'stage': stage, 'steps': steps, 'inputs': inputs, 'complete': complete,
              'truncated': not complete, 'sourceMapping': source}
    if not source:
        result['reason'] = 'No source mapping is available for the returned steps. Debug symbols or source may be missing.'
    return result


def read_shader_debug(controller, backend, stage, reflection, selection, max_steps=128):
    """Read one vertex or pixel invocation. The trace always belongs to this request."""
    if stage not in ('vertex', 'pixel') or not isinstance(selection, dict):
        raise ShaderDebugError('invalid_request', 'Specify a vertex or pixel debug selection.')
    _unsigned(max_steps, 'max_steps', MAX_STEPS)
    if max_steps == 0:
        raise ShaderDebugError('invalid_request', 'max_steps must be at least one.')
    debug_info = getattr(reflection, 'debugInfo', None)
    if debug_info is not None and not getattr(debug_info, 'debuggable', True):
        reason = _text(getattr(debug_info, 'debugStatus', ''), 512)
        raise ShaderDebugError('debug_unavailable', reason or 'This shader is not debuggable in RenderDoc.')
    if not all(callable(getattr(controller, name, None)) for name in (
        'DebugVertex' if stage == 'vertex' else 'DebugPixel', 'ContinueDebug', 'FreeTrace'
    )):
        raise ShaderDebugError('debug_unavailable', 'Use a RenderDoc 1.43 replay build with shader debugging support.')
    trace = None
    try:
        trace = _selection(controller, backend, stage, selection)
        if trace is None or trace.debugger is None:
            raise ShaderDebugError('debug_unavailable',
                                   'RenderDoc could not debug this invocation. Check capture/API support and selection.')
        return _serialize(controller, trace, reflection, stage, max_steps)
    finally:
        if trace is not None:
            controller.FreeTrace(trace)
