import { devProxy, microFrontend } from '@granite-js/micro-frontend/plugin';
import { hermes } from '@granite-js/plugin-hermes';
import { router } from '@granite-js/plugin-router';
import { sentry } from '@granite-js/plugin-sentry';
import { defineConfig } from 'rollipop';

const shared = [
  '@react-native-community/blur',
  '@react-navigation/native',
  '@react-navigation/native-stack',
  '@shopify/flash-list',
  'react-native-safe-area-context',
  'react-native-screens',
  'react-native-svg',
  'react-native-gesture-handler',
  'react-native',
  'react',
  'react-native-webview',
];

export default defineConfig(({ command }) => {
  const mode = command === 'start' ? (process.env.BUNDLE_MODE ?? 'standalone') : 'build';
  const host = process.env.HOST_BUNDLE_URL ?? '';
  if (mode === 'remote-host' && !host) {
    throw new Error('HOST_BUNDLE_URL is required in remote-host mode.');
  }

  return {
    entry: mode === 'remote-host' ? './src/_app.tsx' : './index.ts',
    // React Navigation falls back to rendering children when MaskedView is unavailable.
    external: mode === 'standalone' ? ['@react-native-masked-view/masked-view'] : [],
    plugins: [
      router(),
      hermes(),
      sentry({ useClient: false }),
      mode !== 'standalone' &&
        microFrontend({
          appName: 'remoteApp',
          exposes: { './AppContainer': './src/_app.tsx' },
          shared,
        }),
      mode === 'remote-host' && devProxy({ host, sourceMap: process.env.HOST_SOURCE_MAP_URL }),
    ],
  };
});
