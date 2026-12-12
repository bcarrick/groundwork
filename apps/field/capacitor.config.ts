import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.groundwork.field',
  appName: 'Landscape Logics Field',
  webDir: 'dist-native',
  ios: { contentInset: 'never' },
  android: { allowMixedContent: false },
  plugins: {
    CapacitorHttp: { enabled: false },
    SystemBars: { insetsHandling: 'native', initialViewportFitValueHint: 'cover' },
  },
};

export default config;
