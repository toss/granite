---
'@granite-js/micro-frontend': minor
---

Granite now releases a closed session's container references from the instance registry and no longer retains the last imported module in the import queue.

Remotes can use `__GRANITE_MICRO_FRONTEND__.dispose(callback)` to clean up resources when their own container closes, even while another session of the same app stays open. The new `MicroFrontendContainerRuntime` type describes this binding. Existing app-level cleanup still runs when the last session closes.
