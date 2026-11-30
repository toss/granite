---
'@granite-js/micro-frontend': minor
---

`openApp` can carry the visibility a session starts with. On Android, pass it to `GraniteMicroFrontendSessionRegistration.openApp(appName, scheme, isVisible)`, so a session that is already on screen renders as visible from its first render instead of starting hidden until `sessionVisibilityChanged` arrives. It defaults to `false`, and the events `setVisible` emits are still sent, so bundles and native runtimes that do not know the field behave as before.
