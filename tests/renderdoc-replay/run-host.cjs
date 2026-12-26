const assert = require('node:assert/strict');
const fs = require('node:fs');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {runLiveHost} = require('../unity-live-host.cjs');

const [python, mode] = process.argv.slice(2);
if (!python || !path.isAbsolute(python) || !fs.existsSync(python))
    throw new Error('Usage: node tests/renderdoc-replay/run-host.cjs /absolute/path/to/python [--vertices|--debug|--pixel]');

if (mode !== undefined && !['--vertices', '--debug', '--pixel'].includes(mode)) throw new Error('Unknown RenderDoc host test mode.');
const vertices = mode === '--vertices';
const debug = mode === '--debug';
const pixel = mode === '--pixel';
const host = pixel ? 'renderdoc-pixel.cjs' : debug ? 'renderdoc-debug.cjs' : vertices ? 'renderdoc-vertices.cjs' : 'renderdoc-frame.cjs';

const workspace = fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'ada-rdc-mock-')));
const capture = path.join(workspace, 'Fixture.rdc');
const trace = path.join(workspace, 'trace.json');
const content = 'RenderDoc protocol fixture. This is not a native capture.\n';
fs.writeFileSync(capture, content);
process.env.ADA_RENDERDOC_PYTHON = python;
process.env.ADA_RENDERDOC_TRACE = trace;
process.env.PYTHONPATH = path.join(__dirname, 'mock');
process.env.ADA_RENDERDOC_PIXEL_FIXTURE = pixel ? '1' : '0';
process.env.ADA_RENDERDOC_VERTEX_FIXTURE = vertices || debug ? '1' : '0';
const shader = path.join(workspace, 'Assets', 'ShaderTrace.hlsl');
const shaderText = 'float fixtureEntry() {\n  float counter = 0;\n  counter++;\n  counter++;\n  return counter;\n}\n';
if (debug) {
    fs.mkdirSync(path.dirname(shader), {recursive: true});
    fs.writeFileSync(shader, shaderText);
    process.env.ADA_RENDERDOC_DEBUG_SOURCE = shader;
}

runLiveHost(workspace, host, process.env.ADA_EXTENSION_ROOT || path.resolve(__dirname, '../..'))
    .then(() => {
        const sequence = JSON.parse(fs.readFileSync(trace, 'utf8'));
        assert.deepEqual(sequence.slice(-3), ['controller-close', 'capture-close', 'shutdown']);
        if (debug) {
            assert.deepEqual(sequence.filter(item => Array.isArray(item) && item[0].startsWith('debug-')), [
                ['debug-vertex', 7, 1, 7, 1],
                ['debug-pixel', 4, 5, 0xffffffff, 0xffffffff, 0]
            ]);
            assert.equal(sequence.filter(item => item === 'free-debug-trace').length, 2);
            assert.equal(fs.readFileSync(shader, 'utf8'), shaderText);
        } else if (pixel) {
            assert.deepEqual(sequence.filter(item => Array.isArray(item) && item[0] === 'pick-pixel'), [
                ['pick-pixel', 'Texture/1', 23, 11, 1, 1, 0],
                ['pick-pixel', 'Texture/1', 25, 13, 0, 0, 0]
            ]);
        } else if (vertices) {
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
