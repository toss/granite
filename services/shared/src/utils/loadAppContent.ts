import { parseRemotePath } from '@granite-js/plugin-micro-frontend/runtime';
import { BrickModule } from 'brick-module';
import type { ComponentType } from 'react';
import { getGlobal } from './getGlobal';
import { isMetro } from './isMetro';
import { resolveAppContent } from './resolveAppContent';

interface LoadResult {
  default: ComponentType<any>;
}

const global = getGlobal();

function getCoreModule() {
  const module = BrickModule.get<{
    moduleName: 'TossBundleLoader';
    importLazy: () => Promise<void>;
  }>('TossBundleLoader');

  return module;
}

export async function loadAppContent(remotePath: string): Promise<LoadResult> {
  if (isMetro()) {
    throw new Error('Dynamic bundle loading is not supported in Metro');
  }

  const devLoader = typeof __DEV__ !== 'undefined' && __DEV__ ? global.__devRemoteLoader : undefined;
  if (devLoader && devLoader.appName === parseRemotePath(remotePath).remoteName) {
    await devLoader();
  } else if (global?.__mpackInternal?.loadRemote) {
    await global.__mpackInternal.loadRemote();
  } else {
    await getCoreModule().importLazy();
  }

  return { default: await resolveAppContent(remotePath) };
}
