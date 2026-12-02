export type AppRequest = `${string}/${string}`;

export interface MicroFrontendBundleRequest {
  readonly appName: string;
}

export interface MicroFrontendBundle {
  /** An absolute local file path, or an Android `assets://` locator for a packaged bundle. */
  readonly filePath: string;
}

export interface MicroFrontendAppProps {
  readonly scheme: string;
}

/**
 * Loads app bundles for the runtime. `TBundle` is what the host's loader reports with each file (for example a
 * deployment id); `formatInstanceId` receives it with the same type.
 */
export interface MicroFrontendAdapter<TBundle extends MicroFrontendBundle = MicroFrontendBundle> {
  readonly loadBundle: (request: MicroFrontendBundleRequest) => Promise<TBundle>;
}

export type MicroFrontendRuntimeEvent =
  | {
      readonly name: 'preloadApp';
      readonly params: { readonly appName: string };
    }
  | {
      readonly name: 'openApp';
      readonly params: {
        readonly sessionId: string;
        readonly appName: string;
        readonly scheme: string;
        /** Whether the session is visible as it opens. iOS and older Android runtimes leave it out. */
        readonly isVisible?: boolean;
      };
    }
  | {
      readonly name: 'closeApp';
      readonly params: { readonly sessionId: string };
    }
  | {
      readonly name: 'sessionVisibilityChanged';
      readonly params: {
        readonly sessionId: string;
        readonly isVisible: boolean;
      };
    };

export type MicroFrontendSessionEvent = Exclude<MicroFrontendRuntimeEvent, { readonly name: 'preloadApp' }>;

export interface MicroFrontendRuntimeEventSubscription {
  readonly remove: () => void;
}

export interface MicroFrontendSessionState {
  readonly appName: string;
  readonly sessionId: string;
  readonly scheme: string;
  readonly isVisible: boolean;
}

export interface MicroFrontendLifecycleSession {
  readonly appName: string;
  readonly id: string;
}

export interface MicroFrontendLifecycleEvent {
  readonly phase: 'mounted' | 'unmounted';
  readonly session: MicroFrontendLifecycleSession;
  /** Active sessions across every app when the callback is emitted. */
  readonly activeSessions: readonly MicroFrontendLifecycleSession[];
}

export type MicroFrontendLifecycleCallback = (event: MicroFrontendLifecycleEvent) => void;

export interface MicroFrontendImportOptions {
  /**
   * The module comes from the app instance that belongs to this session (Granite `sessionId`): the one the session
   * took before, else one no session has used yet, else a new instance. An instance never goes to another session,
   * also after its session closed.
   */
  readonly sessionId?: string;
}

export interface MicroFrontendRuntimeApi {
  readonly evaluateScript: (filePath: string) => Promise<void>;
  readonly preloadApp: (appName: string) => Promise<void>;
  /** The module `request` names. Without `options.sessionId`: the app's first instance. */
  readonly importApp: <TModule>(request: AppRequest, options?: MicroFrontendImportOptions) => Promise<TModule>;
  /** Read the current snapshot without starting event delivery. */
  readonly getSessions: () => readonly MicroFrontendSessionState[];
  /** Subscribe to changes and start native delivery if needed; read getSessions() for the initial snapshot. */
  readonly onSessionsChanged: (
    listener: (sessions: readonly MicroFrontendSessionState[]) => void
  ) => MicroFrontendRuntimeEventSubscription;
  readonly onEvent: (listener: (event: MicroFrontendSessionEvent) => void) => MicroFrontendRuntimeEventSubscription;
}
