from enum import IntFlag
from pathlib import Path
from types import SimpleNamespace as Item


class ActionFlags(IntFlag):
    Drawcall = 1
    Indexed = 2
    MeshDispatch = 4


def variable(name, value):
    return Item(name=name, type='Float', rows=1, columns=1, value=Item(f32v=[value]), members=[])


def install(controller, state, trace, source):
    old_shader = state.GetShader
    state.GetShader = lambda stage: 'Shader/Vertex' if stage == 0 else old_shader(stage)
    old_entry_point = state.GetShaderEntryPoint
    state.GetShaderEntryPoint = lambda stage: 'vert' if stage == 0 else old_entry_point(stage)
    old_actions = controller.GetRootActions

    def actions():
        current = old_actions()
        pending = list(current)
        while pending:
            action = pending.pop()
            action.flags = ActionFlags.Drawcall
            action.indexOffset = 0
            action.vertexOffset = 11
            action.baseVertex = 0
            pending.extend(action.children)
        return current

    controller.GetRootActions = actions
    controller.GetTextures()[0].msSamp = 1
    file = Item(filename=source, contents=Path(source).read_text(encoding='utf-8'))
    reflection = state.GetShaderReflection(0)
    reflection.debugInfo = Item(debuggable=True, files=[file])
    state.GetShaderReflection = lambda stage: reflection

    def start(stage):
        mappings = [
            Item(instruction=i, lineInfo=Item(fileIndex=0, lineStart=line, lineEnd=line,
                 colStart=1, colEnd=12, disassemblyLine=i + 10))
            for i, line in enumerate((1, 2, 4, 5))
        ]
        steps = [
            Item(stepIndex=i, nextInstruction=i, callstack=['fixtureEntry'],
                 changes=[Item(before=variable('counter', i - 1), after=variable('counter', i))])
            for i in range(4)
        ]
        return Item(instInfo=mappings, debugger=iter([steps, []]), inputs=[variable(stage + 'Input', 12.5)])

    def debug_vertex(vertex, instance, index, view):
        trace.append(('debug-vertex', vertex, instance, index, view))
        return start('vertex')

    def debug_pixel(x, y, options):
        trace.append(('debug-pixel', x, y, options.sample, options.primitive, options.view))
        return start('pixel')

    controller.DebugVertex = debug_vertex
    controller.DebugPixel = debug_pixel
    controller.ContinueDebug = lambda debugger: next(debugger, [])
    controller.FreeTrace = lambda released: trace.append('free-debug-trace')
