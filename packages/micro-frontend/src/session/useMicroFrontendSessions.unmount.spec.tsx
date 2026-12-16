import { useEffect, useLayoutEffect } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useMicroFrontendSessions } from './useMicroFrontendSessions';
import { resetPendingHostComponentStoreForTest } from '../host/pendingHostComponentStore';
import { bindSession, getCopy, resetAppCopies } from '../runtime/appInstances';
import { initContainer } from '../runtime/containerInit';
import { createContainerRuntime } from '../runtime/containerRuntime';
import {
  createMicroFrontendRuntimeWithDependencies,
  type NativeMicroFrontendRuntime,
  type NativeMicroFrontendRuntimeEvent,
} from '../runtime/createMicroFrontendRuntime';
import { resetInstanceIds } from '../runtime/instanceIds';
import { parseNativeRuntimeEvent } from '../runtime/parseNativeRuntimeEvent';
import { getMicroFrontendRuntimeContext, microFrontendModuleRegistry } from '../runtime/registry';
import type { MicroFrontendRuntimeApi } from '../types';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

function createFixture(order: string[], options: { readonly withSessionDidUnmount?: boolean } = {}) {
  const listeners = new Set<(event: NativeMicroFrontendRuntimeEvent) => void>();
  const sessionDidUnmount = vi.fn((sessionId: string) => {
    order.push(`native:${sessionId}`);
  });
  const nativeRuntime: NativeMicroFrontendRuntime = {
    evaluateScript: vi.fn(async () => undefined),
    startEventDelivery: vi.fn(),
    ...(options.withSessionDidUnmount === false ? {} : { sessionDidUnmount }),
    onEvent(listener) {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
  };
  const runtime = createMicroFrontendRuntimeWithDependencies({
    adapter: { loadBundle: vi.fn(async ({ appName }) => ({ filePath: `/bundles/${appName}.hbc` })) },
    nativeRuntime,
    onPreloadError: vi.fn(),
    registry: microFrontendModuleRegistry,
    removePendingHostComponentRoutes: vi.fn(),
    parseEvent: parseNativeRuntimeEvent,
  });
  return {
    runtime,
    sessionDidUnmount,
    emit(event: NativeMicroFrontendRuntimeEvent) {
      listeners.forEach((listener) => listener(event));
    },
    open(appName: string, sessionId: string) {
      this.emit({ name: 'openApp', params: { appName, scheme: `granite://${appName}/home`, sessionId } });
    },
    close(sessionId: string) {
      this.emit({ name: 'closeApp', params: { sessionId } });
    },
  };
}

/** Renders each session's tree under the component that reads the sessions, as a host does. */
function renderHost(runtime: MicroFrontendRuntimeApi, order: string[]) {
  function SessionTree({ sessionId }: { readonly sessionId: string }) {
    useEffect(
      () => () => {
        order.push(`cleanup:${sessionId}`);
      },
      [sessionId]
    );
    return null;
  }
  function Host() {
    const sessions = useMicroFrontendSessions(runtime);
    return (
      <>
        {sessions.map(({ sessionId }) => (
          <SessionTree key={sessionId} sessionId={sessionId} />
        ))}
      </>
    );
  }
  let renderer: ReactTestRenderer | null = null;
  act(() => {
    renderer = create(<Host />);
  });
  return { unmount: () => act(() => renderer?.unmount()) };
}

describe('useMicroFrontendSessions session unmount', () => {
  beforeEach(() => {
    Reflect.deleteProperty(globalThis, '__MICRO_FRONTEND__');
    resetPendingHostComponentStoreForTest();
    resetInstanceIds();
    resetAppCopies();
  });

  it('disposes only the closed container after React cleanup and before native release', async () => {
    const order: string[] = [];
    const fixture = createFixture(order);
    renderHost(fixture.runtime, order);
    const containerRuntimes: ReturnType<typeof createContainerRuntime>[] = [];
    for (const id of ['a', 'b']) {
      // Register during preload, before a session claims this instance.
      initContainer({ appName: 'app' }, undefined, (containerRuntime: ReturnType<typeof createContainerRuntime>) => {
        containerRuntimes.push(containerRuntime);
        const off = containerRuntime.dispose(() => {
          order.push('unregistered');
        });
        off();
        containerRuntime.dispose(async () => {
          await Promise.resolve();
          order.push('disposed:' + id);
        });
      });
      act(() => fixture.open('app', id));
      bindSession(getCopy('app@' + containerRuntimes.length)!, id);
    }
    await act(async () => fixture.close('a'));
    expect(order).toEqual(['cleanup:a', 'disposed:a', 'native:a']);
    expect(containerRuntimes.map((containerRuntime) => containerRuntime.closing)).toEqual([true, false]);
    await act(async () => fixture.close('a'));
    await act(async () => fixture.close('b'));
    expect(order).toEqual(['cleanup:a', 'disposed:a', 'native:a', 'cleanup:b', 'disposed:b', 'native:b']);
  });

  it('awaits disposal once across multiple session readers and isolates errors', async () => {
    const order: string[] = [];
    const fixture = createFixture(order);
    renderHost(fixture.runtime, order);
    renderHost(fixture.runtime, order);
    act(() => fixture.open('app', 'a'));
    initContainer({ appName: 'app' }, undefined);
    bindSession(getCopy('app@1')!, 'a');
    act(() => fixture.open('other', 'b'));
    const containerRuntime = createContainerRuntime('app@1');
    containerRuntime.dispose(async () => {
      await Promise.resolve();
      order.push('disposed');
    });
    const error = new Error('failure');
    containerRuntime.dispose(() => {
      throw error;
    });
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      await act(async () => fixture.close('a'));
      expect(log).toHaveBeenCalledWith(expect.stringContaining('container'), error);
      expect(order).toEqual(['cleanup:a', 'cleanup:a', 'disposed', 'native:a']);
    } finally {
      log.mockRestore();
    }
  });

  it('releases a detached host on close and runs late registrations immediately', async () => {
    const order: string[] = [];
    const fixture = createFixture(order, { withSessionDidUnmount: false });
    const host = renderHost(fixture.runtime, order);
    act(() => fixture.open('app', 'a'));
    initContainer({ appName: 'app' }, undefined);
    bindSession(getCopy('app@1')!, 'a');
    const containerRuntime = createContainerRuntime('app@1');
    containerRuntime.dispose(() => {
      order.push('disposed');
    });
    host.unmount();
    expect(order).toEqual(['cleanup:a']);
    fixture.close('a');
    containerRuntime.dispose(() => {
      order.push('late');
    });
    expect(order).toEqual(['cleanup:a', 'disposed', 'late']);
  });

  it('reports a closed session to native after its tree has run its cleanups', () => {
    // Given
    const order: string[] = [];
    const fixture = createFixture(order);
    renderHost(fixture.runtime, order);
    act(() => fixture.open('app-1', 'app-1:1'));
    act(() => fixture.open('app-1', 'app-1:2'));

    // When
    act(() => fixture.close('app-1:1'));

    // Then
    expect(order).toEqual(['cleanup:app-1:1', 'native:app-1:1']);
    expect(fixture.sessionDidUnmount).toHaveBeenCalledOnce();
  });

  it('reports each closed session once, even when several components read the sessions', async () => {
    // Given
    const order: string[] = [];
    const fixture = createFixture(order);
    renderHost(fixture.runtime, order);
    renderHost(fixture.runtime, order);
    act(() => fixture.open('app-1', 'app-1:1'));

    // When
    await act(async () => fixture.close('app-1:1'));

    // Then
    expect(fixture.sessionDidUnmount).toHaveBeenCalledOnce();
    expect(fixture.sessionDidUnmount).toHaveBeenCalledWith('app-1:1');
  });

  it('reports the last session of an app after the app dispose callbacks have settled', async () => {
    // Given
    const order: string[] = [];
    const fixture = createFixture(order);
    renderHost(fixture.runtime, order);
    act(() => fixture.open('app-1', 'app-1:1'));
    getMicroFrontendRuntimeContext().dispose('app-1', async () => {
      await Promise.resolve();
      order.push('dispose:app-1');
    });

    // When
    await act(async () => fixture.close('app-1:1'));

    // Then
    expect(order).toEqual(['cleanup:app-1:1', 'dispose:app-1', 'native:app-1:1']);
  });

  it('does not report sessions that native has not closed', () => {
    // Given
    const order: string[] = [];
    const fixture = createFixture(order);
    const host = renderHost(fixture.runtime, order);
    act(() => fixture.open('app-1', 'app-1:1'));

    // When
    host.unmount();

    // Then
    expect(fixture.sessionDidUnmount).not.toHaveBeenCalled();
  });

  it('works with a native runtime that does not implement sessionDidUnmount', () => {
    // Given
    const order: string[] = [];
    const fixture = createFixture(order, { withSessionDidUnmount: false });
    renderHost(fixture.runtime, order);
    act(() => fixture.open('app-1', 'app-1:1'));

    // When
    act(() => fixture.close('app-1:1'));

    // Then
    expect(order).toEqual(['cleanup:app-1:1']);
  });

  function openContainer(fixture: ReturnType<typeof createFixture>, instanceId: string) {
    act(() => fixture.open('app', 'a'));
    initContainer({ appName: 'app' }, undefined);
    bindSession(getCopy(instanceId)!, 'a');
    return createContainerRuntime(instanceId);
  }

  it('keeps the same container through visibility changes', async () => {
    const order: string[] = [];
    const fixture = createFixture(order);
    renderHost(fixture.runtime, order);
    const container = openContainer(fixture, 'app@1');
    container.dispose(() => {
      order.push('dispose');
    });
    for (const isVisible of [true, false, true]) {
      act(() => fixture.emit({ name: 'sessionVisibilityChanged', params: { sessionId: 'a', isVisible } }));
    }
    expect(container.closing).toBe(false);
    expect(order).toEqual([]);

    await act(async () => fixture.close('a'));

    expect(order).toEqual(['cleanup:a', 'dispose', 'native:a']);
  });

  it('acknowledges a close before the first commit exactly once after disposal', async () => {
    const order: string[] = [];
    const fixture = createFixture(order);
    renderHost(fixture.runtime, order);
    await act(async () => {
      fixture.open('app', 'a');
      initContainer({ appName: 'app' }, undefined);
      bindSession(getCopy('app@1')!, 'a');
      createContainerRuntime('app@1').dispose(async () => {
        await Promise.resolve();
        order.push('dispose');
      });
      fixture.close('a');
      fixture.close('a');
      expect(order).toEqual([]);
    });

    expect(order).toEqual(['dispose', 'native:a']);
  });

  it('waits for every React root before starting synchronous disposal', async () => {
    const order: string[] = [];
    const fixture = createFixture(order);
    renderHost(fixture.runtime, order);
    renderHost(fixture.runtime, order);
    const container = openContainer(fixture, 'app@1');
    const disposeApp = vi.fn();
    getMicroFrontendRuntimeContext().dispose('app', disposeApp);
    container.dispose(() => {
      order.push('dispose');
    });

    await act(async () => fixture.close('a'));

    expect(order).toEqual(['cleanup:a', 'cleanup:a', 'dispose', 'native:a']);
    expect(disposeApp).toHaveBeenCalledOnce();
  });

  it('finishes React cleanup when the host unmounts in the same commit as close', async () => {
    const order: string[] = [];
    const fixture = createFixture(order);
    const host = renderHost(fixture.runtime, order);
    const container = openContainer(fixture, 'app@1');
    container.dispose(() => {
      order.push('dispose');
    });

    await act(async () => {
      fixture.close('a');
      host.unmount();
    });

    expect(order).toEqual(['cleanup:a', 'dispose', 'native:a']);
  });

  it('can cancel a queued callback while another callback is running', async () => {
    const order: string[] = [];
    const fixture = createFixture(order);
    renderHost(fixture.runtime, order);
    const container = openContainer(fixture, 'app@1');
    const cancelled = vi.fn();
    const unregister = container.dispose(cancelled);
    container.dispose(async () => {
      await Promise.resolve();
      unregister();
    });

    await act(async () => fixture.close('a'));

    expect(cancelled).not.toHaveBeenCalled();
    expect(order).toEqual(['cleanup:a', 'native:a']);
  });

  it('keeps native acknowledgments in close order when the same ID reopens during disposal', async () => {
    const order: string[] = [];
    const fixture = createFixture(order);
    renderHost(fixture.runtime, order);
    const first = openContainer(fixture, 'app@1');
    let finish!: () => void;
    first.dispose(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
    );
    await act(async () => fixture.close('a'));

    const second = openContainer(fixture, 'app@2');
    second.dispose(() => {
      order.push('dispose:second');
    });
    expect(first.closing).toBe(true);
    expect(second.closing).toBe(false);
    await act(async () => fixture.close('a'));
    expect(order).toEqual(['cleanup:a', 'cleanup:a', 'dispose:second']);

    await act(async () => finish());
    expect(order).toEqual(['cleanup:a', 'cleanup:a', 'dispose:second', 'native:a', 'native:a']);
  });

  it.each(['layout', 'passive'])(
    'waits for React cleanup when a child closes in its first %s effect',
    async (phase) => {
      const order: string[] = [];
      const fixture = createFixture(order);
      function Child() {
        useLayoutEffect(() => {
          if (phase === 'layout') {
            fixture.close('a');
          }
        }, []);
        useEffect(() => {
          if (phase === 'passive') {
            fixture.close('a');
          }
          return () => {
            order.push('cleanup:a');
          };
        }, []);
        return null;
      }
      function Host() {
        const sessions = useMicroFrontendSessions(fixture.runtime);
        return sessions.length > 0 ? <Child /> : null;
      }
      act(() => {
        create(<Host />);
      });
      initContainer({ appName: 'app' }, undefined);
      bindSession(getCopy('app@1')!, 'a');
      createContainerRuntime('app@1').dispose(() => {
        order.push('dispose');
      });

      await act(async () => fixture.open('app', 'a'));

      expect(order).toEqual(['cleanup:a', 'dispose', 'native:a']);
    }
  );

  it('acknowledges sequential uses of an ID without container callbacks', async () => {
    const order: string[] = [];
    const fixture = createFixture(order);
    renderHost(fixture.runtime, order);
    for (const instanceId of ['app@1', 'app@2']) {
      openContainer(fixture, instanceId);
      await act(async () => fixture.close('a'));
    }
    expect(order).toEqual(['cleanup:a', 'native:a', 'cleanup:a', 'native:a']);
  });
});
