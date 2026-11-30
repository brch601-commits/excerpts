import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Excerpts — Expo app config.
 *
 * APP_VARIANT:
 *   "production"  (default) → the sideloadable release build. The Android
 *                 INTERNET permission is BLOCKED at the manifest level, so the
 *                 OS itself will not let the app open a network socket. All
 *                 external-storage permissions are blocked too: every byte the
 *                 app writes lives inside its private sandbox.
 *   "development" → Expo Dev Client build. INTERNET must stay enabled so the
 *                 JS bundle can be loaded from Metro on your computer.
 */
const IS_DEV = process.env.APP_VARIANT === 'development';

/** Paste the value printed by `eas init` here (or export EAS_PROJECT_ID). */
const EAS_PROJECT_ID = process.env.EAS_PROJECT_ID ?? '';

const BRAND = '#5436E8';
const BACKGROUND = '#F3F2F7';

const blockedProductionPermissions = [
  // Zero-network guarantee
  'android.permission.INTERNET',
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.ACCESS_WIFI_STATE',
  // Zero external / shared storage: photos & recordings are copied into the
  // app-private document directory, never written outside the sandbox.
  'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.READ_EXTERNAL_STORAGE',
  // Not used anywhere
  'android.permission.SYSTEM_ALERT_WINDOW',
  'com.google.android.gms.permission.AD_ID',
];

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: IS_DEV ? 'Excerpts (Dev)' : 'Excerpts',
  slug: 'excerpts',
  version: '1.4.1',
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  scheme: 'excerpts',
  userInterfaceStyle: 'automatic',
  newArchEnabled: true,
  backgroundColor: BACKGROUND,
  updates: {
    // No OTA updates, no update checks — the bundle in the APK is the app.
    enabled: false,
    checkAutomatically: 'NEVER',
  },
  runtimeVersion: '1.4.1',
  ios: {
    supportsTablet: false,
    bundleIdentifier: IS_DEV ? 'com.excerpts.app.dev' : 'com.excerpts.app',
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      NSFaceIDUsageDescription:
        'Excerpts can only be opened with the biometrics enrolled on this device.',
      NSCameraUsageDescription:
        'Excerpts uses the camera to add photos to your journal. Photos never leave your phone.',
      NSMicrophoneUsageDescription:
        'Excerpts uses the microphone to record voice notes. Recordings never leave your phone.',
      NSPhotoLibraryUsageDescription:
        'Excerpts copies the photos you pick into its private storage on this phone.',
    },
  },
  android: {
    package: IS_DEV ? 'com.excerpts.app.dev' : 'com.excerpts.app',
    // Bump on every release so Android treats the new APK as an update.
    versionCode: 6,
    adaptiveIcon: {
      foregroundImage: './assets/images/adaptive-icon.png',
      monochromeImage: './assets/images/adaptive-icon-mono.png',
      backgroundColor: BRAND,
    },
    // Opt out of Android Auto Backup so the OS never uploads app data to
    // Google Drive. The database and media only ever live on this phone.
    allowBackup: false,
    permissions: [
      'android.permission.USE_BIOMETRIC',
      'android.permission.RECORD_AUDIO',
      'android.permission.CAMERA',
      'android.permission.VIBRATE',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.RECEIVE_BOOT_COMPLETED',
      // Task alarms and countdown-expiry alerts must fire at the exact second.
      'android.permission.SCHEDULE_EXACT_ALARM',
      'android.permission.USE_EXACT_ALARM',
    ],
    blockedPermissions: IS_DEV
      ? blockedProductionPermissions.filter(
          (p) => !p.endsWith('.INTERNET') && !p.endsWith('.ACCESS_NETWORK_STATE'),
        )
      : blockedProductionPermissions,
  },
  plugins: [
    'expo-router',
    'expo-sqlite',
    'expo-secure-store',
    [
      'expo-splash-screen',
      {
        image: './assets/images/splash-icon.png',
        imageWidth: 180,
        resizeMode: 'contain',
        backgroundColor: BACKGROUND,
        dark: { backgroundColor: '#15131F' },
      },
    ],
    [
      'expo-local-authentication',
      {
        faceIDPermission:
          'Excerpts can only be opened with the biometrics enrolled on this device.',
      },
    ],
    [
      'expo-notifications',
      {
        icon: './assets/images/notification-icon.png',
        color: BRAND,
        sounds: ['./assets/sounds/timer_done.wav'],
        // Local notifications only: no Firebase, no push token, no network.
        enableRemoteNotifications: false,
        enableBackgroundRemoteNotifications: false,
      },
    ],
    [
      'expo-audio',
      {
        microphonePermission:
          'Excerpts uses the microphone to record voice notes. Recordings never leave your phone.',
      },
    ],
    [
      'expo-image-picker',
      {
        photosPermission:
          'Excerpts copies the photos you pick into its private storage on this phone.',
        cameraPermission:
          'Excerpts uses the camera to add photos to your journal. Photos never leave your phone.',
        // Do NOT set microphonePermission: false here — the image-picker plugin
        // then strips android.permission.RECORD_AUDIO from the whole manifest
        // (tools:node="remove"), and voice notes can never get the permission.
        microphonePermission: 'Excerpts uses the microphone to record voice notes.',
      },
    ],
    [
      'expo-build-properties',
      {
        android: {
          usesCleartextTraffic: false,
          enableProguardInReleaseBuilds: true,
          enableShrinkResourcesInReleaseBuilds: true,
        },
      },
    ],
  ],
  experiments: {
    typedRoutes: false,
  },
  extra: {
    ...(EAS_PROJECT_ID ? { eas: { projectId: EAS_PROJECT_ID } } : {}),
    appVariant: IS_DEV ? 'development' : 'production',
  },
});
