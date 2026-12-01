import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Excerpts Cloud — Expo app config.
 *
 * The cloud edition of Excerpts: the same offline-first app, plus sign-in
 * (Google / Apple / email) and background cloud sync on the paid plan. It
 * installs side by side with the offline edition (different package id).
 *
 * Network: INTERNET is allowed (sync, sign-in, checkout). External storage is
 * still blocked — media is copied into the app's private sandbox and only
 * ever leaves it through the encrypted sync to your own cloud project.
 *
 * Configuration comes from the environment at build time:
 *   EXPO_PUBLIC_SUPABASE_URL       https://<project>.supabase.co
 *   EXPO_PUBLIC_SUPABASE_ANON_KEY  the project's anon (public) key
 * Both are safe to ship in the APK; everything sensitive is enforced by
 * Row Level Security on the server (see supabase/SETUP.md).
 */
const IS_DEV = process.env.APP_VARIANT === 'development';
const EAS_PROJECT_ID = process.env.EAS_PROJECT_ID ?? '';

const BRAND = '#5436E8';
const BACKGROUND = '#F3F2F7';

const blockedPermissions = [
  'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.SYSTEM_ALERT_WINDOW',
  'com.google.android.gms.permission.AD_ID',
];

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: IS_DEV ? 'Excerpts Cloud (Dev)' : 'Excerpts Cloud',
  slug: 'excerpts-cloud',
  version: '1.2.0',
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  scheme: 'excerpts-cloud',
  userInterfaceStyle: 'automatic',
  newArchEnabled: true,
  backgroundColor: BACKGROUND,
  updates: {
    enabled: false,
    checkAutomatically: 'NEVER',
  },
  runtimeVersion: '1.2.0',
  extra: {
    supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
    supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
    appVariant: IS_DEV ? 'development' : 'production',
    ...(EAS_PROJECT_ID ? { eas: { projectId: EAS_PROJECT_ID } } : {}),
  },
  ios: {
    supportsTablet: false,
    bundleIdentifier: IS_DEV ? 'com.excerpts.cloud.dev' : 'com.excerpts.cloud',
    usesAppleSignIn: true,
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      NSFaceIDUsageDescription: 'Excerpts can be locked to the biometrics enrolled on this device.',
      NSCameraUsageDescription: 'Excerpts uses the camera to add photos to your journal.',
      NSMicrophoneUsageDescription: 'Excerpts uses the microphone to record voice notes.',
      NSPhotoLibraryUsageDescription: 'Excerpts copies the photos you pick into its private storage.',
    },
  },
  android: {
    package: IS_DEV ? 'com.excerpts.cloud.dev' : 'com.excerpts.cloud',
    versionCode: 4,
    adaptiveIcon: {
      foregroundImage: './assets/images/adaptive-icon.png',
      monochromeImage: './assets/images/adaptive-icon-mono.png',
      backgroundColor: BRAND,
    },
    // The cloud is the backup; keep Android's own Google Drive backup off so
    // the database is never copied anywhere the app does not control.
    allowBackup: false,
    permissions: [
      'android.permission.INTERNET',
      'android.permission.ACCESS_NETWORK_STATE',
      'android.permission.USE_BIOMETRIC',
      'android.permission.RECORD_AUDIO',
      'android.permission.CAMERA',
      'android.permission.VIBRATE',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.RECEIVE_BOOT_COMPLETED',
      'android.permission.SCHEDULE_EXACT_ALARM',
      'android.permission.USE_EXACT_ALARM',
    ],
    blockedPermissions,
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: false,
        data: [{ scheme: 'excerpts-cloud' }],
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ],
  },
  plugins: [
    'expo-router',
    'expo-sqlite',
    'expo-secure-store',
    // iOS: adds the 'processing' background mode and the BGTaskScheduler identifier the
    // background sync needs (prebuild does not apply this plugin on its own).
    'expo-background-task',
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
        faceIDPermission: 'Excerpts can be locked to the biometrics enrolled on this device.',
      },
    ],
    [
      'expo-notifications',
      {
        icon: './assets/images/notification-icon.png',
        color: BRAND,
        sounds: ['./assets/sounds/timer_done.wav'],
        // Still local notifications only — no push tokens, no Firebase.
        enableRemoteNotifications: false,
        enableBackgroundRemoteNotifications: false,
      },
    ],
    [
      'expo-audio',
      {
        microphonePermission: 'Excerpts uses the microphone to record voice notes.',
      },
    ],
    [
      'expo-camera',
      {
        cameraPermission: 'Excerpts uses the camera to scan a partner\'s QR code and to record journal videos.',
        microphonePermission: 'Excerpts uses the microphone when you record a journal video.',
        recordAudioAndroid: true,
      },
    ],
    [
      'expo-image-picker',
      {
        photosPermission: 'Excerpts copies the photos you pick into its private storage.',
        cameraPermission: 'Excerpts uses the camera to add photos to your journal.',
        // Do NOT set microphonePermission: false here — the image-picker plugin
        // then strips android.permission.RECORD_AUDIO from the whole manifest
        // (tools:node="remove"), and voice notes can never get the permission.
        microphonePermission: 'Excerpts uses the microphone when you record a video for your journal.',
      },
    ],
    [
      'expo-build-properties',
      {
        android: {
          // Private app data only — no backup rules, no cleartext traffic.
          usesCleartextTraffic: false,
          // Code shrinking is OFF for this edition: R8 stripped the Room
          // database class that WorkManager (expo-background-task) creates by
          // reflection, so 1.1.0 crashed before its first screen
          // (NoSuchMethodException: androidx.work.impl.WorkDatabase_Impl.<init>).
          // A bigger APK is the price of an app that always opens. The keep
          // rules below are what shrinking would need if it is ever turned on.
          enableProguardInReleaseBuilds: false,
          enableShrinkResourcesInReleaseBuilds: false,
          extraProguardRules: [
            '# WorkManager / Room instantiate their generated classes by reflection.',
            '-keep class * extends androidx.room.RoomDatabase { <init>(); }',
            '-keep class androidx.work.impl.WorkDatabase_Impl { <init>(); }',
            '-keep class androidx.work.** { *; }',
            '-dontwarn androidx.room.paging.**',
          ].join('\n'),
        },
      },
    ],
  ],
  experiments: {
    typedRoutes: false,
  },
});
