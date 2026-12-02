import { removePendingHostComponentRoutes } from './host/pendingHostComponentStore';
import { installContainerInit, type BeforeInitContainerHook } from './runtime/containerInit';
import { installContainerDefinitions } from './runtime/containerInstances';
import { createMicroFrontendRuntimeWithDependencies } from './runtime/createMicroFrontendRuntime';
import { setInstanceIdFormat, type FormatInstanceId } from './runtime/instanceIds';
import { parseNativeRuntimeEvent } from './runtime/parseNativeRuntimeEvent';
import { microFrontendModuleRegistry } from './runtime/registry';
import NativeGraniteMicroFrontendRuntime from './specs/NativeGraniteMicroFrontendRuntime';
import type {
  MicroFrontendAdapter,
  MicroFrontendBundle,
  MicroFrontendLifecycleCallback,
  MicroFrontendRuntimeApi,
} from './types';

export interface CreateMicroFrontendRuntimeOptions<TBundle extends MicroFrontendBundle = MicroFrontendBundle> {
  readonly adapter: MicroFrontendAdapter<TBundle>;
  readonly onLifecycleEvent?: MicroFrontendLifecycleCallback;
  readonly onPreloadError?: (error: unknown) => void;
  readonly hooks?: MicroFrontendRuntimeHooks;
  /**
   * Formats each app instance's id. Default: `<appName>@<sequence>` (`example@1`). `bundle` is what the adapter's
   * `loadBundle` returned for the evaluation that defined the instance's container, so a host can add what its loader
   * knows (for example a deployment id); its type is what the adapter's `loadBundle` returns. Every id must be unique
   * in the runtime.
   */
  readonly formatInstanceId?: FormatInstanceId<TBundle>;
}

export interface MicroFrontendRuntimeHooks {
  /**
   * Runs once per remote container (bundle evaluation built with `containerInit()`), before its code runs.
   * Return a `shareScope` to give that container its own view of shared modules.
   */
  readonly beforeInitContainer?: BeforeInitContainerHook;
}

export function createMicroFrontendRuntime<TBundle extends MicroFrontendBundle = MicroFrontendBundle>(
  options: CreateMicroFrontendRuntimeOptions<TBundle>
): MicroFrontendRuntimeApi {
  // Every bundle the runtime passes to the formatter came from this adapter, so it is a TBundle.
  setInstanceIdFormat(options.formatInstanceId as FormatInstanceId | undefined);
  installContainerInit(options.hooks?.beforeInitContainer);
  installContainerDefinitions();
  return createMicroFrontendRuntimeWithDependencies({
    adapter: options.adapter,
    nativeRuntime: NativeGraniteMicroFrontendRuntime,
    onLifecycleEvent: options.onLifecycleEvent,
    onPreloadError: options.onPreloadError ?? (() => undefined),
    parseEvent: parseNativeRuntimeEvent,
    registry: microFrontendModuleRegistry,
    removePendingHostComponentRoutes,
  });
}
