/** Injected before host startup. Native importLazy calls it without an app name in a single-service runtime. */
export function devRemoteScript(name: string, entry: string, platformExpression: string) {
  const url = new URL(entry);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) {
    throw new Error('The development remote entry must be an HTTP(S) URL without credentials or a fragment.');
  }
  return `
globalThis.__devRemoteLoader = Object.assign(async function loadDevRemote(options) {
  if (typeof __DEV__ === 'undefined' || !__DEV__) throw new Error('A development host bundle is required.');
  const url = new URL(${JSON.stringify(url.href)});
  url.searchParams.set('platform', ${platformExpression});
  url.searchParams.set('dev', 'true');
  url.searchParams.set('minify', 'false');
  const sourceUrl = url.toString();
  const response = await fetch(sourceUrl);
  if (!response.ok) throw new Error('Failed to load remote bundle (' + response.status + '): ' + sourceUrl);
  const code = await response.text();
  const defer = options?.defer === true;
  const previous = globalThis.__GRANITE_DEFERRED_EVAL__;
  let body;
  try {
    if (defer) globalThis.__GRANITE_DEFERRED_EVAL__ = true;
    if (globalThis.globalEvalWithSourceUrl) globalThis.globalEvalWithSourceUrl(code, sourceUrl);
    else (0, eval)(code + '\\n//# sourceURL=' + sourceUrl);
    if (defer) body = globalThis.__GRANITE_DEFERRED_EVAL__;
  } finally {
    if (defer) globalThis.__GRANITE_DEFERRED_EVAL__ = previous;
  }
  if (typeof body === 'function') body({ sourceUrl });
}, { appName: ${JSON.stringify(name)} });`;
}
