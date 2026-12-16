# @granite-js/micro-frontend

## 3.3.0

### Minor Changes

- 127a2ac: Granite now releases a closed session's container references from the instance registry and no longer retains the last imported module in the import queue.

  Remotes can use `__GRANITE_MICRO_FRONTEND__.dispose(callback)` to clean up resources when their own container closes, even while another session of the same app stays open. The new `MicroFrontendContainerRuntime` type describes this binding. Existing app-level cleanup still runs when the last session closes.

- 426d016: support local remote development with prebuilt hosts

### Patch Changes

- @granite-js/utils@3.3.0

## 3.2.2

### Patch Changes

- ace6ea1: `formatInstanceId` now receives the bundle type the adapter's `loadBundle` returns. `MicroFrontendAdapter`, `MicroFrontendInstanceIdInfo`, `FormatInstanceId` and `CreateMicroFrontendRuntimeOptions` take that type as a parameter (default `MicroFrontendBundle`), and `createMicroFrontendRuntime` infers it from `adapter`, so a host reads its own fields (for example a deployment id) without a cast.
  - @granite-js/utils@3.2.2

## 3.2.1

### Patch Changes

- 7825d20: Every session now gets its own app instance, and a container names the session it is bound to with `getSessionId()`.
  - The `instancePerSession` option of `createMicroFrontendRuntime` is removed: `importApp(request, { sessionId })` always returns the module from the instance bound to that session, and a native preload always leaves one instance no session has used yet. An import without `sessionId` still gets the app's first instance.
  - `MicroFrontendContainer.owner()` is renamed to `MicroFrontendContainer.getSessionId()`: the `sessionId` of the session this instance (`instanceId`) is bound to, or undefined while no session has taken it.
  - @granite-js/utils@3.2.1

## 3.2.0

### Minor Changes

- fa8737f: `openApp` can carry the visibility a session starts with. On Android, pass it to `GraniteMicroFrontendSessionRegistration.openApp(appName, scheme, isVisible)`, so a session that is already on screen renders as visible from its first render instead of starting hidden until `sessionVisibilityChanged` arrives. It defaults to `false`, and the events `setVisible` emits are still sent, so bundles and native runtimes that do not know the field behave as before.

### Patch Changes

- @granite-js/utils@3.2.0

## 3.1.0

### Minor Changes

