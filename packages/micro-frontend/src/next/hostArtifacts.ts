import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import ora from 'ora';

export type Platform = 'ios' | 'android';

export function loadHostRuntime(root: string) {
  const remoteRequire = createRequire(join(root, 'package.json'));
  const rollipopRequire = createRequire(remoteRequire.resolve('rollipop/package.json'));
  // Rollipop's runtime implementation extends Rolldown's public client DevRuntime.
  // Read both client artifacts only: importing the compiler/starting a build is unnecessary.
  const base = readFileSync(rollipopRequire.resolve('@rollipop/rolldown/experimental/runtime'), 'utf8');
  const runtime = readFileSync(remoteRequire.resolve('rollipop/hmr-runtime'), 'utf8');
  const script = base.replace(/^export\s*\{[^}]+\};?\s*$/gm, '');
  if (script === base) {
    throw new Error('Unsupported Rollipop HMR runtime format.');
  }
  return `(function () {\n${script}\n${runtime}\n})();`;
}

export class HostArtifacts {
  private readonly inFlight = new Map<string, Promise<Buffer>>();
  private readonly abort = new AbortController();

  constructor(
    readonly bundleUrl: string,
    readonly sourceMapUrl?: string,
    private readonly timeoutMs = 30_000,
    private readonly maxBytes = 128 * 1024 * 1024
  ) {
    this.url(bundleUrl, 'ios');
    if (sourceMapUrl) {
      this.url(sourceMapUrl, 'ios');
    }
  }

  close() {
    this.abort.abort();
    this.inFlight.clear();
  }

  url(template: string, platform: Platform) {
    const url = new URL(template.replaceAll('[platform]', platform));
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) {
      throw new Error('Host artifacts must use HTTP(S) URLs without credentials or fragments.');
    }
    return url;
  }

  async bundle(platform: Platform) {
    const url = this.url(this.bundleUrl, platform);
    const label = `prebuilt host bundle (${platform})`;
    const spinner = this.inFlight.has(url.href)
      ? undefined
      : ora({ text: `Fetching ${label}…`, discardStdin: false }).start();
    try {
      const code = decodeBundle(await this.download(url));
      spinner?.succeed(`Fetched ${label}`);
      return code;
    } catch (error) {
      spinner?.fail(`Failed to fetch ${label}`);
      throw error;
    }
  }

  async sourceMap(platform: Platform) {
    if (!this.sourceMapUrl) {
      return undefined;
    }
    return this.download(this.url(this.sourceMapUrl, platform));
  }

  async asset(pathname: string, platform: Platform) {
    if (
      !pathname.startsWith('/assets/') ||
      pathname.includes('\\') ||
      pathname.split('/').some((part) => part === '..' || part === '.')
    ) {
      throw new Error('Invalid asset path.');
    }
    const base = new URL('.', this.url(this.bundleUrl, platform));
    // Rollipop emits opaque directory names containing literal %2F. Encode each segment,
    // never reinterpret those names as filesystem traversal or upstream path separators.
    const target = new URL(pathname.slice(1).split('/').map(encodeURIComponent).join('/'), base);
    if (target.origin !== base.origin || !target.pathname.startsWith(`${base.pathname}assets/`)) {
      throw new Error('Asset URL must stay in the configured host artifact directory.');
    }
    return this.download(target);
  }

  private download(url: URL) {
    const key = url.href;
    const existing = this.inFlight.get(key);
    if (existing) {
      return existing;
    }
    const pending = this.fetchBytes(url).finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, pending);
    return pending;
  }

  private async fetchBytes(url: URL) {
    // Request URLs never select an upstream. Redirects are disabled so the configured origin remains authoritative.
    const controller = new AbortController();
    const cancel = () => controller.abort();
    if (this.abort.signal.aborted) {
      throw new Error('Host proxy closed.');
    }
    this.abort.signal.addEventListener('abort', cancel);
    const timer = setTimeout(cancel, this.timeoutMs);
    try {
      const response = await fetch(url, { redirect: 'error', signal: controller.signal });
      if (!response.ok) {
        throw new Error(`Host artifact returned HTTP ${response.status}.`);
      }
      if (Number(response.headers.get('content-length')) > this.maxBytes) {
        throw new Error('Host artifact exceeds the size limit.');
      }
      const chunks: Buffer[] = [];
      let size = 0;
      if (!response.body) {
        throw new Error('Host artifact response has no body.');
      }
      const reader = response.body.getReader();
      while (true) {
        const { value: chunk, done } = await reader.read();
        if (done) {
          break;
        }
        size += chunk.byteLength;
        if (size > this.maxBytes) {
          throw new Error('Host artifact exceeds the size limit.');
        }
        chunks.push(Buffer.from(chunk));
      }
      return Buffer.concat(chunks);
    } finally {
      clearTimeout(timer);
      this.abort.signal.removeEventListener('abort', cancel);
      controller.abort();
    }
  }
}

function decodeBundle(bytes: Buffer): string {
  let code: string;
  try {
    code = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('Host bundle must be JavaScript text, not Hermes bytecode or binary data.');
  }
  if (!code.trim() || /^\s*</.test(code) || code.includes('\0')) {
    throw new Error('Host bundle is empty or is not JavaScript text.');
  }
  return code;
}
