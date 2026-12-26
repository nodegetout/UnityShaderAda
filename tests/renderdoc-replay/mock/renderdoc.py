import json
import os
from pathlib import Path
import runpy

fixtures = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'test_replay.py'))
trace = []
mock = fixtures['backend'](trace)
original_open = mock.OpenCaptureFile


def open_file():
    capture = original_open()
    original_capture = capture.OpenCapture

    def open_capture(*args):
        result, controller = original_capture(*args)
        earlier = controller.GetRootActions()
        controller.GetRootActions = lambda: earlier + [fixtures['action'](i) for i in range(8, 158)]
        return result, controller

    capture.OpenCapture = open_capture
    return capture


def shutdown_replay():
    trace.append('shutdown')
    Path(os.environ['ADA_RENDERDOC_TRACE']).write_text(json.dumps(trace), encoding='utf-8')


globals().update(vars(mock))
OpenCaptureFile = open_file
ShutdownReplay = shutdown_replay
