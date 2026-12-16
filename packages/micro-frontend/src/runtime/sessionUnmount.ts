import type { MicroFrontendSessionState } from '../types';
import { sessionLifetime } from './sessionStore';

interface PendingUnmount {
  readonly lifetime: MicroFrontendSessionState;
  ready: boolean;
}

interface UnmountHandler {
  readonly report: (sessionId: string) => void;
  readonly queues: Map<string, PendingUnmount[]>;
}

const handlers = new WeakMap<object, UnmountHandler>();

export function setSessionUnmountHandler(runtime: object, report: (sessionId: string) => void): void {
  handlers.set(runtime, { report, queues: new Map() });
}

// Native accepts only a session ID and releases the oldest closed registration first.
// A new registration may reuse that ID while the previous React tree is still disposing.
export function enqueueSessionUnmount(runtime: object, session: MicroFrontendSessionState): void {
  const handler = handlers.get(runtime);
  if (handler == null) {
    return;
  }
  const queue = handler.queues.get(session.sessionId) ?? [];
  queue.push({ lifetime: sessionLifetime(session), ready: false });
  handler.queues.set(session.sessionId, queue);
}

export function notifySessionUnmounted(runtime: object, session: MicroFrontendSessionState): void {
  const { sessionId } = session;
  const handler = handlers.get(runtime);
  const queue = handler?.queues.get(sessionId);
  if (handler == null || queue == null) {
    return;
  }
  const lifetime = sessionLifetime(session);
  const entry = queue.find((item) => item.lifetime === lifetime);
  if (entry == null) {
    return;
  }
  entry.ready = true;
  while (queue[0]?.ready) {
    queue.shift();
    try {
      handler.report(sessionId);
    } catch (error) {
      console.error(`Failed to report the unmount of micro-frontend session '${sessionId}'`, error);
    }
  }
  if (queue.length === 0 && handler.queues.get(sessionId) === queue) {
    handler.queues.delete(sessionId);
  }
}
