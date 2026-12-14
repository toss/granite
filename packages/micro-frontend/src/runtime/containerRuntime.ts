import type { MicroFrontendSessionState } from '../types';
import { getCopy, releaseSessionCopies, type AppCopy } from './appInstances';
import type { AppDisposeCallback } from './registry';
import { sessionLifetime } from './sessionStore';

/** Runtime for one remote container, available as `__GRANITE_MICRO_FRONTEND__` inside its bundle. */
export interface MicroFrontendContainerRuntime {
  /** True once the owning session has closed, including during React teardown. */
  readonly closing: boolean;
  /** Register cleanup, or run it immediately if already closed. The return value cancels a pending registration. */
  dispose(callback: AppDisposeCallback): () => void;
}

type Callbacks = Set<AppDisposeCallback>;
const callbacks = new WeakMap<AppCopy, Callbacks>();

interface SessionDisposal {
  readonly readers: Set<object>;
  readonly groups: Callbacks[];
  closed: boolean;
}

const disposals = new WeakMap<MicroFrontendSessionState, SessionDisposal>();

function getOrCreateDisposal(session: MicroFrontendSessionState): SessionDisposal {
  const lifetime = sessionLifetime(session);
  let pending = disposals.get(lifetime);
  if (pending == null) {
    pending = { readers: new Set(), groups: [], closed: false };
    disposals.set(lifetime, pending);
  }
  return pending;
}

export function markSessionMounted(session: MicroFrontendSessionState, reader: object): void {
  getOrCreateDisposal(session).readers.add(reader);
}

/** Only the last reader to remove a closed tree owns its cleanup and native notification. */
export function removeSessionReader(session: MicroFrontendSessionState, reader: object): boolean {
  const pending = disposals.get(sessionLifetime(session));
  return pending != null && pending.readers.delete(reader) && pending.readers.size === 0 && pending.closed;
}

/** Capture the instance ID at evaluation time, even if a preload has no session yet. */
export function createContainerRuntime(instanceId: string): MicroFrontendContainerRuntime {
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

/** Release the module graph now. Return true when there is no React tree to wait for. */
export function releaseSession(session: MicroFrontendSessionState): boolean {
  const pending = getOrCreateDisposal(session);
  pending.closed = true;
  releaseSessionCopies(session.sessionId, (copy) => {
    const registered = callbacks.get(copy);
    callbacks.delete(copy);
    if (registered != null && registered.size !== 0) {
      pending.groups.push(registered);
    }
  });
  return pending.readers.size === 0;
}

export function disposeSessionContainers(session: MicroFrontendSessionState): Promise<void> | undefined {
  const lifetime = sessionLifetime(session);
  const pending = disposals.get(lifetime);
  disposals.delete(lifetime);
  return pending != null && pending.groups.length > 0 ? runCallbacks(pending.groups) : undefined;
}

async function runCallbacks(groups: Callbacks[]): Promise<void> {
  for (const group of groups.reverse()) {
    const pending = Array.from(group).reverse();
    for (const callback of pending) {
      // An earlier async callback may unregister a callback that has not started yet.
      if (!group.delete(callback)) {
        continue;
      }
      try {
        await callback();
      } catch (error) {
        console.error('Failed to dispose a micro-frontend container resource', error);
      }
    }
  }
}
