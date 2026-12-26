const assert = require('node:assert/strict');
const test = require('node:test');
const { RenderDocTraceSession } = require('../out/renderDocDebugAdapter.js');

const path = '/captured/project/Pass.hlsl';
const value = { name: 'pos', type: 'Float', rows: 1, columns: 2, values: [1, 2] };

function session() {
  const messages = [];
  let sequence = 1;
  const trace = {
    eventId: 7, stage: 'vertex', complete: false, truncated: true, sourceMapping: true,
    inputs: [value],
    steps: [
      { step: 0, instruction: 2, callstack: ['vertex'], changes: [],
        source: { file: path, line: 3, text: 'vertex();' } },
      { step: 1, instruction: 3, callstack: ['vertex'], changes: [],
        source: { file: path, line: 3, text: 'vertex();' } },
      { step: 2, instruction: 5, callstack: ['vertex', 'helper'], changes: [{ after: value }],
        source: { file: path, line: 5, text: 'helper();' } },
      { step: 3, instruction: 8, callstack: ['vertex'], changes: [],
        source: { file: path, line: 6, text: 'return pos;' } },
    ],
  };
  const replay = new RenderDocTraceSession(trace, message => messages.push(message));
  const request = (command, args = {}) => {
    const mark = messages.length;
    replay.handle({ seq: sequence++, type: 'request', command, arguments: args });
    return messages.slice(mark);
  };
  return { request, trace };
}

function launch(request) {
  assert.equal(request('initialize')[0].body.supportsConfigurationDoneRequest, true);
  assert.equal(request('launch')[1].event, 'initialized');
  assert.equal(request('configurationDone')[1].body.reason, 'entry');
}

test('renders immutable captured source and variables, stepping into and out of a function', () => {
  const { request, trace } = session();
  launch(request);
  trace.steps[0].source.text = 'different';
  const args = { threadId: 1 };
  const [initial] = request('stackTrace', args)[0].body.stackFrames;
  assert.equal(initial.line, 3);
  assert.equal(initial.source.path, undefined);
  assert.equal(request('source', { sourceReference: initial.source.sourceReference })[0].body.content,
    '\n\nvertex();\n\nhelper();\nreturn pos;');
  assert.equal(request('source', { source: { path } })[0].success, false);
  assert.equal(request('stepIn', args)[2].body.reason, 'step');
  const [frame, caller] = request('stackTrace', args)[0].body.stackFrames;
  assert.equal(frame.name, 'helper');
  assert.equal(caller.name, 'vertex');
  const { scopes } = request('scopes', { frameId: frame.id })[0].body;
  const changes = request('variables', scopes[1])[0].body.variables;
  assert.deepEqual(changes, [{ name: 'pos (after)', type: 'Float', value: '[1, 2]', variablesReference: 0 }]);
  assert.equal(request('stepOut', args)[2].body.reason, 'step');
  assert.equal(request('variables', scopes[1])[0].success, false);
  assert.equal(request('stackTrace', args)[0].body.stackFrames[0].line, 6);
});

test('honors captured breakpoints and terminates a truncated trace', () => {
  const { request } = session();
  launch(request);
  const args = { threadId: 1 };
  const [{ source }] = request('stackTrace', args)[0].body.stackFrames;
  assert.equal(request('setBreakpoints', { source: { path }, breakpoints: [{ line: 5 }] })[0].body.breakpoints[0].verified, false);
  const { breakpoints } = request('setBreakpoints', { source, breakpoints: [{ line: 5 }, { line: 4 }] })[0].body;
  assert.deepEqual(breakpoints.map(point => point.verified), [true, false]);
  assert.equal(request('continue', args)[2].body.reason, 'breakpoint');
  const final = request('continue', args);
  assert.match(final[2].body.output, /truncated/);
  assert.equal(final[3].event, 'terminated');
  assert.equal(request('disconnect').length, 1);
});

test('steps over a recorded callee when it has no breakpoint', () => {
  const { request } = session();
  launch(request);
  const args = { threadId: 1 };
  assert.equal(request('next', args)[2].body.reason, 'step');
  assert.equal(request('stackTrace', args)[0].body.stackFrames[0].line, 6);
});
