import { openPendingHostComponentSession, closePendingHostComponentSession } from '../host/pendingHostComponentStore';
import type {
  AppRequest,
  MicroFrontendAdapter,
  MicroFrontendImportOptions,
  MicroFrontendLifecycleEvent,
  MicroFrontendRuntimeApi,
  MicroFrontendRuntimeEvent,
  MicroFrontendRuntimeEventSubscription,
  MicroFrontendSessionEvent,
  MicroFrontendSessionState,
} from '../types';
import { withPendingSession } from './appInstances';
import { disposeSessionContainers, releaseSession } from './containerRuntime';
import { AppContainerNotFoundError, InvalidAppNameError } from './errors';
import { getMicroFrontendGlobalContext } from './globalContext';
import { setEvaluatingBundle } from './instanceIds';
import { setMicroFrontendLifecycleCallback } from './lifecycle';
import { installNativeComponentRegistryCompatibility } from './nativeComponentRegistryCompatibility';
import { parseAppRequest } from './parseAppRequest';
import { createSessionStore } from './sessionStore';
import { enqueueSessionUnmount, notifySessionUnmounted, setSessionUnmountHandler } from './sessionUnmount';

// eslint-disable-next-line @typescript-eslint/naming-convention -- The React Native bundler defines this exact identifier.
declare const __DEV__: boolean;

type DevRemoteLoader = ((options: { defer: true }) => Promise<void>) & { readonly appName: string };

export interface NativeMicroFrontendRuntimeEvent {
  readonly name: string;
  readonly params: {
    readonly appName?: string;
    readonly sessionId?: string;
    readonly scheme?: string;
    readonly isVisible?: boolean;
  };
}

export interface NativeMicroFrontendRuntime {
  readonly evaluateScript: (request: { readonly filePath: string }) => Promise<void>;
  readonly startEventDelivery: () => void;
  /** The closed session's React tree has unmounted. Optional: older native runtimes do not implement it. */
  readonly sessionDidUnmount?: (sessionId: string) => void;
  readonly onEvent: (
    listener: (event: NativeMicroFrontendRuntimeEvent) => void
  ) => MicroFrontendRuntimeEventSubscription;
}

export interface MicroFrontendModuleRegistry {
  readonly hasContainer: (appName: string) => boolean;
  readonly removeContainer: (appName: string) => void;
  readonly importModule: <TModule>(request: AppRequest) => TModule;
  /** Instance per session. Optional: without it every session gets the app's only instance. */
  readonly importSessionModule?: <TModule>(
    request: AppRequest,
    session: { readonly sessionId: string; readonly isOpen: () => boolean }
  ) => TModule;
  /** After a native preload, leave one instance of the app that no session has used yet. */
  readonly prepareUnusedInstance?: (appName: string) => void;
}

export interface CreateMicroFrontendRuntimeDependencies {
  readonly adapter: MicroFrontendAdapter;
  readonly nativeRuntime: NativeMicroFrontendRuntime;
  readonly onPreloadError: (error: unknown) => void;
  readonly onLifecycleEvent?: (event: MicroFrontendLifecycleEvent) => void;
  readonly registry: MicroFrontendModuleRegistry;
  readonly removePendingHostComponentRoutes: (appName: string) => void;
  readonly parseEvent: (event: NativeMicroFrontendRuntimeEvent) => MicroFrontendRuntimeEvent;
}

