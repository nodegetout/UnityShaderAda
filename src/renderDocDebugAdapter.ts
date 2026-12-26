import { randomUUID } from 'node:crypto';
import type * as vscode from 'vscode';
import type { RenderDocDebugTrace, RenderDocDebugVariable } from './renderDocDebug';

export const renderDocDebugType = 'unityShaderAda.renderDocShader';
const tokenKey = '__renderDocTraceToken';
const threadId = 1;
const maxSourceLine = 100_000;
type Fields = Record<string, unknown>;
type Message = { seq: number; type: string } & Fields;
type Source = { name: string; sourceReference: number; origin: string };
type CapturedFile = { source: Source; lines: Map<number, string>; executable: Set<number> };

function fields(value: unknown): Fields {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Fields : {};
}

export class RenderDocTraceSession {
  private readonly trace: RenderDocDebugTrace;
  private readonly files = new Map<string, CapturedFile>();
  private readonly references = new Map<number, CapturedFile>();
  private readonly breakpoints = new Map<number, Set<number>>();
  private readonly variables = new Map<number, Fields[]>();
  private nextVariableRef = 1;
  private currentScopes?: Fields[];
  private sequence = 1;
  private cursor = 0;
  private launched = false;
  private configured = false;
  private stopped = false;
  private ended = false;

  constructor(trace: RenderDocDebugTrace, private readonly send: (message: Message) => void) {
    this.trace = structuredClone(trace);
    for (const step of this.trace.steps) {
      const location = step.source;
      if (!location || location.line < 1 || location.line > maxSourceLine) continue;
      let file = this.files.get(location.file);
      if (!file) {
        const sourceReference = this.files.size + 1;
        const name = location.file.split(/[/\\]/).pop() || 'Captured shader';
        file = { source: { name, sourceReference, origin: 'RenderDoc capture' }, lines: new Map(), executable: new Set() };
        this.files.set(location.file, file);
        this.references.set(sourceReference, file);
      }
      file.executable.add(location.line);
      if (location.text !== undefined) file.lines.set(location.line, location.text);
    }
  }

