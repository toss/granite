---
'@granite-js/micro-frontend': patch
---

Every session now gets its own app instance. The `instancePerSession` option of `createMicroFrontendRuntime` is removed: `importApp(request, { sessionId })` always returns the module from the instance that belongs to that session, and a native preload always leaves one instance no session has used yet. An import without `sessionId` still gets the app's first instance.
