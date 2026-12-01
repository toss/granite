import { afterEach, describe, expect, it } from 'vitest';
import {
  bindSession,
  attachContainer,
  findSessionCopy,
  findUnusedCopy,
  sessionIdOf,
  recordCopy,
  resetAppCopies,
  withPendingSessionSync,
} from './appInstances';
import type { AppContainer } from './registry';

const container = (name: string) => ({ name }) as unknown as AppContainer;

function ready(instanceId: string, sourceUrl: string) {
  recordCopy(instanceId, 'example', sourceUrl);
  attachContainer(instanceId, container(instanceId));
}

afterEach(() => {
  resetAppCopies();
});

describe('app instances', () => {
  it('gives an instance to the session that waited for it from its first module on', () => {
    withPendingSessionSync('example', 's1', () => recordCopy('example@1', 'example', 'v1'));
    recordCopy('example@2', 'example', 'v1');

    expect(sessionIdOf('example@1')).toBe('s1');
    expect(sessionIdOf('example@2')).toBeUndefined();
  });

  it('offers only unused instances of the newest bundle source, oldest first', () => {
    ready('example@1', 'v1');
    ready('example@2', 'v2');
    ready('example@3', 'v2');
    expect(findUnusedCopy('example')?.instanceId).toBe('example@2');

    bindSession(findUnusedCopy('example')!, 's1');
    expect(findUnusedCopy('example')?.instanceId).toBe('example@3');
    expect(findSessionCopy('example', 's1')?.instanceId).toBe('example@2');
  });

  it('never hands an instance to another session, also after its session closed', () => {
    ready('example@1', 'v1');
    const copy = findUnusedCopy('example')!;
    bindSession(copy, 's1');

    expect(() => bindSession(copy, 's2')).toThrow('already belongs to session s1');
    expect(findUnusedCopy('example')).toBeUndefined();
  });

  it('does not offer an instance whose modules never registered their container', () => {
    recordCopy('example@1', 'example', 'v1');
    expect(findUnusedCopy('example')).toBeUndefined();
  });
});
