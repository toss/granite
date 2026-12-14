import { afterEach, describe, expect, it } from 'vitest';
import {
  bindSession,
  attachContainer,
  findSessionCopy,
  findUnusedCopy,
  getCopy,
  hasCopies,
  sessionIdOf,
  releaseSessionCopies,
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

  it('releases all copies of a session without losing their owner or touching siblings and preloads', () => {
    ready('example@1', 'v1');
    ready('example@2', 'v1');
    ready('example@3', 'v1');
    const first = findUnusedCopy('example')!;
    bindSession(first, 's1');
    bindSession(findUnusedCopy('example')!, 's2');
    withPendingSessionSync('other', 's1', () => recordCopy('other@1', 'other', 'v1'));

    releaseSessionCopies('s1');
    releaseSessionCopies('s1');

    expect(getCopy('example@1')).toBeUndefined();
    expect(getCopy('other@1')).toBeUndefined();
    expect(hasCopies('other')).toBe(false);
    expect(hasCopies('example')).toBe(true);
    expect(first.container).toBeUndefined();
    expect(first.sessionId).toBe('s1');
    expect(findSessionCopy('example', 's2')?.instanceId).toBe('example@2');
    expect(findUnusedCopy('example')?.instanceId).toBe('example@3');
  });

  it('does not fall back to an older preload when the newest instance is released', () => {
    ready('example@1', 'v1');
    ready('example@2', 'v2');
    bindSession(findUnusedCopy('example')!, 's1');
    releaseSessionCopies('s1');
    expect(findUnusedCopy('example')).toBeUndefined();
  });

  it('keeps a ready preload available while a newer bundle has not registered its container', () => {
    ready('example@1', 'v1');
    recordCopy('example@2', 'example', 'v2');
    expect(findUnusedCopy('example')?.instanceId).toBe('example@1');
  });

  it('uses creation order when two sources register their containers out of order', () => {
    recordCopy('example@1', 'example', 'v1');
    ready('example@2', 'v2');
    attachContainer('example@1', container('example@1'));
    expect(findUnusedCopy('example')?.instanceId).toBe('example@2');
  });

  it('does not offer an instance whose modules never registered their container', () => {
    recordCopy('example@1', 'example', 'v1');
    expect(findUnusedCopy('example')).toBeUndefined();
  });
});
