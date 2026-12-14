import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  registerPendingHostComponentRoute,
  removePendingHostComponentRoutes,
  resetPendingHostComponentStoreForTest,
  resolvePendingHostComponent,
} from '../host/pendingHostComponentStore';
import type { MicroFrontendSessionEvent } from '../types';
import { getCopy, resetAppCopies } from './appInstances';
import { installContainerInit, type MicroFrontendContainer } from './containerInit';
import { defineContainer, removeContainerDefinition } from './containerInstances';
import {
  createMicroFrontendRuntimeWithDependencies,
  type NativeMicroFrontendRuntime,
  type NativeMicroFrontendRuntimeEvent,
} from './createMicroFrontendRuntime';
import { getMicroFrontendGlobalContext } from './globalContext';
import { resetInstanceIds, setInstanceIdFormat } from './instanceIds';
import { parseNativeRuntimeEvent } from './parseNativeRuntimeEvent';
import { createContainer, exposeModule, microFrontendModuleRegistry } from './registry';

const NATIVE_COMPONENT_REGISTRY_MODULE = 'react-native/Libraries/NativeComponent/NativeComponentRegistry';

interface AppModule {
  readonly default: () => string;
}

function CartPendingComponent() {
  return null;
}

function createRuntimeFixture() {
  const listeners = new Set<(event: NativeMicroFrontendRuntimeEvent) => void>();
  const adapter = {
    loadBundle: vi.fn(async ({ appName }: { readonly appName: string }) => ({
      filePath: `/bundles/${appName}.hbc`,
    })),
  };
  const nativeRuntime: NativeMicroFrontendRuntime = {
    evaluateScript: vi.fn(async () => undefined),
    startEventDelivery: vi.fn(),
    onEvent(listener) {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
  };
  const onPreloadError = vi.fn<(error: unknown) => void>();
  const runtime = createMicroFrontendRuntimeWithDependencies({
    adapter,
    nativeRuntime,
    onPreloadError,
    registry: microFrontendModuleRegistry,
    removePendingHostComponentRoutes,
    parseEvent: parseNativeRuntimeEvent,
  });

  return {
    adapter,
    emit: (event: NativeMicroFrontendRuntimeEvent) => {
      listeners.forEach((listener) => listener(event));
    },
    nativeRuntime,
    onPreloadError,
    runtime,
  };
}

/**
 * A cart bundle built with containerInit(), evaluated by native: the wrapper defines the container on the first
 * evaluation and initializes every instance. Each instance's App answers its instanceId.
 */
function createCartBundleFixture(
  options: { legacyEvalId?: boolean; onInit?: (container: MicroFrontendContainer) => void } = {}
) {
  const containers = new Map<string, MicroFrontendContainer>();
  let initializing: MicroFrontendContainer | undefined;
  installContainerInit(({ container }) => {
    containers.set(container.instanceId, container);
    initializing = container;
    options.onInit?.(container);
  });
  const initContainer = () => Reflect.get(getMicroFrontendGlobalContext(), 'initContainer') as (value: object) => void;
  const body = (evaluation: {
    readonly instanceId?: string;
    readonly evalId?: string;
    readonly instanceOf?: string;
  }) => {
    if (evaluation.instanceOf == null) {
      defineContainer({ appName: 'cart', sourceUrl: '/bundles/cart.hbc' }, body);
    }
    const identity = options.legacyEvalId
      ? { evalId: evaluation.evalId ?? 'native-evaluation-id' }
      : { instanceId: evaluation.instanceId };
    initContainer()({ ...identity, appName: 'cart', sourceUrl: '/bundles/cart.hbc' });
    const instanceId = initializing?.instanceId;
    exposeModule(createContainer('cart'), './App', { default: () => instanceId ?? 'none' });
  };
  const fixture = createRuntimeFixture();
  vi.mocked(fixture.nativeRuntime.evaluateScript).mockImplementation(async () => body({}));
  return { ...fixture, containers };
}

describe('createMicroFrontendRuntimeWithDependencies', () => {
  beforeEach(() => {
    Reflect.deleteProperty(globalThis, '__MICRO_FRONTEND__');
    resetPendingHostComponentStoreForTest();
    resetInstanceIds();
    resetAppCopies();
    removeContainerDefinition('cart');
  });

  afterEach(() => vi.unstubAllGlobals());

  it.each([
    [true, 'cart', true],
    [true, 'pay', false],
    [false, 'cart', false],
  ] as const)('selects the development loader only for its app (dev=%s, name=%s)', async (dev, name, local) => {
    const fixture = createRuntimeFixture();
    const register = async () => {
      createContainer('cart');
    };
    const loader = Object.assign(vi.fn(register), { appName: name });
    vi.stubGlobal('__DEV__', dev);
    vi.stubGlobal('__devRemoteLoader', loader);
    vi.mocked(fixture.nativeRuntime.evaluateScript).mockImplementation(register);
    await Promise.all([fixture.runtime.preloadApp('cart'), fixture.runtime.preloadApp('cart')]);
    expect(loader).toHaveBeenCalledTimes(local ? 1 : 0);
    expect(fixture.adapter.loadBundle).toHaveBeenCalledTimes(local ? 0 : 1);
  });

  it('loads and evaluates an app once before importing its exposed module', async () => {
    // Given
    const fixture = createRuntimeFixture();
    const appModule: AppModule = { default: () => 'cart' };
    vi.mocked(fixture.nativeRuntime.evaluateScript).mockImplementationOnce(async () => {
      const container = createContainer('cart');
      exposeModule(container, './App', appModule);
    });

    // When
    const [first, second] = await Promise.all([
      fixture.runtime.importApp<AppModule>('cart/App'),
      fixture.runtime.importApp<AppModule>('cart/App'),
    ]);

    // Then
    expect(first).toBe(appModule);
    expect(second).toBe(appModule);
    expect(fixture.adapter.loadBundle).toHaveBeenCalledTimes(1);
    expect(fixture.adapter.loadBundle).toHaveBeenCalledWith({ appName: 'cart' });
    expect(fixture.nativeRuntime.evaluateScript).toHaveBeenCalledOnce();
    expect(fixture.nativeRuntime.evaluateScript).toHaveBeenCalledWith({
      filePath: '/bundles/cart.hbc',
    });
  });

  it('gives each session its own app instance, and never hands one to another session', async () => {
    // Given: native evaluates the cart bundle once; the wrapper defines its container and initializes each instance.
    const fixture = createCartBundleFixture();
    const open = (sessionId: string) =>
      fixture.emit({ name: 'openApp', params: { appName: 'cart', scheme: 'granite://cart', sessionId } });
    fixture.runtime.onEvent(() => undefined);
    open('s1');
    open('s2');

    // When / Then: the first session takes the evaluation, and keeps it.
    const s1 = await fixture.runtime.importApp<AppModule>('cart/App', { sessionId: 's1' });
    expect(s1.default()).toBe('cart@1');
    expect(await fixture.runtime.importApp<AppModule>('cart/App', { sessionId: 's1' })).toBe(s1);

    // Another session gets a new instance from the definition, without loading the bundle again.
    const s2 = await fixture.runtime.importApp<AppModule>('cart/App', { sessionId: 's2' });
    expect(s2.default()).toBe('cart@2');
    expect(fixture.adapter.loadBundle).toHaveBeenCalledOnce();
    expect(fixture.nativeRuntime.evaluateScript).toHaveBeenCalledOnce();

    // A native preload leaves one instance no session has used yet, and the next session takes it.
    fixture.emit({ name: 'preloadApp', params: { appName: 'cart' } });
    await vi.waitFor(() => expect(fixture.containers.get('cart@3')?.getSessionId()).toBeUndefined());
    expect(fixture.containers.has('cart@3')).toBe(true);
    fixture.emit({ name: 'preloadApp', params: { appName: 'cart' } });
    open('s3');
    expect((await fixture.runtime.importApp<AppModule>('cart/App', { sessionId: 's3' })).default()).toBe('cart@3');
    expect(fixture.containers.has('cart@4')).toBe(false);

    // A closed session's instance never goes to another session.
    fixture.emit({ name: 'closeApp', params: { appName: 'cart', sessionId: 's2' } });
    expect(getCopy('cart@2')).toBeUndefined();
    expect(fixture.containers.get('cart@2')?.getSessionId()).toBe('s2');
    expect(await fixture.runtime.importApp<AppModule>('cart/App', { sessionId: 's1' })).toBe(s1);
    open('s4');
    expect((await fixture.runtime.importApp<AppModule>('cart/App', { sessionId: 's4' })).default()).toBe('cart@4');
    expect(fixture.containers.get('cart@2')?.getSessionId()).toBe('s2');

    // Without a session, importApp returns the app's first instance.
    expect(await fixture.runtime.importApp<AppModule>('cart/App')).toBe(s1);
  });

  it('releases every unmounted instance and reopens with fresh modules without evaluating again', async () => {
    const fixture = createCartBundleFixture();
    fixture.runtime.onEvent(() => undefined);
    await fixture.runtime.preloadApp('cart');
    const first = fixture.containers.get('cart@1')!;
    expect(first.getSessionId()).toBeUndefined();

    for (let i = 1; i <= 10; i++) {
      const sessionId = 's' + i;
      fixture.emit({ name: 'openApp', params: { appName: 'cart', scheme: 'granite://cart', sessionId } });
      const app = await fixture.runtime.importApp<AppModule>('cart/App', { sessionId });
      expect(app.default()).toBe('cart@' + i);
      expect(getCopy(app.default())?.container).toBeDefined();

      fixture.emit({ name: 'closeApp', params: { appName: 'cart', sessionId } });
      expect(getCopy(app.default())).toBeUndefined();
      expect(fixture.containers.get(app.default())?.getSessionId()).toBe(sessionId);
    }

    expect(first.getSessionId()).toBe('s1');
    expect((await fixture.runtime.importApp<AppModule>('cart/App')).default()).toBe('cart@1');
    expect(fixture.nativeRuntime.evaluateScript).toHaveBeenCalledOnce();
  });

  it('isolates an in-flight evaluation from a new session with the same ID', async () => {
    const fixture = createCartBundleFixture();
    fixture.runtime.onEvent(() => undefined);
    const open = () =>
      fixture.emit({ name: 'openApp', params: { appName: 'cart', scheme: 'granite://cart', sessionId: 's1' } });
    const evaluate = vi.mocked(fixture.nativeRuntime.evaluateScript).getMockImplementation()!;
    vi.mocked(fixture.nativeRuntime.evaluateScript).mockImplementationOnce(async (request) => {
      fixture.emit({ name: 'closeApp', params: { sessionId: 's1' } });
      open();
      await evaluate(request);
    });

    open();
    const first = await fixture.runtime.importApp<AppModule>('cart/App', { sessionId: 's1' });
    const second = await fixture.runtime.importApp<AppModule>('cart/App', { sessionId: 's1' });

    expect(first.default()).toBe('cart@1');
    expect(getCopy('cart@1')).toBeUndefined();
    expect(second.default()).toBe('cart@2');
    expect(getCopy('cart@2')?.sessionId).toBe('s1');
  });

  it('drops a copy registered after close even when React never mounted the session', async () => {
    const fixture = createCartBundleFixture();
    fixture.runtime.onEvent(() => undefined);
    const evaluate = vi.mocked(fixture.nativeRuntime.evaluateScript).getMockImplementation()!;
    vi.mocked(fixture.nativeRuntime.evaluateScript).mockImplementationOnce(async (request) => {
      fixture.emit({ name: 'closeApp', params: { appName: 'cart', sessionId: 's1' } });
      await evaluate(request);
    });

    fixture.emit({ name: 'openApp', params: { appName: 'cart', scheme: 'granite://cart', sessionId: 's1' } });
    await fixture.runtime.importApp('cart/App', { sessionId: 's1' });
    expect(getCopy('cart@1')).toBeUndefined();
    expect(fixture.containers.get('cart@1')?.getSessionId()).toBe('s1');

    fixture.emit({ name: 'openApp', params: { appName: 'cart', scheme: 'granite://cart', sessionId: 's2' } });
    expect((await fixture.runtime.importApp<AppModule>('cart/App', { sessionId: 's2' })).default()).toBe('cart@2');
  });

  it('keeps the singleton for legacy bundles without a container definition across sessions', async () => {
    const fixture = createRuntimeFixture();
    fixture.runtime.onEvent(() => undefined);
    const app = { default: () => 'legacy' };
    vi.mocked(fixture.nativeRuntime.evaluateScript).mockImplementation(async () => {
      exposeModule(createContainer('cart'), './App', app);
    });

    for (const sessionId of ['s1', 's2']) {
      fixture.emit({ name: 'openApp', params: { appName: 'cart', scheme: 'granite://cart', sessionId } });
      await expect(fixture.runtime.importApp('cart/App', { sessionId })).resolves.toBe(app);
      fixture.emit({ name: 'closeApp', params: { sessionId } });
    }
    await expect(fixture.runtime.importApp('cart/App')).resolves.toBe(app);
    expect(fixture.nativeRuntime.evaluateScript).toHaveBeenCalledOnce();
  });

  it('preserves legacy evalId routing and preloads a fresh instance after the last close', async () => {
    const fixture = createCartBundleFixture({ legacyEvalId: true });
    fixture.runtime.onEvent(() => undefined);
    fixture.emit({ name: 'openApp', params: { appName: 'cart', scheme: 'granite://cart', sessionId: 's1' } });
    const first = await fixture.runtime.importApp<AppModule>('cart/App', { sessionId: 's1' });
    expect(first.default()).toBe('cart@1');
    const lateOwner = fixture.containers.get('cart@1')!.getSessionId;
    fixture.emit({ name: 'closeApp', params: { sessionId: 's1' } });
    fixture.emit({ name: 'preloadApp', params: { appName: 'cart' } });
    await vi.waitFor(() => expect(fixture.containers.has('cart@2')).toBe(true));
    const preload = fixture.containers.get('cart@2')!;
    expect(preload.getSessionId()).toBeUndefined();

    fixture.emit({ name: 'openApp', params: { appName: 'cart', scheme: 'granite://cart', sessionId: 's2' } });
    const next = await fixture.runtime.importApp<AppModule>('cart/App', { sessionId: 's2' });
    expect(next.default()).toBe('cart@2');
    expect(preload.getSessionId()).toBe('s2');
    expect(lateOwner()).toBe('s1');
    await expect(fixture.runtime.importApp('cart/App', { sessionId: 's2' })).resolves.toBe(next);
    await expect(fixture.runtime.importApp('cart/App', { sessionId: 's1' })).resolves.toBe(first);
    await expect(fixture.runtime.importApp('cart/App')).resolves.toBe(first);
    expect(fixture.nativeRuntime.evaluateScript).toHaveBeenCalledOnce();
  });

  it('continues queued session imports after a missing module rejects', async () => {
    const fixture = createCartBundleFixture();
    fixture.runtime.onEvent(() => undefined);
    fixture.emit({ name: 'openApp', params: { appName: 'cart', scheme: 'granite://cart', sessionId: 's1' } });
    const missing = fixture.runtime.importApp('cart/Missing', { sessionId: 's1' });
    const next = fixture.runtime.importApp<AppModule>('cart/App', { sessionId: 's1' });
    await expect(missing).rejects.toMatchObject({ name: 'ExposedModuleNotFoundError' });
    expect((await next).default()).toBe('cart@1');
    expect(fixture.containers.size).toBe(1);
  });

  it('finishes an import when a hook synchronously closes the session during instance creation', async () => {
    const fixture = createCartBundleFixture({
      onInit(container) {
        if (container.getSessionId() === 's2') {
          fixture.emit({ name: 'closeApp', params: { sessionId: 's2' } });
        }
      },
    });
    fixture.runtime.onEvent(() => undefined);
    for (const sessionId of ['s1', 's2', 's3']) {
      fixture.emit({ name: 'openApp', params: { appName: 'cart', scheme: 'granite://cart', sessionId } });
      const app = await fixture.runtime.importApp<AppModule>('cart/App', { sessionId });
      expect(app.default()).toBe('cart@' + sessionId.slice(1));
    }
    expect(fixture.containers.get('cart@2')?.getSessionId()).toBe('s2');
  });

  it('formats instance ids with what the adapter returned for the defining evaluation', async () => {
    const fixture = createCartBundleFixture();
    setInstanceIdFormat(({ appName, sequence, bundle }) => {
      const deploymentId = (bundle as { deploymentId?: string } | undefined)?.deploymentId ?? 'none';
      return `${appName}@${deploymentId}@${sequence}`;
    });
    vi.mocked(fixture.adapter.loadBundle).mockResolvedValue({
      filePath: '/bundles/cart.hbc',
      deploymentId: 'd-42',
    } as { filePath: string });
    fixture.runtime.onEvent(() => undefined);
    fixture.emit({ name: 'openApp', params: { appName: 'cart', scheme: 'granite://cart', sessionId: 's1' } });
    fixture.emit({ name: 'openApp', params: { appName: 'cart', scheme: 'granite://cart', sessionId: 's2' } });

    const s1 = await fixture.runtime.importApp<AppModule>('cart/App', { sessionId: 's1' });
    const s2 = await fixture.runtime.importApp<AppModule>('cart/App', { sessionId: 's2' });

    expect([s1.default(), s2.default()]).toEqual(['cart@d-42@1', 'cart@d-42@2']);
  });

  it('falls back to the default id when the formatted one is not new', async () => {
    const fixture = createCartBundleFixture();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    setInstanceIdFormat(({ appName }) => appName);
    fixture.runtime.onEvent(() => undefined);
    fixture.emit({ name: 'openApp', params: { appName: 'cart', scheme: 'granite://cart', sessionId: 's1' } });
    fixture.emit({ name: 'openApp', params: { appName: 'cart', scheme: 'granite://cart', sessionId: 's2' } });

    const s1 = await fixture.runtime.importApp<AppModule>('cart/App', { sessionId: 's1' });
    const s2 = await fixture.runtime.importApp<AppModule>('cart/App', { sessionId: 's2' });

    expect([s1.default(), s2.default()]).toEqual(['cart', 'cart@2']);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('using the default id'));
    warn.mockRestore();
  });

  it('falls back to the default id when the formatter throws or the adapter reports no deployment', async () => {
    const fixture = createCartBundleFixture();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    setInstanceIdFormat(({ appName, sequence, bundle }) => {
      const deploymentId = (bundle as { deploymentId?: string } | undefined)?.deploymentId;
      if (sequence === 2) {
        throw new Error('broken formatter');
      }
      return deploymentId ? `${appName}@${deploymentId}@${sequence}` : `${appName}@${sequence}`;
    });
    fixture.runtime.onEvent(() => undefined);
    for (const sessionId of ['s1', 's2', 's3']) {
      fixture.emit({ name: 'openApp', params: { appName: 'cart', scheme: 'granite://cart', sessionId } });
    }

    const ids = [];
    for (const sessionId of ['s1', 's2', 's3']) {
      ids.push((await fixture.runtime.importApp<AppModule>('cart/App', { sessionId })).default());
    }

    expect(ids).toEqual(['cart@1', 'cart@2', 'cart@3']);
    warn.mockRestore();
  });

  it('gives an import without a session id the first instance, bound to no session', async () => {
    const fixture = createCartBundleFixture();

    const module = await fixture.runtime.importApp<AppModule>('cart/App');
    expect(module.default()).toBe('cart@1');
    expect(fixture.containers.get('cart@1')?.getSessionId()).toBeUndefined();
    expect(fixture.containers.size).toBe(1);
  });

  it('reuses a native view registered by the host when a remote bundle evaluates its wrapper', async () => {
    // Given
    const fixture = createRuntimeFixture();
    const registeredViews = new Set<string>();
    const nativeComponentRegistry = {
      get(name: string) {
        if (registeredViews.has(name)) {
          throw new Error(`Tried to register two views with the same name ${name}`);
        }
        registeredViews.add(name);
        return name;
      },
    };
    nativeComponentRegistry.get('TossServiceWebView');
    getMicroFrontendGlobalContext().__SHARED__[NATIVE_COMPONENT_REGISTRY_MODULE] = {
      get: () => nativeComponentRegistry,
      loaded: true,
    };
    vi.mocked(fixture.nativeRuntime.evaluateScript).mockImplementationOnce(async () => {
      const remoteRegistry = getMicroFrontendGlobalContext().__SHARED__[NATIVE_COMPONENT_REGISTRY_MODULE]?.get();
      const remoteGet =
        typeof remoteRegistry === 'object' && remoteRegistry != null ? Reflect.get(remoteRegistry, 'get') : undefined;
      if (typeof remoteGet !== 'function') {
        throw new Error('NativeComponentRegistry.get is unavailable');
      }
      Reflect.apply(remoteGet, remoteRegistry, ['TossServiceWebView', () => ({})]);
      createContainer('visit-mission');
    });

    // When / Then
    await expect(fixture.runtime.preloadApp('visit-mission')).resolves.toBeUndefined();
    expect(registeredViews).toEqual(new Set(['TossServiceWebView']));
  });

  it('removes a failed evaluation so the next preload can retry', async () => {
    // Given
    const fixture = createRuntimeFixture();
    vi.mocked(fixture.nativeRuntime.evaluateScript)
      .mockImplementationOnce(async () => {
        createContainer('catalog');
        throw new Error('evaluation failed');
      })
      .mockImplementationOnce(async () => {
        createContainer('catalog');
      });

    // When
    const failedPreload = fixture.runtime.preloadApp('catalog');

    // Then
    await expect(failedPreload).rejects.toThrow('evaluation failed');
    expect(microFrontendModuleRegistry.hasContainer('catalog')).toBe(false);
    await expect(fixture.runtime.preloadApp('catalog')).resolves.toBeUndefined();
    expect(fixture.adapter.loadBundle).toHaveBeenCalledTimes(2);
  });

  it('starts event delivery after registering the listener and forwards parsed native events', () => {
    // Given
    const fixture = createRuntimeFixture();
    const listener = vi.fn<(event: MicroFrontendSessionEvent) => void>();
    const subscription = fixture.runtime.onEvent(listener);
    const event = {
      name: 'openApp',
      params: {
        appName: 'cart',
        scheme: 'granite://cart/products/1',
        sessionId: 'session-1',
      },
    } satisfies NativeMicroFrontendRuntimeEvent;

    // When
    fixture.emit(event);
    subscription.remove();
    fixture.emit(event);

    // Then
    expect(listener).toHaveBeenCalledOnce();
    expect(listener).toHaveBeenCalledWith(event);
    expect(fixture.nativeRuntime.startEventDelivery).toHaveBeenCalledOnce();
  });

  it('handles native preload requests without forwarding them to session listeners', async () => {
    // Given
    const fixture = createRuntimeFixture();
    const listener = vi.fn<(event: MicroFrontendSessionEvent) => void>();
    fixture.runtime.onEvent(listener);
    vi.mocked(fixture.nativeRuntime.evaluateScript).mockImplementationOnce(async () => {
      createContainer('cart');
    });

    // When
    fixture.emit({ name: 'preloadApp', params: { appName: 'cart' } });

    // Then
    await vi.waitFor(() => {
      expect(fixture.adapter.loadBundle).toHaveBeenCalledWith({ appName: 'cart' });
    });
    expect(fixture.nativeRuntime.evaluateScript).toHaveBeenCalledWith({
      filePath: '/bundles/cart.hbc',
    });
    expect(listener).not.toHaveBeenCalled();
  });

  it('reports native preload failures without forwarding them to session listeners', async () => {
    // Given
    const fixture = createRuntimeFixture();
    const listener = vi.fn<(event: MicroFrontendSessionEvent) => void>();
    fixture.runtime.onEvent(listener);
    const preloadError = new Error('bundle unavailable');
    fixture.adapter.loadBundle.mockRejectedValueOnce(preloadError);

    // When
    fixture.emit({ name: 'preloadApp', params: { appName: 'cart' } });

    // Then
    await vi.waitFor(() => {
      expect(fixture.onPreloadError).toHaveBeenCalledWith(preloadError);
    });
    expect(listener).not.toHaveBeenCalled();
  });

  it('reuses the evaluated app after its last native session closes', async () => {
    // Given
    const fixture = createRuntimeFixture();
    const firstModule: AppModule = { default: () => 'first cart' };
    fixture.runtime.onEvent(() => undefined);
    vi.mocked(fixture.nativeRuntime.evaluateScript).mockImplementationOnce(async () => {
      const container = createContainer('cart');
      exposeModule(container, './App', firstModule);
      registerPendingHostComponentRoute('/products', {
        app: { host: 'app', name: 'cart', scheme: 'granite' },
        component: CartPendingComponent,
      });
    });
    fixture.emit({
      name: 'openApp',
      params: {
        appName: 'cart',
        scheme: 'granite://app/cart/products',
        sessionId: 'session-1',
      },
    });
    await expect(fixture.runtime.importApp<AppModule>('cart/App')).resolves.toBe(firstModule);

    // When
    fixture.emit({ name: 'closeApp', params: { sessionId: 'session-1' } });

    // Then
    expect(microFrontendModuleRegistry.hasContainer('cart')).toBe(true);
    expect(microFrontendModuleRegistry.importModule('cart/App')).toBe(firstModule);
    expect(resolvePendingHostComponent('granite://app/cart/products')?.component).toBe(CartPendingComponent);
    fixture.emit({
      name: 'openApp',
      params: {
        appName: 'cart',
        scheme: 'granite://app/cart/products',
        sessionId: 'session-2',
      },
    });
    await expect(fixture.runtime.importApp<AppModule>('cart/App')).resolves.toBe(firstModule);
    expect(fixture.adapter.loadBundle).toHaveBeenCalledOnce();
    expect(fixture.nativeRuntime.evaluateScript).toHaveBeenCalledOnce();
  });

  it('keeps app resources while another native session remains open', async () => {
    // Given
    const fixture = createRuntimeFixture();
    const appModule: AppModule = { default: () => 'cart' };
    fixture.runtime.onEvent(() => undefined);
    vi.mocked(fixture.nativeRuntime.evaluateScript).mockImplementationOnce(async () => {
      const container = createContainer('cart');
      exposeModule(container, './App', appModule);
    });
    fixture.emit({
      name: 'openApp',
      params: { appName: 'cart', scheme: 'granite://app/cart/products', sessionId: 'session-1' },
    });
    fixture.emit({
      name: 'openApp',
      params: { appName: 'cart', scheme: 'granite://app/cart/products', sessionId: 'session-2' },
    });
    await fixture.runtime.importApp<AppModule>('cart/App');

    // When
    fixture.emit({ name: 'closeApp', params: { sessionId: 'session-1' } });

    // Then
    await expect(fixture.runtime.importApp<AppModule>('cart/App')).resolves.toBe(appModule);
    expect(fixture.adapter.loadBundle).toHaveBeenCalledOnce();
  });
});
