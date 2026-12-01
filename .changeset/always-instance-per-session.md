---
'@granite-js/micro-frontend': patch
---

Every session now gets its own app instance, and a container names the session it is bound to with `getSessionId()`.

- The `instancePerSession` option of `createMicroFrontendRuntime` is removed: `importApp(request, { sessionId })` always returns the module from the instance bound to that session, and a native preload always leaves one instance no session has used yet. An import without `sessionId` still gets the app's first instance.
- `MicroFrontendContainer.owner()` is renamed to `MicroFrontendContainer.getSessionId()`: the `sessionId` of the session this instance (`instanceId`) is bound to, or undefined while no session has taken it.