  handle(message: vscode.DebugProtocolMessage): void {
    const request = message as Message;
    if (request.type !== 'request' || typeof request.command !== 'string') return;
    const args = fields(request.arguments);
    const respond = (body?: Fields) => this.send({ seq: this.sequence++, type: 'response', request_seq: request.seq,
      command: request.command, success: true, ...(body !== undefined ? { body } : {}) });
    const fail = (description: string) => this.send({ seq: this.sequence++, type: 'response', request_seq: request.seq,
      command: request.command, success: false, message: description });

    switch (request.command) {
      case 'initialize':
        if (args.linesStartAt1 === false || args.columnsStartAt1 === false) return fail('The trace requires one-based source locations.');
        respond({ supportsConfigurationDoneRequest: true, supportsTerminateRequest: true, supportsLoadedSourcesRequest: true });
        return;
      case 'launch':
        if (this.launched || this.ended || !this.trace.steps.length) return fail('No RenderDoc trace is available to launch.');
        this.launched = true;
        respond();
        this.event('initialized');
        this.stopAtEntry();
        return;
      case 'configurationDone':
        this.configured = true;
        respond();
        this.stopAtEntry();
        return;
      case 'threads':
        return respond({ threads: this.ended ? [] : [{ id: threadId, name: `RenderDoc ${this.trace.stage} invocation` }] });
      case 'stackTrace': {
        if (!this.stopped || args.threadId !== threadId) return fail('The trace is not stopped on that thread.');
        const frames = this.stack();
        const start = typeof args.startFrame === 'number' && args.startFrame >= 0 ? args.startFrame : 0;
        const levels = typeof args.levels === 'number' && args.levels > 0 ? args.levels : frames.length;
        return respond({ stackFrames: frames.slice(start, start + levels), totalFrames: frames.length });
      }
      case 'scopes': {
        if (!this.stopped || !this.stack().some(frame => frame.id === args.frameId)) return fail('Unknown trace frame.');
        if (args.frameId !== 1) return respond({ scopes: [] });
        if (this.currentScopes) return respond({ scopes: this.currentScopes });
        const step = this.trace.steps[this.cursor];
        const changes = step.changes.flatMap(({ before, after }) => [
          ...(before ? [this.variable(before, `${before.name} (before)`)] : []),
          ...(after ? [this.variable(after, `${after.name} (after)`)] : []),
        ]);
        const inputs = this.trace.inputs.map(value => this.variable(value));
        this.currentScopes = [
          { name: 'Captured inputs', variablesReference: this.store(inputs, true), expensive: false },
          { name: step.changesTruncated ? 'Step changes (partial)' : 'Step changes',
            variablesReference: this.store(changes, true), expensive: false },
        ];
        return respond({ scopes: this.currentScopes });
      }
      case 'variables': {
        const values = typeof args.variablesReference === 'number' ? this.variables.get(args.variablesReference) : undefined;
        if (!this.stopped || !values) return fail('Unknown trace variable scope.');
        return respond({ variables: values });
      }
      case 'loadedSources':
        return respond({ sources: [...this.references.values()].map(file => file.source) });
      case 'source': {
        const reference = args.sourceReference ?? fields(args.source).sourceReference;
        const file = typeof reference === 'number' ? this.references.get(reference) : undefined;
        if (!file) return fail('Unknown captured source reference.');
        const lines = Array<string>(Math.max(0, ...file.executable)).fill('');
        for (const [line, text] of file.lines) lines[line - 1] = text;
        return respond({ content: lines.join('\n'), mimeType: 'text/plain' });
      }
      case 'setBreakpoints':
        return respond({ breakpoints: this.setBreakpoints(args) });
      case 'continue':
      case 'next':
      case 'stepIn':
      case 'stepOut': {
        if (!this.stopped || args.threadId !== threadId) return fail('The trace is not stopped on that thread.');
        const command = request.command;
        if (command === 'stepOut' && !this.trace.steps[this.cursor].callstack.length) {
          return fail('This trace step has no captured call stack.');
        }
        respond(command === 'continue' ? { allThreadsContinued: true } : undefined);
        this.advance(command);
        return;
      }
      case 'terminate':
      case 'disconnect':
        respond();
        this.end();
        return;
      default:
        return fail('This request is unavailable for a recorded RenderDoc trace.');
    }
  }

  private event(event: string, body?: Fields): void {
    this.send({ seq: this.sequence++, type: 'event', event, ...(body ? { body } : {}) });
  }

  private stopAtEntry(): void {
    if (this.launched && this.configured && !this.stopped && !this.ended && this.cursor === 0) {
      this.stop('entry');
    }
  }

  private stop(reason: 'entry' | 'step' | 'breakpoint'): void {
    this.stopped = true;
    this.event('stopped', { reason, threadId, allThreadsStopped: true });
  }

  private end(): void {
    if (this.ended) return;
    this.ended = true;
    this.stopped = false;
    this.variables.clear();
    this.currentScopes = undefined;
    this.event('terminated');
  }

  private stack(): Fields[] {
    const step = this.trace.steps[this.cursor];
    const location = step.source;
    const source = location && location.line <= maxSourceLine ? this.files.get(location.file)?.source : undefined;
    const names = step.callstack.length ? [...step.callstack].reverse() : [`${this.trace.stage} instruction ${step.instruction}`];
    return names.map((name, index) => ({
      id: index + 1, name: name || `${this.trace.stage} instruction ${step.instruction}`,
      ...(index === 0 && location && source
        ? { source, line: location.line, column: location.column || 1 }
        : { line: 0, column: 0 }),
    }));
  }

  private store(variables: Fields[], allowEmpty = false): number {
    if (!variables.length && !allowEmpty) return 0;
    const ref = this.nextVariableRef++;
    this.variables.set(ref, variables);
    return ref;
  }

