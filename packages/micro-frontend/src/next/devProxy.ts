import type { Plugin } from 'rollipop';
import { hostProxy, type HostProxyOptions } from './hostProxy';
import { remoteProxy, type RemoteProxyOptions } from './remoteProxy';

export type DevProxyOptions = HostProxyOptions | RemoteProxyOptions;

export function devProxy(options: DevProxyOptions): Plugin {
  return 'remote' in options ? remoteProxy(options) : hostProxy(options);
}
