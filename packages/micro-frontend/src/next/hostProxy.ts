import { extname } from 'node:path';
import { URL } from 'node:url';
import { codeFrameColumns } from '@babel/code-frame';
import { AnyMap, originalPositionFor, sourceContentFor } from '@jridgewell/trace-mapping';
import type { Plugin } from 'rollipop';
import { devRemoteScript } from './devRemote';
import { HostArtifacts, loadHostRuntime, type Platform } from './hostArtifacts';
import { routeStack } from './symbolicate';

export interface HostProxyOptions {
  host: string;
  sourceMap?: string;
  publicOrigin?: string;
}

function platformFrom(url: URL): Platform | undefined {
  const value = url.searchParams.get('platform');
  return value === 'android' || value === 'ios' ? value : undefined;
}

export function hostProxy(options: HostProxyOptions): Plugin {
  return {
    name: 'granite:prebuilt-host',
    configureServer(server) {
      const prelude = server.config.plugins?.find((plugin) => plugin.name === 'granite:micro-frontend:prelude');
      const name = prelude?.api?.appName;
      if (typeof name !== 'string' || !name) {
        throw new Error('devProxy requires microFrontend({ appName }) on the remote.');
      }
      const origin = new URL(options.publicOrigin ?? server.serverBaseUrl);
      const entry = new URL('/granite-remote.bundle', origin).href;
      const localOrigin = new URL(server.serverBaseUrl);
      localOrigin.hostname = 'localhost';
      const devToolsOrigins = new Set([origin.origin, localOrigin.origin, new URL(server.serverBaseUrl).origin]);
      const artifacts = new HostArtifacts(options.host, options.sourceMap);
      const hmr = loadHostRuntime(server.config.root);
      const instance = server.instance;
      console.info(`[dev] mode=mf | host=prebuilt | remote=${origin.origin}`);
      instance.addHook('preClose', async () => artifacts.close());
      instance.get('/index.bundle', async (request, reply) => {
        const platform = platformFrom(new URL(request.url, server.serverBaseUrl));
        if (!platform) {
          return reply.code(400).send('Expected ios or android platform');
        }
        const code = await artifacts.bundle(platform);
        // One generated line before the host, also accounted for in the map and stack frames.
        const bootstrap = hmr + '\n' + devRemoteScript(name, entry, JSON.stringify(platform));
        // A previously built host can contain its own loader. Restore the current selection after startup.
        let bundle =
          'var __graniteProxyLoader = (0,eval)(' +
          JSON.stringify(bootstrap + '\nglobalThis.__devRemoteLoader;') +
          ');\n' +
          code +
          '\n;if (typeof __DEV__ === "undefined" || !__DEV__) throw new Error("Expected a development host bundle.");' +
          '\nglobalThis.__devRemoteLoader = __graniteProxyLoader;\n';
        if (options.sourceMap) {
          const map = '/index.map?platform=' + platform;
          reply.header('SourceMap', map);
          bundle += '\n//# sourceMappingURL=' + map + '\n';
        }
        return reply.header('Cache-Control', 'no-store').type('application/javascript').send(bundle);
      });
      instance.get('/index.map', async (request, reply) => {
        const platform = platformFrom(new URL(request.url, server.serverBaseUrl));
        if (!platform) {
          return reply.code(400).send('Expected ios or android platform');
        }
        const map = await artifacts.sourceMap(platform);
        if (!map) {
          return reply.code(404).send();
        }
        return reply
          .header('Cache-Control', 'no-store')
          .header('Access-Control-Allow-Origin', 'devtools://devtools')
          .send({
            version: 3,
            sections: [{ offset: { line: 1, column: 0 }, map: JSON.parse(map.toString()) }],
          });
      });
      // Prefer local remote assets. A prebuilt host can refer to assets that exist only beside its artifact.
      instance.addHook('onSend', async (request, reply, payload) => {
        // Browser DevTools can open on a loopback alias of the advertised bundle origin.
        if (reply.getHeader('access-control-allow-origin') === 'devtools://devtools') {
          const vary = reply.getHeader('vary');
          reply.header('Vary', vary ? `${vary}, Origin` : 'Origin');
          const requestOrigin = request.headers.origin;
          if (requestOrigin && devToolsOrigins.has(requestOrigin)) {
            reply.header('Access-Control-Allow-Origin', requestOrigin);
          }
          return payload;
        }
        if (request.routeOptions.url !== '/assets/*' || ![404, 500].includes(reply.statusCode)) {
          return payload;
        }
        const url = new URL(request.url, server.serverBaseUrl);
        const platform = platformFrom(url);
        if (!platform) {
          return payload;
        }
        let bytes: Buffer;
        try {
          bytes = await artifacts.asset(url.pathname, platform);
        } catch {
          return payload;
        }
        const types: Record<string, string> = {
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.webp': 'image/webp',
          '.gif': 'image/gif',
          '.svg': 'image/svg+xml',
          '.ttf': 'font/ttf',
        };
        reply
          .code(200)
          .header('Content-Type', types[extname(url.pathname)] ?? 'application/octet-stream')
          .header('Content-Length', bytes.length);
        return bytes;
      });
      const hostPort = new URL(entry).port;
      routeStack(
        server,
        (url) => url.pathname === '/index.bundle' && url.port === hostPort,
        async ({ stack: frames }) => {
          let codeFrame = null;
          const maps = new Map<Platform, ReturnType<typeof AnyMap>>();
          for (const [index, frame] of frames.entries()) {
            const url = new URL(frame.file!);
            const platform = platformFrom(url);
            if (
              !options.sourceMap ||
              !platform ||
              !Number.isInteger(frame.lineNumber) ||
              frame.lineNumber! <= 1 ||
              !Number.isInteger(frame.column) ||
              frame.column! < 0
            ) {
              continue;
            }
            let map = maps.get(platform);
            if (!map) {
              const bytes = await artifacts.sourceMap(platform);
              if (!bytes) {
                continue;
              }
              map = AnyMap(bytes.toString());
              maps.set(platform, map);
            }
            const position = originalPositionFor(map, { line: frame.lineNumber! - 1, column: frame.column! });
            if (position.source != null) {
              if (!codeFrame && !frame.collapse && position.line != null && position.column != null) {
                const source = sourceContentFor(map, position.source);
                if (source != null) {
                  codeFrame = {
                    fileName: position.source,
                    location: { row: position.line, column: position.column },
                    content: codeFrameColumns(source, { start: { line: position.line, column: position.column + 1 } }),
                  };
                }
              }
              frames[index] = {
                ...frame,
                file: position.source,
                lineNumber: position.line,
                column: position.column,
                methodName: position.name ?? frame.methodName,
              };
            }
          }
          return { stack: frames, codeFrame };
        }
      );
    },
  };
}
