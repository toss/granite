import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { createContext, runInContext } from 'node:vm';
import { createDevServer, flattenPluginOption, getDefaultConfig } from 'rollipop';
import { describe, expect, it, vi } from 'vitest';
import { devRemoteScript } from './devRemote';
import { HostArtifacts } from './hostArtifacts';
import { devProxy, microFrontend } from './index';

describe('devProxy', () => {
  it('serves a host JS and external map on the remote server and preserves unmapped frames', async () => {
    const requests: string[] = [];
    const origin = createServer((req, res) => {
      requests.push(req.url!);
      if (req.url?.endsWith('.js.map')) {
        res.end(
          JSON.stringify({
            version: 3,
            sources: ['host.ts'],
            sourcesContent: ['startHost();'],
            names: [],
            mappings: 'AAAA',
          })
        );
      } else {
        res.end('var __DEV__ = true; globalThis.__devRemoteLoader = () => { throw Error("baked entry") };');
      }
    });
    await new Promise<void>((resolve) => origin.listen(0, '127.0.0.1', resolve));
    const address = origin.address();
    if (!address || typeof address === 'string') {
      throw new Error('Expected TCP address');
    }
    const base = 'http://127.0.0.1:' + address.port;
    const prepareShell = mockDebuggerLauncher();
    let server: Awaited<ReturnType<typeof createDevServer>> | undefined;
    try {
      const root = fileURLToPath(new URL('../..', import.meta.url));
      const defaults = await getDefaultConfig(root, 'development');
      const plugins = await flattenPluginOption([
        microFrontend({ appName: 'shopping' }),
        devProxy({
          host: base + '/[platform]/shared/index.[platform].js',
          sourceMap: base + '/[platform]/shared/index.[platform].js.map',
          publicOrigin: 'http://localhost:8081',
        }),
      ]);
      server = await createDevServer({ ...defaults, configFile: '', plugins }, { port: 0 });
      const bundle = await server.instance.inject('/index.bundle?platform=ios');
      expect(bundle.statusCode).toBe(200);
      expect(bundle.headers.sourcemap).toBe('/index.map?platform=ios');
      const context = createContext({ console, process: { env: {} }, URL });
      runInContext(bundle.body, context);
      expect(context.__devRemoteLoader.appName).toBe('shopping');
      const map = await server.instance.inject('/index.map?platform=ios');
      expect(map.json().sections[0].offset).toEqual({ line: 1, column: 0 });
      expect((await server.instance.inject('/index.bundle?platform=android')).statusCode).toBe(200);
      expect((await server.instance.inject('/index.map?platform=android')).statusCode).toBe(200);
      expect(requests).toEqual([
        '/ios/shared/index.ios.js',
        '/ios/shared/index.ios.js.map',
        '/android/shared/index.android.js',
        '/android/shared/index.android.js.map',
      ]);
      for (const origin of ['http://localhost:8081', 'http://localhost:9999']) {
        const response = await server.instance.inject({ url: '/index.map?platform=ios', headers: { origin } });
        expect(response.statusCode).toBe(200);
        expect(response.headers['access-control-allow-origin']).toBe(
          origin === 'http://localhost:8081' ? origin : 'devtools://devtools'
        );
      }
      const file = 'http://localhost:8081/index.bundle?platform=ios';
      const stack = [{ file, lineNumber: 1, column: 0 }, { file: 'native' }, { file, lineNumber: 2, column: 0 }];
      const result = await server.instance.inject({ method: 'POST', url: '/symbolicate', payload: { stack } });
      expect(result.json().codeFrame).toMatchObject({
        fileName: 'host.ts',
        content: expect.stringContaining('startHost();'),
        location: { row: 1, column: 0 },
      });
      expect(result.json().stack).toMatchObject([stack[0], stack[1], { file: 'host.ts', lineNumber: 1 }]);
    } finally {
      await server?.instance.close();
      prepareShell.mockRestore();
      await new Promise<void>((resolve, reject) => origin.close((error) => (error ? reject(error) : resolve())));
    }
  });

  it('routes workspace bundle and HMR frames to the configured remote and preserves stack order', async () => {
    const requests: unknown[] = [];
    const codeFrame = { fileName: 'PurchaseButton.tsx', content: 'return button;', location: { row: 46, column: 2 } };
    const remote = createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) {
        chunks.push(chunk);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString());
      requests.push({ path: req.url, ...body });
      res.setHeader('content-type', 'application/json');
      res.end(
        JSON.stringify({
          stack: body.stack.map(() => ({ file: codeFrame.fileName, lineNumber: 46, column: 2 })),
          codeFrame,
        })
      );
    });
    await new Promise<void>((resolve) => remote.listen(0, '127.0.0.1', resolve));
    const address = remote.address();
    if (!address || typeof address === 'string') {
      throw new Error('Expected TCP address');
    }
    const base = 'http://127.0.0.1:' + address.port;
    const prepareShell = mockDebuggerLauncher();
    let server: Awaited<ReturnType<typeof createDevServer>> | undefined;
    try {
      const root = fileURLToPath(new URL('../..', import.meta.url));
      const defaults = await getDefaultConfig(root, 'development');
      const plugins = await flattenPluginOption([
        devProxy({ remote: { name: 'shopping', entry: base + '/index.bundle' } }),
      ]);
      server = await createDevServer({ ...defaults, configFile: '', plugins }, { port: 0 });
      const remoteFrame = { file: base + '/index.bundle?platform=ios', lineNumber: 200, column: 0 };
      const patch = { ...remoteFrame, file: 'http://localhost:' + address.port + '/hot/0123/hmr_patch_1.js' };
      const native = { file: 'native' };
      const extraData = { reason: 'LogBox' };
      const post = (stack: unknown[]) =>
        server!.instance.inject({ method: 'POST', url: '/symbolicate', payload: { stack, extraData } });
      const mixed = (await post([native, patch, native, remoteFrame])).json();
      expect(mixed.stack.map((frame: { file: string }) => frame.file)).toEqual([
        'native',
        'PurchaseButton.tsx',
        'native',
        'PurchaseButton.tsx',
      ]);
      expect(mixed.codeFrame).toEqual(codeFrame);
      expect((await post([remoteFrame])).json().codeFrame).toEqual(codeFrame);
      expect((await post([native])).json().stack[0].file).toBe('native');
      expect(requests).toEqual([
        { path: '/symbolicate', stack: [patch, remoteFrame], extraData },
        { path: '/symbolicate', stack: [remoteFrame], extraData },
      ]);
    } finally {
      await server?.instance.close();
      prepareShell.mockRestore();
      await new Promise<void>((resolve) => remote.close(() => resolve()));
    }
  });

  it.each([true, false])('evaluates the selected remote (deferred=%s) with its external source URL', async (defer) => {
    const source = `if (globalThis.__GRANITE_DEFERRED_EVAL__ === true) {
      globalThis.__GRANITE_DEFERRED_EVAL__ = ({ sourceUrl }) => { globalThis.result = sourceUrl; };
    } else { globalThis.result = 'eager'; }`;
    const fetch = vi.fn(async () => new Response(source));
    const context = createContext({ __DEV__: true, URL, fetch });
    runInContext(devRemoteScript('shopping', 'http://localhost:8081/granite-remote.bundle', "'ios'"), context);
    expect(context.__devRemoteLoader.appName).toBe('shopping');
    await context.__devRemoteLoader({ defer });
    const url = 'http://localhost:8081/granite-remote.bundle?platform=ios&dev=true&minify=false';
    expect(fetch).toHaveBeenCalledWith(url);
    expect(context.result).toBe(defer ? url : 'eager');
    expect(context.__GRANITE_DEFERRED_EVAL__).toBeUndefined();
  });

  it('propagates failed evaluations, restores the deferred flag and allows retry', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('throw new Error("remote failed")'))
      .mockResolvedValueOnce(new Response('globalThis.loaded = true;'));
    const context = createContext({ __DEV__: true, URL, fetch });
    runInContext(devRemoteScript('shopping', 'http://localhost:8082/index.bundle', "'android'"), context);
    await expect(context.__devRemoteLoader({ defer: true })).rejects.toThrow('remote failed');
    expect(context.__GRANITE_DEFERRED_EVAL__).toBeUndefined();
    await context.__devRemoteLoader({ defer: true });
    expect(context.loaded).toBe(true);
    context.__DEV__ = false;
    await expect(context.__devRemoteLoader()).rejects.toThrow('development host');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('coalesces platform downloads, retries failures and rejects redirects and binary input', async () => {
    const hits: string[] = [];
    let available = false;
    const origin = createServer((req, res) => {
      hits.push(req.url!);
      if (req.url === '/redirect') {
        res.writeHead(302, { Location: '/ios.js' }).end();
      } else if (req.url === '/binary') {
        res.end(Buffer.from([0xff]));
      } else if (!available) {
        res.writeHead(503).end();
      } else {
        res.end(req.url);
      }
    });
    await new Promise<void>((resolve) => origin.listen(0, '127.0.0.1', resolve));
    const address = origin.address();
    if (!address || typeof address === 'string') {
      throw new Error('Expected TCP address');
    }
    const base = 'http://127.0.0.1:' + address.port;
    const files = new HostArtifacts(base + '/[platform].js', base + '/[platform].map');
    try {
      await expect(files.bundle('ios')).rejects.toThrow('503');
      available = true;
      await Promise.all([files.bundle('ios'), files.bundle('ios')]);
      expect(hits).toEqual(['/ios.js', '/ios.js']);
      expect((await files.sourceMap('android'))?.toString()).toBe('/android.map');
      await expect(new HostArtifacts(base + '/redirect').bundle('ios')).rejects.toThrow();
      await expect(new HostArtifacts(base + '/binary').bundle('ios')).rejects.toThrow('JavaScript text');
      await expect(files.asset('/assets/../private', 'ios')).rejects.toThrow('Invalid asset path');
      // A full reload issues a new bundle request, including when triggered over WebSocket.
      await files.bundle('ios');
      expect(hits.filter((hit) => hit === '/ios.js')).toHaveLength(3);
    } finally {
      files.close();
      await new Promise<void>((resolve, reject) => origin.close((error) => (error ? reject(error) : resolve())));
    }
  });
});

function mockDebuggerLauncher() {
  // React Native's CJS middleware requires a mock launcher when starting a dev server in tests.
  const require = createRequire(createRequire(import.meta.url).resolve('rollipop/package.json'));
  const launcher = require(
    join(dirname(require.resolve('@react-native/dev-middleware')), 'utils/DefaultToolLauncher.js')
  ).default;
  return vi.spyOn(launcher, 'prepareDebuggerShell').mockResolvedValue({ code: 'not_implemented' });
}
