const assert = require('node:assert/strict');
const fs = require('node:fs');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

const [python, mode] = process.argv.slice(2);
if (!python || !path.isAbsolute(python) || !fs.existsSync(python))
    throw new Error('Usage: node tests/renderdoc-replay/run-host.cjs /absolute/path/to/python [--vertices]');

if (mode !== undefined && mode !== '--vertices') throw new Error('Unknown RenderDoc host test mode.');
const vertices = mode === '--vertices';

const workspace = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'ada-rdc-mock-')));
const capture = path.join(workspace, 'Fixture.rdc');
const trace = path.join(workspace, 'trace.json');
const content = 'RenderDoc protocol fixture. This is not a native capture.\n';
fs.writeFileSync(capture, content);
process.env.ADA_RENDERDOC_PYTHON = python;
process.env.ADA_RENDERDOC_TRACE = trace;
process.env.PYTHONPATH = path.join(__dirname, 'mock');
process.env.ADA_RENDERDOC_VERTEX_FIXTURE = vertices ? '1' : '0';

runLiveHost(workspace, vertices ? 'renderdoc-vertices.cjs' : 'renderdoc-frame.cjs', process.env.ADA_EXTENSION_ROOT || path.resolve(__dirname, '../..'))
    .then(() => {
        const sequence = JSON.parse(fs.readFileSync(trace, 'utf8'));
        assert.deepEqual(sequence.slice(-3), ['controller-close', 'capture-close', 'shutdown']);
        if (vertices) {
            assert.deepEqual(sequence.filter(item => Array.isArray(item) && item[0] === 'vertices'),
                [['vertices', 0, 0, 'VSOut'], ['vertices', 1, 1, 'VSOut'], ['vertices', 0, 0, 'VSOut']]);
        } else {
            assert.ok(sequence.some(item => Array.isArray(item) && item[0] === 'event' && item[1] === 157));
            assert.deepEqual(sequence.filter(item => Array.isArray(item) && item[0] === 'texture'),
                [['texture', 1, 1], ['texture', 0, 0]]);
        }
        assert.equal(fs.readFileSync(capture, 'utf8'), content);
        console.log('ADA_CHECK Mock RenderDoc child closed replay resources and preserved the capture file.');
        fs.rmSync(workspace, {recursive: true, force: true});
    }, error => {
        console.error(error);
        process.exitCode = 1;
    }).catch(error => {
        console.error(error);
        process.exitCode = 1;
    });
