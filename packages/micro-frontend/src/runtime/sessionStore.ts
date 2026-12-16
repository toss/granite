import type { MicroFrontendSessionEvent, MicroFrontendSessionState } from '../types';

// Visibility changes replace snapshots, but only openApp starts a new lifetime.
// Keep identity internal so the public session shape and native payload stay unchanged.
const firstSnapshot = new WeakMap<MicroFrontendSessionState, MicroFrontendSessionState>();

export function sessionLifetime(session: MicroFrontendSessionState): MicroFrontendSessionState {
  return firstSnapshot.get(session) ?? session;
}

export function createSessionStore() {
  let sessions: readonly MicroFrontendSessionState[] = Object.freeze([]);

  return {
    getSessions: () => sessions,
    getLifetime(sessionId: string) {
      const session = sessions.find((current) => current.sessionId === sessionId);
      return session == null ? undefined : sessionLifetime(session);
    },
    applyEvent(event: MicroFrontendSessionEvent): boolean {
      const nextSessions = reduceSessions(sessions, event);
      if (nextSessions === sessions) {
        return false;
      }
      sessions = Object.freeze(nextSessions);
      return true;
    },
  };
}

function reduceSessions(
  sessions: readonly MicroFrontendSessionState[],
  event: MicroFrontendSessionEvent
): readonly MicroFrontendSessionState[] {
  const session = sessions.find(({ sessionId }) => sessionId === event.params.sessionId);
  switch (event.name) {
    case 'openApp':
      return session == null
        ? [...sessions, Object.freeze({ ...event.params, isVisible: event.params.isVisible ?? false })]
        : sessions;
    case 'closeApp':
      return session == null ? sessions : sessions.filter(({ sessionId }) => sessionId !== event.params.sessionId);
    case 'sessionVisibilityChanged': {
      if (session == null || session.isVisible === event.params.isVisible) {
        return sessions;
      }
      const updated = Object.freeze({ ...session, isVisible: event.params.isVisible });
      firstSnapshot.set(updated, sessionLifetime(session));
      return sessions.map((current) => (current === session ? updated : current));
    }
    default: {
      const exhaustiveEvent: never = event;
      return exhaustiveEvent;
    }
  }
}
