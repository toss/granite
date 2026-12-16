import * as path from 'node:path';
import type { Plugin, PluginOption } from 'rollipop';
import { code, exactRegex, id, include, prefixRegex } from 'rollipop/filter';
import { getNamespaceExportNames } from './exportNames';
import type { MicroFrontendPluginOptions } from './types';
import { transformDisposeOwnership } from '../plugin-utils/disposeTransform';
import { intoShared } from '../plugin-utils/intoShared';
import { getPreludeConfig } from '../plugin-utils/prelude';
import type { SharedConfig } from '../runtime/registry';

const PRELUDE = '\0granite:micro-frontend';
const preludeFilter = [include(id(exactRegex(PRELUDE)))];
const SHARED = '\0granite:shared:';

export function microFrontend(options: MicroFrontendPluginOptions): PluginOption {
  const shared = intoShared(options.shared);
  const external = Object.entries(shared ?? {})
    .filter(([, value]) => value.eager !== true)
    .map(([name]) => name);
  // Remote bundles (they expose modules) always initialize as a container; the host bundle does not.
  // Without native deferred evaluation or a host hook, a container runs exactly as before.
  const isContainer = Object.keys(options.exposes ?? {}).length > 0;
  return [
    prelude(options, shared),
    external.length > 0 && sharedModules(external),
    dispose(options.appName),
    isContainer && containerInit(options.appName),
  ];
}

function prelude(options: MicroFrontendPluginOptions, shared: SharedConfig | undefined): Plugin {
  let preludeOptions: Parameters<typeof getPreludeConfig>[0] = {};
  const lazyShared = Object.entries(shared ?? {})
    .filter(([, config]) => config.eager === true && config.lazy === true)
    .map(([name]) => name);

  return {
    name: 'granite:micro-frontend:prelude',
    api: { appName: options.appName },
    config(config) {
      const root = config.root ?? process.cwd();
      const exposes = Object.fromEntries(
        Object.entries(options.exposes ?? {}).map(([name, file]) => [name, path.resolve(root, file)])
      );
      preludeOptions = { ...options, shared, exposes };
      const generated = getPreludeConfig(preludeOptions, options.appName);
      // Must run before the native-module proxy and before any exposed app module.
      config.polyfills = [
        { type: 'plain', code: `var global = globalThis;\n${generated.banner}` },
        ...(config.polyfills ?? []),
      ];
      return { prelude: [PRELUDE] };
    },
    resolveId: {
      filter: preludeFilter,
      handler() {
        return PRELUDE;
      },
    },
    load: {
      filter: preludeFilter,
      async handler() {
        // Lazy shared modules are registered through named imports, so the export names are needed here.
        const lazySharedExports = new Map<string, readonly string[]>();
        for (const name of lazyShared) {
          const resolved = await this.resolve(name, PRELUDE);
          const exportNames =
            resolved == null || resolved.external ? null : await getNamespaceExportNames(this, resolved.id);
          if (exportNames == null || exportNames.length === 0) {
            this.warn(
              `Lazy shared module '${name}' is loaded with require() because its ESM export names are unknown. ` +
                'The bundler keeps its re-exports, so the bundle can be larger than with an eager registration.'
            );
            continue;
          }
          lazySharedExports.set(name, exportNames);
        }
        return getPreludeConfig(preludeOptions, options.appName, { lazySharedExports }).preludeScript;
      },
    },
  };
}

function sharedModules(external: string[]): Plugin {
  return {
    name: 'granite:micro-frontend:shared-modules',
    // Fails the remote bundle before any module runs when the host did not register a shared module
    // the bundle uses. Without this, the check runs only when a facade is first required, which can
    // be much later when the bundler defers imports until their first use.
    intro(chunk) {
      const names = chunk.moduleIds
        .filter((id) => id.startsWith(SHARED))
        .map((id) => id.slice(SHARED.length))
        .sort();
      return names.length === 0 ? '' : createSharedModuleCheck(names);
    },
    resolveId: {
      filter: external.map((name) => include(id(exactRegex(name)))),
      handler(source) {
        return `${SHARED}${source}`;
      },
    },
    load: {
      filter: [include(id(prefixRegex(SHARED)))],
      handler(id) {
        const name = JSON.stringify(id.slice(SHARED.length));
        return `
          var shared = globalThis.__MICRO_FRONTEND__.__SHARED__[${name}];
          if (!shared) throw new Error('Shared module ' + ${name} + ' is not registered');
          // Inside a container built with containerInit(), read this container's share scope (host hook).
          var original = typeof __graniteShareScope !== 'undefined' && __graniteShareScope != null
            ? __graniteShareScope.get(${name})
            : shared.get();
          var facade = {};
          if (original != null) for (const key of Reflect.ownKeys(original)) {
            if (key === '__esModule' || !Object.getOwnPropertyDescriptor(original, key)?.enumerable) continue;
            Object.defineProperty(facade, key, { enumerable: true, configurable: true,
              get() { return original[key]; },
              set(value) { Object.defineProperty(facade, key, { value, writable: true, enumerable: true, configurable: true }); }
            });
          }
          Object.defineProperty(facade, '__esModule', { value: true, writable: true, enumerable: true, configurable: true });
          module.exports = facade;
        `;
      },
    },
  };
}

