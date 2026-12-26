import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { TextDecoder } from 'node:util';

export type RenderDocMethod = 'open' | 'actions' | 'indexActionShaders' | 'filterActions' | 'inspect' | 'texture' | 'pixel' | 'vertices' | 'debug' | 'close' | 'shutdown';
export interface RenderDocClientOptions {
    timeoutMs?: number;
    cwd?: string;
}

type ObjectRecord = Record<string, unknown>;

const methods = new Set<RenderDocMethod>(['open', 'actions', 'indexActionShaders', 'filterActions', 'inspect', 'texture', 'pixel', 'vertices', 'debug', 'close', 'shutdown']);
const maxInputBytes = 64 * 1024;
const maxOutputFrame = 1024 * 1024;
const utf8 = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});

function isRecord(value: unknown): value is ObjectRecord {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
        && Object.getPrototypeOf(value) === Object.prototype;
}

function hasShape(record: ObjectRecord, keys: readonly string[]): boolean {
    return Object.keys(record).length === keys.length && keys.every(key => Object.hasOwn(record, key));
}

interface Pending {
    id: string;
    resolve: (value: ObjectRecord) => void;
    reject: (error: Error) => void;
    cleanup: () => void;
}

export class RenderDocRemoteError extends Error {
    constructor(readonly code: string, message: string) {
        super(message);
        this.name = 'RenderDocRemoteError';
    }
}

/** A single in-flight request over a private adapter process. */
export class RenderDocClient {
    private readonly child: ChildProcessWithoutNullStreams;
    private readonly timeoutMs: number;
    private pending?: Pending;
    private failure?: Error;
    private readonly chunks: Buffer[] = [];
    private bytes = 0;
    private nextId = 0;

    constructor(executable: string, args: readonly string[], options: RenderDocClientOptions = {}) {
        this.timeoutMs = options.timeoutMs ?? 15_000;
        if (!Number.isSafeInteger(this.timeoutMs) || this.timeoutMs < 1 || this.timeoutMs > 2_147_483_647)
            throw new RangeError('Invalid RenderDoc adapter timeout.');

        // The caller resolves and validates the executable and adapter paths.
        this.child = spawn(executable, [...args], {cwd: options.cwd, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']});
        this.child.stdout.on('data', (chunk: Buffer) => this.receive(chunk));
        this.child.stdout.on('error', error => this.fail(error));
        this.child.stdin.on('error', error => this.fail(error));
        this.child.stderr.on('error', error => this.fail(error));
        this.child.stderr.resume();
        this.child.on('error', error => this.fail(error));
        // 'close' follows the last stdout data, including a response sent immediately before exit.
        this.child.on('close', (code, signal) =>
            this.fail(new Error('The RenderDoc adapter exited (' + (signal ?? code ?? 'unknown') + ').')));
    }

    request(method: RenderDocMethod, params: ObjectRecord, signal?: AbortSignal): Promise<ObjectRecord> {
        if (this.failure) return Promise.reject(this.failure);
        if (this.pending) return Promise.reject(new Error('A RenderDoc request is already pending.'));
        if (signal?.aborted) {
            const aborted = new Error('The RenderDoc request was aborted.');
            this.fail(aborted);
            return Promise.reject(aborted);
        }
        if (!methods.has(method) || !isRecord(params))
            return Promise.reject(new TypeError('Invalid RenderDoc request.'));

        const id = String(++this.nextId);
        if (!/^[1-9]\d{0,15}$/.test(id)) return Promise.reject(new Error('RenderDoc request IDs exhausted.'));

        let frame: Buffer;
        try {
            frame = Buffer.from(JSON.stringify({id, method, params}) + '\n', 'utf8');
            if (frame.length > maxInputBytes)
                throw new RangeError('The RenderDoc request exceeds 64 KiB.');
        } catch (error) {
            return Promise.reject(error);
        }

        return new Promise((resolve, reject) => {
            const onAbort = () => this.fail(new Error('The RenderDoc request was aborted.'));
            const timer = setTimeout(() => this.fail(new Error('The RenderDoc request timed out.')), this.timeoutMs);
            this.pending = {
                id, resolve, reject,
                cleanup: () => {
                    clearTimeout(timer);
                    signal?.removeEventListener('abort', onAbort);
                },
            };
            signal?.addEventListener('abort', onAbort, {once: true});
            if (signal?.aborted) {
                onAbort();
                return;
            }
            this.child.stdin.write(frame, error => {
                if (error) this.fail(error);
            });
        });
    }

    dispose(): void {
        this.fail(new Error('The RenderDoc adapter was disposed.'));
    }

    private fail(error: Error): void {
        if (this.failure) return;
        this.failure = error;
        const pending = this.takePending();
        pending?.reject(error);
        this.chunks.length = 0;
        this.bytes = 0;
        this.child.stdin.destroy();
        this.child.stdout.destroy();
        this.child.stderr.destroy();
        if (this.child.exitCode === null && this.child.signalCode === null) {
            // There is no shell or process tree. Node maps SIGKILL to immediate
            // termination on Windows as well as POSIX.
            this.child.kill('SIGKILL');
        }
    }

    private takePending(): Pending | undefined {
        const pending = this.pending;
        this.pending = undefined;
        pending?.cleanup();
        return pending;
    }

    private receive(chunk: Buffer): void {
        if (this.failure || chunk.length === 0) return;
        const pending = this.pending;
        if (!pending) {
            this.fail(new Error('Unexpected RenderDoc response.'));
            return;
        }
        const newline = chunk.indexOf(0x0a);
        const length = newline < 0 ? chunk.length : newline;
        if (this.bytes + length > maxOutputFrame) {
            this.fail(new Error('The RenderDoc response exceeds 1 MiB.'));
            return;
        }
        if (newline >= 0 && newline !== chunk.length - 1) {
            this.fail(new Error('Unexpected additional RenderDoc output.'));
            return;
        }

        this.chunks.push(chunk.subarray(0, length));
        this.bytes += length;
        if (newline < 0) return;

        try {
            const frame = Buffer.concat(this.chunks, this.bytes);
            this.chunks.length = 0;
            this.bytes = 0;
            const reply: unknown = JSON.parse(utf8.decode(frame));
            if (!isRecord(reply) || reply.id !== pending.id)
                throw new Error('Invalid or unexpected RenderDoc response ID.');
            if (reply.ok === true && isRecord(reply.result) && hasShape(reply, ['id', 'ok', 'result'])) {
                this.takePending()?.resolve(reply.result);
                return;
            }
            const error = reply.error;
            if (reply.ok === false && hasShape(reply, ['id', 'ok', 'error']) && isRecord(error) &&
                hasShape(error, ['code', 'message']) && typeof error.code === 'string' && /^[A-Za-z0-9_-]+$/.test(error.code) &&
                typeof error.message === 'string' && error.message.trim().length > 0) {
                this.takePending()?.reject(new RenderDocRemoteError(error.code, error.message));
                return;
            }
            throw new Error('Invalid RenderDoc response format.');
        } catch (error) {
            this.fail(new Error('Malformed or unexpected RenderDoc response.', {cause: error}));
        }
    }
}
