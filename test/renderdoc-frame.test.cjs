const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readCapture, readActionPage, readEventDetails, RenderDocActionPages} = require('../out/renderDocFrame');

function action(eventId, parentEventId = null, depth = 0) {
    return {eventId, actionId:eventId, parentEventId, depth, name:'Draw', flags:'Drawcall',
        indexCount:3, instanceCount:1};
}

test('validates bounded RenderDoc replay fields, page continuity, ancestry, and bindings', () => {
    assert.deepEqual(readCapture({graphicsApi:'D3D11', actionCount:3, ignored:true}), {graphicsApi:'D3D11', actionCount:3});
    assert.throws(() => readCapture({graphicsApi:'D3D11', actionCount:100001}), /actionCount/);
    const first = {actions:[action(3), action(7,3,1)], total:3, nextOffset:2};
    const second = {actions:[action(9,7,2)], total:3, nextOffset:null};
    const accumulator = new RenderDocActionPages(3);
    assert.equal(accumulator.append(first, 2).nextOffset, 2);
    first.actions[0].name = 'Only the input changed';
    assert.equal(accumulator.rows[0].name, 'Draw');

    for (const corrupted of [
        {...second, nextOffset:3},
        {...second, total:4},
        {...second, actions:[action(7,7,2)]},
        {...second, actions:[action(9,3,2)]},
        {...second, actions:[action(9,7,3)]},
        {...second, actions:[]},
    ]) assert.throws(() => accumulator.append(corrupted, 2), /Invalid RenderDoc/);
    assert.deepEqual([accumulator.rows.length, accumulator.nextOffset], [2,2]);
    assert.equal(accumulator.append(second,2).nextOffset, null);
    assert.deepEqual(accumulator.rows.map(item => item.eventId), [3,7,9]);
    assert.throws(() => accumulator.append(second), /end of the action tree/);
    assert.equal(new RenderDocActionPages(0).append({actions:[],total:0,nextOffset:null}).nextOffset, null);
    assert.throws(() => readActionPage({actions:[{...action(1), name:'😀'.repeat(513)}],total:1,nextOffset:null},0,1), /action.name/);

    const shader = {stage:'Pixel',resourceId:'ResourceId::7',entryPoint:'frag'};
    const binding = {usage:'read-only',stage:'Pixel',slot:4,arrayElement:2,resourceId:'ResourceId::8',
        name:'Source',width:128,height:64,depth:1,mips:8,arraySize:1,format:'RGBA8'};
    const target = {...binding,usage:'depth-target',stage:null,slot:0,arrayElement:null};
    const pipeline = {graphicsApi:'D3D11',topology:'TriangleList',stages:[shader]};
    const event = {eventId:7,pipeline,textures:[binding,target],truncated:false};
    assert.deepEqual(readEventDetails(event,7),event);
    assert.notEqual(readEventDetails(event,7).textures[0], binding);
    assert.throws(() => readEventDetails(event,9), /eventId/);
    for (const corrupted of [
        {...event,pipeline:{...pipeline,stages:[shader,shader]}},
        {...event,textures:[{...binding,stage:'Vertex'}]},
        {...event,textures:[{...binding,usage:'color-target'}]},
        {...event,textures:[{...target,slot:2}]},
        {...event,textures:[{...binding,arrayElement:-1}]},
        {...event,textures:[{...binding,depth:0}]},
        {...event,textures:[{...binding,format:'RGBA8\u0000'}]},
        {...event,truncated:true},
    ]) assert.throws(() => readEventDetails(corrupted,7), /Invalid RenderDoc/);
});