function createSharedModuleCheck(names: readonly string[]): string {
  return [
    '(function (names) {',
    '  var registry = globalThis.__MICRO_FRONTEND__ && globalThis.__MICRO_FRONTEND__.__SHARED__;',
    '  for (var i = 0; i < names.length; i++) {',
    "    if (registry == null || registry[names[i]] == null) throw new Error('Shared module ' + names[i] + ' is not registered');",
    '  }',
    `})(${JSON.stringify(names)});`,
  ].join('\n');
}

function dispose(appName: string): Plugin {
  return {
    name: 'granite:micro-frontend:dispose',
    transform: {
      filter: [include(code(/(?:global|globalThis)\.__MICRO_FRONTEND__\.dispose/))],
      handler(source, id) {
        const transformed = transformDisposeOwnership(id, source, { appName });
        return source === transformed ? null : { code: transformed, map: null };
      },
    },
  };
}

/**
 * Remote bundles: defer evaluation so that the native evaluator calls the body with an evaluation argument
 * (`{ sourceUrl }`), then initialize the container through the host runtime's `hooks.beforeInitContainer` before any
 * module runs. Shared-module stubs then read the container's share scope. Without native deferred evaluation (no
 * argument), or without the host runtime entry, the bundle runs as before.
 *
 * The body is also the container's definition: when native calls it, it hands itself to the host runtime
 * (`defineContainer`), so the host can run it again for another instance of the app. Each run is a full copy of
 * the bundle's modules, without reading or evaluating the bundle file again. The host runtime issues every instance's
 * `instanceId` (`<appName>@<n>`): `defineContainer` for the first evaluation, the runtime for each later instance,
 * whose run carries its `instanceId` and `instanceOf` and does not define the container again.
 */
function containerInit(appNameValue: string): Plugin {
  const appName = JSON.stringify(appNameValue);
  const prefix =
    '(function(__graniteBody){if(globalThis.__GRANITE_DEFERRED_EVAL__===true){globalThis.__GRANITE_DEFERRED_EVAL__=__graniteBody;}else{__graniteBody(undefined);}})(function __graniteRun(__graniteEval){' +
    'var __GRANITE_MICRO_FRONTEND__,__graniteContext=globalThis.__MICRO_FRONTEND__;' +
    'if(__graniteEval!=null&&__graniteEval.instanceOf==null&&__graniteContext!=null&&typeof __graniteContext.defineContainer==="function")' +
    `{__graniteContext.defineContainer({instanceId:__graniteEval.instanceId!=null?__graniteEval.instanceId:__graniteEval.evalId,sourceUrl:__graniteEval.sourceUrl,appName:${appName}},__graniteRun);}` +
    'var __graniteShareScope=__graniteEval!=null&&__graniteContext!=null&&typeof __graniteContext.initContainer==="function"' +
    `?__graniteContext.initContainer({instanceId:__graniteEval.instanceId!=null?__graniteEval.instanceId:__graniteEval.evalId,sourceUrl:__graniteEval.sourceUrl,appName:${appName}},function(containerRuntime){__GRANITE_MICRO_FRONTEND__=containerRuntime;}):undefined;`;
  return {
    name: 'granite:micro-frontend:container-init',
    renderChunk(code) {
      // Same first line as the original chunk, so source maps stay line-aligned.
      return { code: `${prefix}${code}\n});\n`, map: null };
    },
  };
}

export type { MicroFrontendPluginOptions } from './types';

export { devProxy, type DevProxyOptions } from './devProxy';
