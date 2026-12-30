import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.appolostudios.cursepath',
  appName: 'Curse Path',
  webDir: 'dist',
  backgroundColor: '#080611',
  server: {
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#080611',
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
