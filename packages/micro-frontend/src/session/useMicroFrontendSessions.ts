import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { disposeSessionContainers, markSessionMounted, observeContainerDisposals } from '../runtime/containerDisposal';
import { emitMicroFrontendLifecycleEvent } from '../runtime/lifecycle';
import { disposeAppResources } from '../runtime/registry';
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
  const previousSessionsRef = useRef(INITIAL_SESSIONS);

  useEffect(() => observeContainerDisposals(runtime), [runtime]);

  useEffect(() => {
    const previousSessions = previousSessionsRef.current;
    previousSessionsRef.current = sessions;
    const activeSessionIds = new Set(sessions.map(({ sessionId }) => sessionId));
    const activeAppNames = new Set(sessions.map(({ appName }) => appName));
    const mountedSessions = sessions.filter(
      ({ sessionId }) => !previousSessions.some((previousSession) => previousSession.sessionId === sessionId)
    );
    const inactiveSessions = previousSessions.filter(({ sessionId }) => !activeSessionIds.has(sessionId));
    const inactiveAppNames = new Set(
      inactiveSessions.map(({ appName }) => appName).filter((appName) => !activeAppNames.has(appName))
    );

    sessions.forEach(({ sessionId }) => markSessionMounted(runtime, sessionId));
    mountedSessions.forEach((session) => {
      emitMicroFrontendLifecycleEvent(runtime, createLifecycleEvent('mounted', session, sessions));
    });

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

    // This effect runs after every cleanup of the subtrees this commit removed, so the closed sessions' teardown
    // is done. When the last session of an app closes, the app's dispose callbacks are part of that teardown, so
    // the session is reported after they settle. Native may then release what the session owned.
    inactiveSessions.forEach((session) => {
      const appDisposal = appDisposals.get(session.appName);
      const containerDisposal = disposeSessionContainers(runtime, session.sessionId);
      const disposal = containerDisposal == null ? appDisposal : Promise.all([containerDisposal, appDisposal]);
      if (disposal == null) {
        notifySessionUnmounted(runtime, session.sessionId);
        emitMicroFrontendLifecycleEvent(runtime, createLifecycleEvent('unmounted', session, sessions));
        return;
      }

      void disposal.then(() => {
        notifySessionUnmounted(runtime, session.sessionId);
        emitMicroFrontendLifecycleEvent(
          runtime,
          createLifecycleEvent('unmounted', session, previousSessionsRef.current)
        );
      });
    });
  }, [runtime, sessions]);

  return sessions;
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
