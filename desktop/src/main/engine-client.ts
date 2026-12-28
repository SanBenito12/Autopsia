import { utilityProcess, UtilityProcess } from 'electron';
import * as path from 'path';
import type { EngineEvent, EngineResult } from '../shared/types';
import type { EngineOperations } from './engine';

type Operation = keyof EngineOperations;
type Outcome<Op extends Operation> = Awaited<ReturnType<EngineOperations[Op]>>;
type Reply = ({ id: number } & EngineResult<unknown>) | { event: EngineEvent };

/** Cliente del proceso utilitario engine.js; lo relanza si se cae. */
export class EngineClient {
  private child: UtilityProcess | null = null;
  private readonly pending = new Map<number, (result: EngineResult<unknown>) => void>();
  private nextId = 1;

  constructor(private readonly onEvent: (event: EngineEvent) => void) {}

  /** Pide una operación del motor; un fallo llega como `ok: false`, nunca como excepción. */
  call<Op extends Operation>(op: Op, ...args: Parameters<EngineOperations[Op]>): Promise<EngineResult<Outcome<Op>>> {
    const id = this.nextId++;
    return new Promise((resolve) => {
      // El motor responde a cada id con el valor de la operación pedida.
      this.pending.set(id, (result) => resolve(result as EngineResult<Outcome<Op>>));
      this.running().postMessage({ id, op, args });
    });
  }

  clearSession(): void {
    if (this.child) void this.call('clearSession');
  }

  cancelReady(): void {
    if (this.child) void this.call('cancelReady');
  }

  dispose(): void {
    this.child?.kill();
  }

  private running(): UtilityProcess {
    this.child ??= this.start();
    return this.child;
  }

  private start(): UtilityProcess {
    const child = utilityProcess.fork(path.join(__dirname, 'engine.js'), [], { serviceName: 'Autopsia Engine' });
    child.on('message', (reply: Reply) => {
      if ('event' in reply) {
        this.onEvent(reply.event);
        return;
      }
      const { id, ...result } = reply;
      this.settle(id, result);
    });
    child.on('exit', (code) => {
      this.child = null;
      for (const id of [...this.pending.keys()]) this.settle(id, { ok: false, message: `Engine stopped (code ${code})` });
    });
    return child;
  }

  private settle(id: number, result: EngineResult<unknown>): void {
    const resolve = this.pending.get(id);
    this.pending.delete(id);
    resolve?.(result);
  }
}
