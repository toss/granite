import { URL } from 'node:url';
import type { Plugin } from 'rollipop';
import { exactRegex, id, include } from 'rollipop/filter';
import { devRemoteScript } from './devRemote';
import { routeRemoteStack } from './symbolicate';

const DEV_REMOTE = '\0granite:dev-remote';
const devRemoteFilter = [include(id(exactRegex(DEV_REMOTE)))];

export interface RemoteProxyOptions {
  remote: { name: string; entry: string };
}

export function remoteProxy({ remote }: RemoteProxyOptions): Plugin {
  return {
    name: 'granite:dev-remote',
    configureServer(server) {
      routeRemoteStack(server, new URL(remote.entry));
    },
    config(config) {
      return config.mode === 'development' ? { prelude: [DEV_REMOTE] } : undefined;
    },
    resolveId: {
      filter: devRemoteFilter,
      handler() {
        return DEV_REMOTE;
      },
    },
    load: {
      filter: devRemoteFilter,
      handler() {
        return devRemoteScript(remote.name, remote.entry, "require('react-native').Platform.OS");
      },
    },
  };
}
