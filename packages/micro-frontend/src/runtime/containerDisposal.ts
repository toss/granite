import { getCopy, releaseSessionCopies, type AppCopy } from './appInstances';
import type { AppDisposeCallback } from './registry';

/** Lifecycle of one remote container, available as `__GRANITE_MICRO_FRONTEND__` inside its bundle. */
export interface MicroFrontendContainerLifecycle {
  /** True once the owning session has closed, including during React teardown. */
  readonly closing: boolean;
  /** Register cleanup, or run it immediately if already closed. The return value cancels a pending registration. */
  dispose(callback: AppDisposeCallback): () => void;
}

type Callbacks = Set<AppDisposeCallback>;
const callbacks = new WeakMap<AppCopy, Callbacks>();

interface SessionDisposal {
  groups: Callbacks[];
  running?: Promise<void>;
}

// Multiple session readers share one cleanup queue per runtime.
const hosts = new WeakMap<object, { readers: number; sessions: Map<string, SessionDisposal> }>();

export function observeContainerDisposals(runtime: object) {
  const host = hosts.get(runtime) ?? { readers: 0, sessions: new Map<string, SessionDisposal>() };
  hosts.set(runtime, host);
  host.readers++;
  return () => {
    host.readers--;
    if (host.readers === 0) {
      // No React reader remains to flush callbacks for sessions that already closed.
      for (const id of host.sessions.keys()) {
        void disposeSessionContainers(runtime, id);
      }
      hosts.delete(runtime);
    }
  };
}

export function markSessionMounted(runtime: object, sessionId: string): void {
  const sessions = hosts.get(runtime)?.sessions;
  if (sessions != null && !sessions.has(sessionId)) {
    sessions.set(sessionId, { groups: [] });
  }
}

/** Capture the instance ID at evaluation time, even if a preload has no session yet. */
export function containerLifecycle(instanceId: string): MicroFrontendContainerLifecycle {
  return Object.freeze({
    get closing() {
      return getCopy(instanceId) == null;
    },
    dispose(callback: AppDisposeCallback) {
      if (typeof callback !== 'function') {
        throw new TypeError('Expected a container dispose callback');
      }
      const copy = getCopy(instanceId);
      if (copy == null) {
        void runCallbacks([new Set([callback])]);
        return () => {};
      }
      const registered = callbacks.get(copy) ?? new Set<AppDisposeCallback>();
      registered.add(callback);
      callbacks.set(copy, registered);
      return () => {
        registered.delete(callback);
      };
    },
  });
}

/** Release module references now and defer mounted sessions' cleanup until React has removed their trees. */
export function releaseSession(runtime: object, sessionId: string): void {
  const pending = hosts.get(runtime)?.sessions.get(sessionId);
  releaseSessionCopies(sessionId, (copy) => {
    const registered = callbacks.get(copy);
    callbacks.delete(copy);
    if (registered == null || registered.size === 0) {
      return;
    }
    if (pending != null && pending.running == null) {
      pending.groups.push(registered);
    } else {
      void runCallbacks([registered]);
    }
  });
}

export function disposeSessionContainers(runtime: object, sessionId: string): Promise<void> | undefined {
  const sessions = hosts.get(runtime)?.sessions;
  const pending = sessions?.get(sessionId);
  if (pending == null || pending.groups.length === 0) {
    sessions?.delete(sessionId);
    return undefined;
  }
  // Every reader must await the same work before reporting unmount to native.
  pending.running ??= runCallbacks(pending.groups).finally(() => sessions?.delete(sessionId));
  return pending.running;
}

async function runCallbacks(groups: Callbacks[]): Promise<void> {
  for (const group of groups.reverse()) {
    const pending = Array.from(group).reverse();
    group.clear();
    for (const callback of pending) {
      try {
        await callback();
      } catch (error) {
        console.error('Failed to dispose a micro-frontend container resource', error);
      }
    }
  }
}
