const assert = require('node:assert/strict');
const {setTimeout: delay} = require('node:timers/promises');
const {test} = require('node:test');
const {RenderDocClient, RenderDocRemoteError} = require('../out/renderDocClient');

const adapter = `
const readline = require('node:readline');
const line = readline.createInterface({input:process.stdin, crlfDelay:Infinity});
line.on('line', text => {
    const {id, method, params} = JSON.parse(text);
    const payload = {id, ok:true, result:{pid:process.pid, echo:params.echo, method, argument:process.argv[1]}};
    const frame = JSON.stringify(payload) + '\\r\\n';
    switch (params.mode) {
        case 'wait': return;
        case 'exit': return process.exit(3);
        case 'wrong-id': return process.stdout.write(JSON.stringify({...payload, id:id+'9'})+'\\n');
        case 'wrong-shape': return process.stdout.write(JSON.stringify({...payload, result:[]})+'\\n');
        case 'foreign-field': return process.stdout.write(JSON.stringify({...payload, unexpected:true})+'\\n');
        case 'extra': return process.stdout.write(frame + frame);
        case 'oversize': return process.stdout.write('x'.repeat(1024*1024+1)+'\\n');
        case 'utf8': return process.stdout.write(Buffer.from([0xc0, 0xaf, 10]));
        case 'error': return process.stdout.write(JSON.stringify({id, ok:false, error:{code:'unavailable',message:'Unavailable replay'}})+'\\n');
        case 'fragment':
            const bytes=Buffer.from(frame);
            const unicode=bytes.indexOf(Buffer.from(params.echo));
            process.stdout.write(bytes.subarray(0,unicode+1));
            return setTimeout(()=>process.stdout.write(bytes.subarray(unicode+1)),15);
        default: return process.stdout.write(frame);
    }
});
`;

async function expectTerminated(pid) {
    for (let attempt = 0; attempt < 80; attempt++) {
        try {
            process.kill(pid, 0);
        } catch (error) {
            if (error.code === 'ESRCH') return;
            throw error;
        }
        await delay(20);
    }
    assert.fail('Mock RenderDoc adapter PID ' + pid + ' was not terminated.');
}

test('RenderDoc transport enforces frames, request lifecycle and child cleanup', async t => {
    const argument = 'literal path with spaces; $never-expanded &';
    const start = options => {
        const client = new RenderDocClient(process.execPath, ['-e', adapter, argument], options);
        t.after(() => client.dispose());
        return client;
    };

    const active = start();
    const hello = await active.request('open', {mode:'fragment', echo:'画面'});
    assert.equal(hello.echo, '画面');
    assert.equal(hello.argument, argument);
    assert.equal(hello.method, 'open');
    await assert.rejects(active.request('inspect', {echo:'色'.repeat(22_000)}), /64 KiB/);
    await assert.rejects(active.request('actions', {mode:'error'}), error =>
        error instanceof RenderDocRemoteError && error.code === 'unavailable' && error.message === 'Unavailable replay');
    assert.equal((await active.request('close', {})).pid, hello.pid);
    active.dispose();
    await expectTerminated(hello.pid);

    for (const [mode, expected] of [
        ['wrong-id', /Malformed or unexpected/], ['wrong-shape', /Malformed or unexpected/],
        ['foreign-field', /Malformed or unexpected/], ['extra', /Unexpected additional/],
        ['utf8', /Malformed or unexpected/], ['oversize', /1 MiB/], ['exit', /adapter exited/],
    ]) {
        const client = start();
        const {pid} = await client.request('open', {});
        await assert.rejects(client.request('inspect', {mode}), expected, mode);
        await assert.rejects(client.request('inspect', {}), expected, mode);
        await expectTerminated(pid);
    }

    const timed = start({timeoutMs:750});
    const {pid: timedPid} = await timed.request('open', {});
    const waiting = timed.request('inspect', {mode:'wait'});
    await assert.rejects(timed.request('actions', {}), /already pending/);
    await assert.rejects(waiting, /timed out/);
    await expectTerminated(timedPid);

    const canceled = start();
    const {pid: canceledPid} = await canceled.request('open', {});
    const controller = new AbortController();
    const aborted = canceled.request('actions', {mode:'wait'}, controller.signal);
    controller.abort();
    await assert.rejects(aborted, /aborted/);
    await expectTerminated(canceledPid);
});