  private variable(variable: RenderDocDebugVariable, name = variable.name): Fields {
    const values = variable.values ?? [];
    return {
      name, type: variable.type,
      value: values.length === 1 ? String(values[0]) : values.length ? `[${values.join(', ')}]`
        : variable.members?.length ? variable.type : 'unavailable',
      variablesReference: this.store((variable.members ?? []).map(member => this.variable(member))),
    };
  }

  private setBreakpoints(args: Fields): Fields[] {
    const reference = fields(args.source).sourceReference;
    const file = typeof reference === 'number' ? this.references.get(reference) : undefined;
    const lines = new Set<number>();
    const requested: unknown[] = Array.isArray(args.breakpoints) ? args.breakpoints
      : Array.isArray(args.lines) ? args.lines.map(line => ({ line })) : [];
    const result = requested.map(value => {
      const point = fields(value);
      const line = typeof point.line === 'number' ? point.line : 0;
      if (!file || !file.executable.has(line) || point.condition || point.hitCondition || point.logMessage) {
        return { verified: false, ...(line > 0 ? { line } : {}), message: 'Only recorded source line breakpoints are available.' };
      }
      lines.add(line);
      return { verified: true, line, source: file.source };
    });
    if (file) this.breakpoints.set(file.source.sourceReference, lines);
    return result;
  }

  private advance(command: 'continue' | 'next' | 'stepIn' | 'stepOut'): void {
    this.stopped = false;
    this.variables.clear();
    this.currentScopes = undefined;
    this.event('continued', { threadId, allThreadsContinued: true });
    const current = this.trace.steps[this.cursor];
    const depth = current.callstack.length;
    let previous = current.source;
    for (let index = this.cursor + 1; index < this.trace.steps.length; index++) {
      const step = this.trace.steps[index];
      const location = step.source;
      const source = location && this.files.get(location.file)?.source;
      const arrivedAtLine = location && (!previous || location.file !== previous.file || location.line !== previous.line);
      previous = location ?? previous;
      const hit = source && location && arrivedAtLine && this.breakpoints.get(source.sourceReference)?.has(location.line);
      const stepDepth = step.callstack.length;
      const stepping = command === 'stepIn' ||
        (command === 'next' && (!depth || !stepDepth || stepDepth <= depth)) ||
        (command === 'stepOut' && stepDepth > 0 && stepDepth < depth);
      if (hit || stepping) {
        this.cursor = index;
        this.stop(hit ? 'breakpoint' : 'step');
        return;
      }
    }
    this.event('output', { category: 'console', output: this.trace.truncated
      ? 'Reached the end of the available RenderDoc trace (truncated).\n'
      : 'Reached the end of the RenderDoc trace.\n' });
    this.end();
  }
}

export function setupRenderDocDebug(context: vscode.ExtensionContext): { start(trace: RenderDocDebugTrace): Promise<boolean> } {
  const api = require('vscode') as typeof vscode;
  const pending = new Map<string, RenderDocDebugTrace>();
  const factory = api.debug.registerDebugAdapterDescriptorFactory(renderDocDebugType, {
    createDebugAdapterDescriptor(session) {
      const token: unknown = session.configuration[tokenKey];
      const trace = typeof token === 'string' ? pending.get(token) : undefined;
      if (!trace || typeof token !== 'string') throw new Error('Start a RenderDoc shader trace from a captured frame.');
      pending.delete(token);
      const emitter = new api.EventEmitter<vscode.DebugProtocolMessage>();
      const adapter = new RenderDocTraceSession(trace, message => emitter.fire(message));
      return new api.DebugAdapterInlineImplementation({
        onDidSendMessage: emitter.event,
        handleMessage: message => adapter.handle(message),
        dispose: () => emitter.dispose(),
      });
    },
  });
  context.subscriptions.push(factory, { dispose: () => pending.clear() });
  return {
    async start(trace) {
      if (!trace.steps.length) return false;
      const token = randomUUID();
      pending.set(token, structuredClone(trace));
      try {
        return await api.debug.startDebugging(undefined, {
          type: renderDocDebugType, request: 'launch', name: `RenderDoc ${trace.stage} shader`, [tokenKey]: token,
        });
      } finally {
        pending.delete(token);
      }
    },
  };
}
