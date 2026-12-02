import { flattenPluginOption, rolldown, type Config, type Plugin } from 'rollipop';
import { describe, expect, it, vi } from 'vitest';
import { devProxy, microFrontend } from './index';

describe('microFrontend plugin', () => {
  it('composes prelude, shared-module, and dispose responsibilities as separate plugins', async () => {
    const plugins = await flattenPluginOption(
      microFrontend({
        appName: 'remote-app',
        exposes: { './App': './src/App.tsx' },
        shared: { react: { eager: true }, lodash: {} },
      })
    );

    expect(plugins.map(({ name }) => name)).toEqual([
      'granite:micro-frontend:prelude',
      'granite:micro-frontend:shared-modules',
      'granite:micro-frontend:dispose',
      'granite:micro-frontend:container-init',
    ]);

    const prelude = getPlugin(plugins, 'granite:micro-frontend:prelude');
    const shared = getPlugin(plugins, 'granite:micro-frontend:shared-modules');
    expect(prelude).not.toHaveProperty('transform');
    expect(shared).not.toHaveProperty('transform');
  });

  it('dispatches resolve and load hooks only for their own modules during a native build', async () => {
    const sharedNames = ['pkg.v1', '@scope/pkg'];
    const mf = await flattenPluginOption(
      microFrontend({
        appName: 'shopping',
        shared: Object.fromEntries(sharedNames.map((name) => [name, {}])),
      })
    );
    const prelude = '\0granite:micro-frontend';
    const remote = '\0granite:dev-remote';
    const plugins = [
      getPlugin(mf, 'granite:micro-frontend:prelude'),
      getPlugin(mf, 'granite:micro-frontend:shared-modules'),
      devProxy({ remote: { name: 'shopping', entry: 'http://localhost:8082/index.bundle' } }),
    ];
    const calls = plugins.map(({ resolveId, load }) => {
      if (!resolveId || typeof resolveId === 'function' || !load || typeof load === 'function') {
        throw new Error('Expected filtered resolveId and load hooks');
      }
      return { resolve: vi.spyOn(resolveId, 'handler'), load: vi.spyOn(load, 'handler') };
    });
    const unrelated = [
      'local',
      'pkgXv1',
      'pkg.v1/sub',
      'pkg.v1?raw',
      remote + '?raw',
      prelude + '-extra',
      '\0granite:sharedish',
    ];
    const imports = [prelude, remote, ...sharedNames, ...unrelated];
    const bundle = await rolldown.rolldown({
      input: 'entry',
      plugins: [
        ...plugins,
        {
          name: 'fixture',
          resolveId(source) {
            return source === 'entry' || unrelated.includes(source) ? source : { id: source, external: true };
          },
          load(id) {
            return id === 'entry'
              ? imports.map((source) => 'import ' + JSON.stringify(source)).join('\n')
              : 'export {};';
          },
        },
      ],
    });
    try {
      await bundle.generate({ format: 'esm' });
      expect(calls.map(({ resolve }) => resolve.mock.calls.map(([source]) => source).sort())).toEqual([
        [prelude],
        [...sharedNames].sort(),
        [remote],
      ]);
      expect(calls.map(({ load }) => load.mock.calls.map(([id]) => id).sort())).toEqual([
        [prelude],
        sharedNames.map((name) => '\0granite:shared:' + name).sort(),
        [remote],
      ]);
    } finally {
      await bundle.close();
    }
  });

  it('checks the shared modules a remote bundle uses before the bundle runs', async () => {
    const plugins = await flattenPluginOption(
      microFrontend({ appName: 'remote-app', shared: { lodash: {}, 'date-fns': {}, unused: {} } })
    );
    const shared = getPlugin(plugins, 'granite:micro-frontend:shared-modules');
    if (typeof shared.intro !== 'function') {
      throw new Error('Missing intro hook');
    }
    const chunk = { moduleIds: ['/app/src/App.tsx', '\0granite:shared:lodash', '\0granite:shared:date-fns'] };
    const intro = String(await shared.intro.call({} as never, chunk as never));
    expect(intro).toContain('["date-fns","lodash"]');
    expect(intro).not.toContain('unused');

    const run = (registry: Record<string, unknown>) =>
      new Function('globalThis', intro)({ __MICRO_FRONTEND__: { __SHARED__: registry } });
    expect(() => run({ lodash: {}, 'date-fns': {} })).not.toThrow();
    expect(() => run({ lodash: {} })).toThrow('Shared module date-fns is not registered');

    const noShared = { moduleIds: ['/app/src/App.tsx'] };
    expect(await shared.intro.call({} as never, noShared as never)).toBe('');
  });

  it('omits the shared-module plugin when every shared module is eager', async () => {
    const plugins = await flattenPluginOption(
      microFrontend({ appName: 'remote-app', shared: { react: { eager: true } } })
    );

    expect(plugins.map(({ name }) => name)).toEqual([
      'granite:micro-frontend:prelude',
      'granite:micro-frontend:dispose',
    ]);
  });

  it('generates the virtual prelude from the resolved project root', async () => {
    const plugins = await flattenPluginOption(
      microFrontend({ appName: 'remote-app', exposes: { './App': './src/App.tsx' } })
    );
    const prelude = getPlugin(plugins, 'granite:micro-frontend:prelude');
    const config = { root: '/service', polyfills: [] } as Config;
    if (typeof prelude.config !== 'function') {
      throw new Error('Missing config hook');
    }
    const result = await prelude.config.call({} as never, config);
    expect(result).toEqual({ prelude: ['\0granite:micro-frontend'] });

    if (prelude.load == null || typeof prelude.load === 'function') {
      throw new Error('Missing filtered load hook');
    }
    const source = await prelude.load.handler.call({} as never, '\0granite:micro-frontend');
    expect(source).toContain('createContainer("remote-app"');
    expect(source).toContain('/service/src/App.tsx');
  });

  it('registers a lazy shared ESM package through named imports and getters, following export *', async () => {
    const modules: Record<string, { code: string; exports: string[]; inputFormat: 'es' | 'cjs'; stars?: string[] }> = {
      '/pkg/index.js': { code: 'index', exports: ['A', 'default', '*'], inputFormat: 'es', stars: ['./star.js'] },
      '/pkg/star.js': { code: 'star', exports: ['S', 'default'], inputFormat: 'es' },
      '/cjs/index.js': { code: 'cjs', exports: [], inputFormat: 'cjs' },
    };
    const warnings: string[] = [];
    const context = {
      async resolve(source: string) {
        const id = { pkg: '/pkg/index.js', cjs: '/cjs/index.js', './star.js': '/pkg/star.js' }[source];
        return id == null ? null : { id, external: false };
      },
      async load({ id }: { id: string }) {
        return modules[id];
      },
      parse(code: string) {
        const stars = Object.values(modules).find((module) => module.code === code)?.stars ?? [];
        return {
          body: stars.map((source) => ({ type: 'ExportAllDeclaration', exported: null, source: { value: source } })),
        };
      },
      warn(message: string) {
        warnings.push(message);
      },
    };
    const plugins = await flattenPluginOption(
      microFrontend({
        appName: 'host',
        shared: { pkg: { eager: true, lazy: true }, cjs: { eager: true, lazy: true } },
      })
    );
    const prelude = getPlugin(plugins, 'granite:micro-frontend:prelude');
    if (typeof prelude.config !== 'function' || prelude.load == null || typeof prelude.load === 'function') {
      throw new Error('Missing prelude hooks');
    }
    await prelude.config.call({} as never, { root: '/service', polyfills: [] } as Config);

    const source = String(await prelude.load.handler.call(context as never, '\0granite:micro-frontend'));

    expect(source).toContain('import { A as __shared0_0, S as __shared0_1, default as __shared0_2 } from "pkg";');
    expect(source).not.toContain('require("pkg")');
    expect(source).toContain('createLazySharedFacade(["A","S","default"]');
    expect(source).toContain('case 1: return __shared0_1;');
    expect(source).toContain('registerLazyShared("cjs", function () { return require("cjs"); });');
    expect(warnings).toEqual([expect.stringContaining("Lazy shared module 'cjs' is loaded with require()")]);
  });
});

function getPlugin(plugins: Plugin[], name: string): Plugin {
  const plugin = plugins.find((item) => item.name === name);
  if (plugin == null) {
    throw new Error(`Missing plugin ${name}`);
  }
  return plugin;
}
