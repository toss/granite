import { URL } from 'node:url';
import type { createDevServer } from 'rollipop';

type Server = Awaited<ReturnType<typeof createDevServer>>;
type Frame = { file?: string; lineNumber?: number; column?: number; methodName?: string; collapse?: boolean };
type CodeFrame = { content: string; fileName: string; location: { row: number; column: number } | null };
type Result = { stack: Frame[]; codeFrame: CodeFrame | null };
type RequestBody = { stack: Frame[]; extraData?: unknown };

function sourceOrigin(url: URL) {
  // React Native can report the same loopback server with different hostnames after an HMR update.
  return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    ? url.protocol + '//localhost:' + url.port
    : url.origin;
}

export function routeRemoteStack(server: Server, entry: URL) {
  const endpoint = new URL('/symbolicate', entry);
  const origin = sourceOrigin(entry);
  if (origin === sourceOrigin(new URL(server.serverBaseUrl))) {
    return;
  }
  routeStack(
    server,
    (url) => sourceOrigin(url) === origin,
    async (body) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 30_000);
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
          redirect: 'error',
          signal: controller.signal,
        });
        if (!response.ok) {
          throw new Error(`Remote symbolication failed with HTTP ${response.status}`);
        }
        return (await response.json()) as Result;
      } finally {
        clearTimeout(timer);
      }
    }
  );
}

// Rollipop resolves frames against this server's bundler pool. Give it only the frames it owns.
export function routeStack(
  server: Server,
  isExternal: (url: URL) => boolean,
  resolveExternal: (body: RequestBody) => Promise<Result>
) {
  const pending = new WeakMap<object, { frames: Frame[]; localIndices: number[]; codeFrame: CodeFrame | null }>();
  server.instance.addHook('preHandler', async (request, reply) => {
    if (request.routeOptions.url !== '/symbolicate') {
      return;
    }
    const body = request.body as RequestBody;
    const externalIndices: number[] = [];
    const localIndices: number[] = [];
    body.stack.forEach((frame, index) => {
      const external = frame?.file && URL.canParse(frame.file) && isExternal(new URL(frame.file));
      (external ? externalIndices : localIndices).push(index);
    });
    if (!externalIndices.length) {
      return;
    }
    const result = await resolveExternal({ ...body, stack: externalIndices.map((i) => body.stack[i]!) });
    if (!Array.isArray(result.stack) || result.stack.length !== externalIndices.length) {
      throw new Error('Symbolication returned a different number of frames');
    }
    if (!localIndices.length) {
      return reply.send(result);
    }
    const frames = body.stack.slice();
    externalIndices.forEach((i, j) => {
      frames[i] = result.stack[j]!;
    });
    body.stack = localIndices.map((i) => frames[i]!);
    pending.set(request, { frames, localIndices, codeFrame: result.codeFrame });
  });
  server.instance.addHook('preSerialization', async (request, _reply, payload) => {
    const part = pending.get(request);
    const local = payload as Result | null;
    if (!part || !Array.isArray(local?.stack)) {
      return payload;
    }
    part.localIndices.forEach((i, j) => {
      part.frames[i] = local.stack[j]!;
    });
    // Show the excerpt for the first matching frame in the original stack order.
    const candidates = [local.codeFrame, part.codeFrame];
    for (const frame of part.frames) {
      const codeFrame = candidates.find(
        (c) =>
          c && c.fileName === frame.file && c.location?.row === frame.lineNumber && c.location?.column === frame.column
      );
      if (codeFrame) {
        return { ...local, stack: part.frames, codeFrame };
      }
    }
    return { ...local, stack: part.frames, codeFrame: local.codeFrame ?? part.codeFrame };
  });
}
