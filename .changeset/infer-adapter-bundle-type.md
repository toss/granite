---
'@granite-js/micro-frontend': patch
---

`formatInstanceId` now receives the bundle type the adapter's `loadBundle` returns. `MicroFrontendAdapter`, `MicroFrontendInstanceIdInfo`, `FormatInstanceId` and `CreateMicroFrontendRuntimeOptions` take that type as a parameter (default `MicroFrontendBundle`), and `createMicroFrontendRuntime` infers it from `adapter`, so a host reads its own fields (for example a deployment id) without a cast.
