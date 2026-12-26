from enum import IntFlag
from types import SimpleNamespace


class ActionFlags(IntFlag):
    Drawcall = 1
    Dispatch = 2
    MeshDispatch = 4
    PushMarker = 8
    Copy = 16


ShaderStage = SimpleNamespace(Vertex=0, Hull=1, Domain=2, Geometry=3, Pixel=4, Compute=5,
                              Task=6, Mesh=7)


def install(controller, earlier, later, succeeded):
    earlier[0].flags = ActionFlags.PushMarker
    earlier[0].children[0].flags = ActionFlags.Drawcall
    earlier[1].flags = ActionFlags.Dispatch
    for action in later:
        action.flags = ActionFlags.Copy
    later[0].flags = ActionFlags.MeshDispatch
    later[-1].flags = ActionFlags.Drawcall

    stage = ShaderStage
    graphics = {
        stage.Vertex: ('Shader/12', 'vertWorld'),
        stage.Pixel: ('Shader/300', 'fragOpaque'),
    }
    bindings = {
        2: graphics,
        5: graphics,
        # RenderDoc may report still-bound graphics state while replaying a compute event.
        7: {**graphics, stage.Compute: ('Shader/91', 'dispatchMain')},
        8: {stage.Mesh: ('Shader/46', 'meshMain')},
        156: graphics,
        157: {**graphics, stage.Vertex: ('Shader/13', 'vertOverlay')},
    }
    names = {
        'Shader/12': 'World Vertices',
        'Shader/13': 'Overlay Vertices',
        'Shader/46': 'Mesh Processing',
        'Shader/91': 'Counter Compute',
        'Shader/300': 'Opaque Surface',
    }
    original_resources = controller.GetResources
    controller.GetResources = lambda: original_resources() + [
        SimpleNamespace(resourceId=resource, name=name) for resource, name in names.items()
    ]

    frame = None
    set_frame = controller.SetFrameEvent

    def set_frame_event(event_id, force):
        nonlocal frame
        frame = event_id
        return set_frame(event_id, force)

    def shader_binding(shader_stage):
        return bindings.get(frame, {}).get(shader_stage, ('Null', ''))

    controller.SetFrameEvent = set_frame_event
    state = controller.GetPipelineState()
    state.GetShader = lambda shader_stage: shader_binding(shader_stage)[0]
    state.GetShaderEntryPoint = lambda shader_stage: shader_binding(shader_stage)[1]
    controller.GetFatalErrorStatus = lambda: succeeded