- 3a72a08: Add container initialization for remote bundles (like Module Federation's `beforeInitContainer`).
  - `microFrontend()` (Rollipop) always initializes remote bundles (bundles with `exposes`) as containers: it defers the bundle's evaluation. The native evaluator (Android and iOS) then calls the bundle with an evaluation argument `{ sourceUrl }`.
  - Every app instance (a copy of an app's modules: the bundle's first evaluation, or an instance made from its container definition without loading the bundle again) has an `instanceId` `<appName>@<n>`, numbered per app by the JavaScript runtime: `shopping@1`, `shopping@2`, and so on. `createMicroFrontendRuntime({ formatInstanceId })` formats them instead, with what the adapter's `loadBundle` returned for the defining evaluation (for example a deployment id). When the formatter throws or returns an empty or already issued id, the instance gets the default id, so a formatter never stops an app from opening.
  - `createMicroFrontendRuntime({ instancePerSession })`: each session gets its own app instance. `runtime.importApp(request, { sessionId })` returns the module from the instance that belongs to that session: the one it took before, else one no session has used yet, else a new instance. A native preload leaves one instance no session has used yet. An instance never goes to another session, also after its session closed. `container.owner()` in `beforeInitContainer` reads the session an instance belongs to.
  - `createMicroFrontendRuntime({ hooks: { beforeInitContainer } })`: runs once per container before its code runs. It may return a `shareScope` so that this container gets its own view of shared modules. Shared-module stubs read the container's share scope when one is present.

  Compatibility: without the native deferred evaluator, or without the hook, bundles run immediately with the host's shared modules exactly as before. Both Android and iOS native evaluators pass the evaluation argument.

### Patch Changes

- @granite-js/utils@3.1.0

## 3.0.9

### Patch Changes

- e9f5937: Add `PortalInitialContentMarker.isMarker(view)` on Android. It tells whether a view is the native view that the JS `PortalInitialContentView` component renders, so a host that walks a Portal view tree to find the content a session drew can skip these markers without checking the native view class.
  - @granite-js/utils@3.0.9

## 3.0.8

### Patch Changes

- bfeb893: Check the shared modules a remote bundle uses before the bundle runs. The Rollipop plugin now adds an `intro` that throws `Shared module <name> is not registered` when the host has not registered a shared module that the bundle imports. Before, this error was thrown only when the module's facade was first required, so a remote that defers imports until their first use failed partway through rendering instead of while loading.
- bfeb893: Add `shared[name].lazy` for host shared modules. With `eager: true, lazy: true` the host registers the module at startup but evaluates it on the first `get()`, so packages no remote uses yet don't run while the host bundle starts.

  With Rollipop, a lazy ESM package is registered through named imports read by getters instead of `require()`, so it keeps the same tree-shaking as an eager registration. The package is still evaluated on the first `get()`.
  - @granite-js/utils@3.0.8

## 3.0.7

### Patch Changes

- @granite-js/utils@3.0.7

## 3.0.6

### Patch Changes

- 2ca3262: Add `measuresPortalsInRootView` to `PortalReactRootView`, off by default. A portal from a detached controller surface is positioned with its host's window offset, which `measureInWindow` needs but which also moves Pressability's press region above the host, so releases near a pressable's bottom edge are cancelled. When the option is on, such portals are positioned relative to the root view and their press regions stay on the host; the host app then sets the controller surface's viewport offset so `measureInWindow` stays window-relative, as the portal example's `ControllerSurfaceViewport` does. Without the option nothing changes.
  - @granite-js/utils@3.0.6

## 3.0.5

### Patch Changes

- @granite-js/utils@3.0.5

## 3.0.4

### Patch Changes

- e44f98c: Add a session-scoped initial-content View that declares content for Fabric mount-completion observation without observation-specific props. Android and iOS Portal hosts can observe its native mount completion and destination attachment and apply their own first-draw policy.

  Mount acknowledgment requires Bridgeless Fabric, a native rebuild containing the new component, and matching JavaScript. Older binaries without the component render a plain View without acknowledgment; they must not wait for this signal. Bridge-enabled iOS Fabric also uses this render-only fallback because its Paper UIManager cannot discover the Fabric-only component.

- e44f98c: Preserve pending completion per native session and support explicit session IDs when reading or hiding pending UI. Release state when sessions close while retaining legacy single-screen behavior.

  After a native session opens, string arguments to `hidePendingHostComponent` are session IDs; unknown or closed IDs are ignored. Wrap string-valued callbacks with `() => hidePendingHostComponent()` or pass the originating session ID explicitly. Hosts that never track native sessions retain legacy callback behavior, including string results. This pending-state change is JavaScript-only and does not require the new native initial-content component.
  - @granite-js/utils@3.0.4

## 3.0.3

### Patch Changes

- @granite-js/utils@3.0.3

## 3.0.2

### Patch Changes

- @granite-js/utils@3.0.2

## 3.0.1

### Patch Changes

- @granite-js/utils@3.0.1

## 3.0.0

### Patch Changes

- 586459d: Fix shared module compatibility with legacy consumers.
  - @granite-js/utils@3.0.0

## 2.5.5

### Patch Changes

- @granite-js/utils@2.5.5

## 2.5.4

### Patch Changes

- 271ef06: Put a detached portal source in the same measurement space React Native uses on Android.

  A controller surface that is not attached to a window cannot read its own position, so the portal
  offset was taken from the host origin and came out as zero. Fabric applies that offset as the
  portal's transform, and that transform is what `measureInWindow` reports — the rendered position
  comes from the host and never depended on it. The result was that a teleported subtree reported raw
  screen coordinates while an ordinary window-attached surface reported coordinates relative to the
  window's visible content area, the two disagreeing by the system bars inset. Anything consuming those
  coordinates natively — an app bridge that draws at a measured rect, for one — landed a status bar
  height off.

  The detached branch now asks `RootViewUtil.getViewportOffset` about the host instead of deriving the
  offset itself. That is the same call React Native makes to place a surface root, so the two stay in
  one space without this package restating the rule. It also keeps them together as that function
  changes: through 0.85 it subtracts the visible display frame, while 0.86 subtracts `WindowInsetsCompat`
  status bar and cutout insets and skips the subtraction entirely under edge-to-edge.

  Rendering and touch are unaffected. The teleported children are parented by the host, so they draw
  where the host puts them, and the touch path that dispatches to them does not follow this offset.
  - @granite-js/utils@2.5.4

## 2.5.3

### Patch Changes

- @granite-js/utils@2.5.3

## 2.5.2

### Patch Changes

- @granite-js/utils@2.5.2

## 2.5.1

### Patch Changes

- @granite-js/utils@2.5.1

## 2.5.0

### Patch Changes

- @granite-js/utils@2.5.0

## 2.4.0

### Minor Changes

- d1f3f02: Add `getSessions()` and `onSessionsChanged()` for observing ordered session snapshots outside React. Snapshots include session identity, app name, scheme, and native presentation visibility, and update as native events arrive without waiting for React commits or app disposal.

  Keep session tracking active between consumer subscriptions and let `useMicroFrontendSessions()` read the same runtime-owned state, including sessions opened before it mounts. Existing lifecycle callbacks retain their commit and disposal timing.

### Patch Changes

- 9c09be7: Prevent iOS Portal hosts from dispatching duplicate Fabric touch events when another React Native root owns the touched view. Preserve touch handling for plain hosted content and nested Portal hosts.
- d0a4bf4: Mount teleported iOS Portal content under an `RCTRootComponentView` anchor so react-native-screens treats hosted screens as root-mounted and stops attaching a second `RCTSurfaceTouchHandler` per screen. Hosted content now gets a single touch handler and container-relative page coordinates, like content under a regular React Native root.
  - @granite-js/utils@2.4.0

## 2.3.2

### Patch Changes

- f92bbc7: Register pending host components with the configured app scheme so route evaluation works before an initial URL is available and does not inherit another app's scheme.
  - @granite-js/utils@2.3.2

## 2.3.1

### Patch Changes

- 56a5ce8: Support evaluating Android bundles packaged under `assets://` locators.
  - @granite-js/utils@2.3.1

## 2.3.0

### Minor Changes

- 6a8eae2: Expose each evaluated app container's source URL through `AppContainer.runtime.sourceURL`, resolve the current container with `getAppName()`, and exact-match externally captured source URLs with `findAppNameBySourceURL()`.

### Patch Changes

- @granite-js/utils@2.3.0

## 2.2.0

### Minor Changes

- 2513bd8: Allow hosts to observe committed micro-frontend session mount and unmount transitions through an `onLifecycleEvent` runtime option with session metadata and an active-session snapshot.

### Patch Changes

- @granite-js/utils@2.2.0

## 2.1.1

### Patch Changes

- 4f7aad6: Reuse host native component registrations when remote bundles evaluate matching native wrappers.
  - @granite-js/utils@2.1.1

## 2.1.0

### Minor Changes

- 0d72b4d: Run retained remote app dispose callbacks when its last session closes without discarding its evaluated container.

### Patch Changes

- 975c8cf: Document the canonical cross-version micro-frontend registry contract.
  - @granite-js/utils@2.1.0

## 2.0.2

### Patch Changes

- e6a9c16: fix(micro-frontend): detect iOS JSI runtime without sending respondsToSelector: through RCTBridgeProxy
  - @granite-js/plugin-core@2.0.2
  - @granite-js/react-native@2.0.2
  - @granite-js/utils@2.0.2

## 2.0.1

### Patch Changes

- c0440e5: Republish the micro-frontend package with normalized internal dependency versions.
  - @granite-js/plugin-core@2.0.1
  - @granite-js/react-native@2.0.1
  - @granite-js/utils@2.0.1

## 2.0.0

### Patch Changes

- 864fa2a: Add the Granite micro-frontend runtime, TurboModule contract, native session host integration, Portal primitives, and build plugin.
- 864fa2a: Forward shared module exports lazily so unused host getters are not evaluated during bundle loading.
- 864fa2a: Route session visibility through Granite's existing visibility provider and expose native session lifecycle as React state so remote apps can continue using `useVisibility()`.
- Updated dependencies [864fa2a]
- Updated dependencies [864fa2a]
  - @granite-js/react-native@2.0.0
  - @granite-js/plugin-core@2.0.0
  - @granite-js/utils@2.0.0