export function createMicroFrontendRuntimeWithDependencies(
  dependencies: CreateMicroFrontendRuntimeDependencies
): MicroFrontendRuntimeApi {
  // A fulfilled promise is the evaluated-state cache. Rejected evaluations remove themselves.
  const appEvaluations = new Map<string, Promise<void>>();
  const sessionStore = createSessionStore();
  const sessionListeners = new Set<(sessions: readonly MicroFrontendSessionState[]) => void>();
  const eventListeners = new Set<(event: MicroFrontendSessionEvent) => void>();
  let nativeSubscription: MicroFrontendRuntimeEventSubscription | undefined;
  // Session imports run one at a time: a session waits for its instance while that instance initializes.
  let sessionImports: Promise<void> = Promise.resolve();

  function startEventDelivery() {
    if (nativeSubscription != null) {
      return;
    }
    nativeSubscription = dependencies.nativeRuntime.onEvent((event) => {
      const parsedEvent = dependencies.parseEvent(event);
      switch (parsedEvent.name) {
        case 'preloadApp': {
          const { appName } = parsedEvent.params;
          void preloadApp(appName)
            .then(() => dependencies.registry.prepareUnusedInstance?.(appName))
            .catch(dependencies.onPreloadError);
          return;
        }
        case 'openApp':
        case 'closeApp':
        case 'sessionVisibilityChanged': {
          const closing =
            parsedEvent.name === 'closeApp' ? sessionStore.getLifetime(parsedEvent.params.sessionId) : undefined;
          if (sessionStore.applyEvent(parsedEvent)) {
            if (parsedEvent.name === 'openApp') {
              openPendingHostComponentSession(parsedEvent.params.sessionId);
            }
            if (closing != null) {
              closePendingHostComponentSession(closing.sessionId);
              enqueueSessionUnmount(runtime, closing);
              if (releaseSession(closing)) {
                // A session closed before React committed it, or after the last host detached.
                const disposal = disposeSessionContainers(closing);
                const report = () => notifySessionUnmounted(runtime, closing);
                if (disposal == null) {
                  report();
                } else {
                  void disposal.then(report);
                }
              }
            }
            notifyListeners(sessionListeners, sessionStore.getSessions());
          }
          notifyListeners(eventListeners, parsedEvent);
          return;
        }
        default: {
          const exhaustiveEvent: never = parsedEvent;
          return exhaustiveEvent;
        }
      }
    });
    dependencies.nativeRuntime.startEventDelivery();
  }

  function resetFailedEvaluation(appName: string) {
    appEvaluations.delete(appName);
    dependencies.registry.removeContainer(appName);
    dependencies.removePendingHostComponentRoutes(appName);
  }

  function preloadApp(appName: string): Promise<void> {
    if (appName.length === 0) {
      return Promise.reject(new InvalidAppNameError(appName));
    }

    const existingEvaluation = appEvaluations.get(appName);
    if (existingEvaluation != null) {
      return existingEvaluation;
    }

    const evaluation = evaluateApp(appName);
    appEvaluations.set(appName, evaluation);
    return evaluation;
  }

  function evaluateScript(filePath: string): Promise<void> {
    getMicroFrontendGlobalContext();
    installNativeComponentRegistryCompatibility();
    return dependencies.nativeRuntime.evaluateScript({ filePath });
  }

  async function evaluateApp(appName: string): Promise<void> {
    try {
      const loader =
        typeof __DEV__ !== 'undefined' && __DEV__
          ? (globalThis as { __devRemoteLoader?: DevRemoteLoader }).__devRemoteLoader
          : undefined;
      if (loader && loader.appName === appName) {
        installNativeComponentRegistryCompatibility();
        await loader({ defer: true });
      } else {
        const bundle = await dependencies.adapter.loadBundle({ appName });
        // Instance ids of this evaluation can use what the adapter reported (formatInstanceId).
        setEvaluatingBundle(appName, bundle);
        try {
          await evaluateScript(bundle.filePath);
        } finally {
          setEvaluatingBundle(appName, undefined);
        }
      }

      if (!dependencies.registry.hasContainer(appName)) {
        throw new AppContainerNotFoundError(appName);
      }
    } catch (error) {
      resetFailedEvaluation(appName);
      throw error;
    }
  }

  const runtime: MicroFrontendRuntimeApi = {
    evaluateScript,
    preloadApp,
    async importApp<TModule>(request: AppRequest, options?: MicroFrontendImportOptions): Promise<TModule> {
      const { appName } = parseAppRequest(request);
      const sessionId = options?.sessionId;
      const importSessionModule = dependencies.registry.importSessionModule;
      const owner = sessionId == null ? undefined : sessionStore.getLifetime(sessionId);
      if (sessionId == null || owner == null || importSessionModule == null) {
        await preloadApp(appName);
        return dependencies.registry.importModule<TModule>(request);
      }
      const run = async (): Promise<TModule> => {
        const isOpen = () => sessionStore.getLifetime(sessionId) === owner;
        try {
          // An evaluation that starts now belongs to this session from its first module on.
          await withPendingSession(appName, sessionId, () => preloadApp(appName));
          return importSessionModule<TModule>(request, { sessionId, isOpen });
        } finally {
          // An in-flight evaluation can register a copy after its session has already closed.
          // Imports are serialized. A reopened session cannot claim the previous evaluation.
          if (!isOpen() && releaseSession(owner)) {
            void disposeSessionContainers(owner);
          }
        }
      };
      const result = sessionImports.then(run);
      // Keep only the ordering barrier, not the last imported module.
      sessionImports = result.then(
        () => undefined,
        () => undefined
      );
      return result;
    },
    getSessions: sessionStore.getSessions,
    onSessionsChanged(listener) {
      const callback = (sessions: readonly MicroFrontendSessionState[]) => listener(sessions);
      sessionListeners.add(callback);
      startEventDelivery();
      return { remove: () => sessionListeners.delete(callback) };
    },
    onEvent(listener) {
      const callback = (event: MicroFrontendSessionEvent) => listener(event);
      eventListeners.add(callback);
      startEventDelivery();
      return { remove: () => eventListeners.delete(callback) };
    },
  };

  setMicroFrontendLifecycleCallback(runtime, dependencies.onLifecycleEvent);
  setSessionUnmountHandler(runtime, (sessionId) => {
    dependencies.nativeRuntime.sessionDidUnmount?.(sessionId);
  });

  return runtime;
}

function notifyListeners<TEvent>(listeners: ReadonlySet<(event: TEvent) => void>, event: TEvent): void {
  listeners.forEach((listener) => {
    try {
      listener(event);
    } catch (error) {
      console.error('Failed to run a micro-frontend runtime listener', error);
    }
  });
}
