import { useCallback, useEffect, useInsertionEffect, useMemo, useSyncExternalStore } from 'react';
import { disposeSessionContainers, markSessionMounted, removeSessionReader } from '../runtime/containerRuntime';
import { emitMicroFrontendLifecycleEvent } from '../runtime/lifecycle';
import { disposeAppResources } from '../runtime/registry';
import { sessionLifetime } from '../runtime/sessionStore';
import { notifySessionUnmounted } from '../runtime/sessionUnmount';
import type {
  MicroFrontendLifecycleEvent,
  MicroFrontendLifecycleSession,
  MicroFrontendRuntimeApi,
  MicroFrontendSessionState,
} from '../types';

export type { MicroFrontendSessionState } from '../types';

const INITIAL_SESSIONS: readonly MicroFrontendSessionState[] = [];

export function useMicroFrontendSessions(
  runtime: Pick<MicroFrontendRuntimeApi, 'onEvent' | 'getSessions' | 'onSessionsChanged'>
): readonly MicroFrontendSessionState[] {
  const subscribe = useCallback((listener: () => void) => runtime.onSessionsChanged(listener).remove, [runtime]);
  const sessions = useSyncExternalStore(subscribe, runtime.getSessions);
  const reader = useMemo(() => ({ runtime, sessions: INITIAL_SESSIONS, detached: false }), [runtime]);

  // Register only committed trees, before a child layout or passive effect can close its own session.
  useInsertionEffect(() => {
    sessions.forEach((session) => markSessionMounted(session, reader));
  }, [reader, sessions]);

  // Strict Mode can replay passive effects without actually removing the host.
  useInsertionEffect(
    () => () => {
      reader.detached = true;
    },
    [reader]
  );

  useEffect(
    () => () => {
      if (!reader.detached) {
        return;
      }
      const removed = reader.sessions.filter((session) => removeSessionReader(session, reader));
      reader.sessions = INITIAL_SESSIONS;
      if (removed.length > 0) {
        // The parent's passive cleanup runs before its children's. Let this flush finish first.
        void Promise.resolve().then(() => finishUnmounts(reader.runtime, removed));
      }
    },
    [reader]
  );

  useEffect(() => {
    const previousSessions = reader.sessions;
    reader.sessions = sessions;
    const active = new Set(sessions.map(sessionLifetime));
    const previous = new Set(previousSessions.map(sessionLifetime));
    const inactiveSessions = previousSessions.filter(
      (session) => !active.has(sessionLifetime(session)) && removeSessionReader(session, reader)
    );
    sessions.forEach((session) => {
      if (!previous.has(sessionLifetime(session))) {
        emitMicroFrontendLifecycleEvent(runtime, createLifecycleEvent('mounted', session, sessions));
      }
    });
    finishUnmounts(runtime, inactiveSessions);
  }, [reader, runtime, sessions]);

  return sessions;
}

function finishUnmounts(
  runtime: Pick<MicroFrontendRuntimeApi, 'getSessions'>,
  inactiveSessions: readonly MicroFrontendSessionState[]
) {
  if (inactiveSessions.length === 0) {
    return;
  }
  const activeAppNames = new Set(runtime.getSessions().map(({ appName }) => appName));
  const inactiveAppNames = new Set(
    inactiveSessions.map(({ appName }) => appName).filter((name) => !activeAppNames.has(name))
  );
  const appDisposals = new Map<string, Promise<void>>(
    Array.from(
      inactiveAppNames,
      (appName) =>
        [
          appName,
          disposeAppResources(appName).catch((error) => {
            console.error(`Failed to dispose micro-frontend app resources for '${appName}'`, error);
          }),
        ] as const
    )
  );

  inactiveSessions.forEach((session) => {
    const appDisposal = appDisposals.get(session.appName);
    const containerDisposal = disposeSessionContainers(session);
    const disposal = containerDisposal == null ? appDisposal : Promise.all([containerDisposal, appDisposal]);
    const report = () => {
      notifySessionUnmounted(runtime, session);
      emitMicroFrontendLifecycleEvent(runtime, createLifecycleEvent('unmounted', session, runtime.getSessions()));
    };
    if (disposal == null) {
      report();
    } else {
      void disposal.then(report);
    }
  });
}

function createLifecycleEvent(
  phase: MicroFrontendLifecycleEvent['phase'],
  session: MicroFrontendSessionState,
  activeSessions: readonly MicroFrontendSessionState[]
): MicroFrontendLifecycleEvent {
  return {
    phase,
    session: toLifecycleSession(session),
    activeSessions: activeSessions.map(toLifecycleSession),
  };
}

function toLifecycleSession(session: MicroFrontendSessionState): MicroFrontendLifecycleSession {
  return {
    appName: session.appName,
    id: session.sessionId,
  };
}
