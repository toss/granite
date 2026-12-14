---
'@granite-js/naver-map': patch
---

Apply `compass`, `scaleBar` and `zoomControl` set to `false` on the first render on iOS (New Architecture). The spec now declares these props with a default of `true`, matching the Naver Map SDK, so the Fabric view no longer skips a first-render `false` as unchanged and leaves the controls visible. Omitting the props still shows the controls.
