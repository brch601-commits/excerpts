import { Stack, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { SQLiteProvider, useSQLiteContext } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { LockScreen, PrivacyCurtain } from '@/components/LockScreen';
import { DATABASE_NAME, initializeDatabase } from '@/db/client';
import { getGratitude } from '@/db/repositories/gratitude';
import { useNotificationRouting } from '@/hooks/useNotificationRouting';
import { cleanupOrphanedMedia, ensureMediaDirectories } from '@/services/media';
import { scheduleEndOfDayPrompt } from '@/services/notifications';
import { getTodaysQuote } from '@/services/quoteRotation';
import { AppProvider, useApp } from '@/state/AppProvider';
import { LockProvider, useLock } from '@/state/LockProvider';
import { ThemeProvider, useTheme } from '@/theme/ThemeProvider';
import { combineDateAndTime } from '@/utils/dates';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

export const unstable_settings = {
  anchor: '(tabs)',
};

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <SQLiteProvider databaseName={DATABASE_NAME} onInit={initializeDatabase}>
        <AppProvider>
          <ThemeProvider>
            <LockProvider>
              <RootNavigator />
            </LockProvider>
          </ThemeProvider>
        </AppProvider>
      </SQLiteProvider>
    </SafeAreaProvider>
  );
}

function RootNavigator() {
  const theme = useTheme();
  const { locked, curtain } = useLock();
  const { ready } = useApp();

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);

  useNotificationRouting();
  usePostUnlockChores();

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <StatusBar style={theme.scheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: theme.colors.background },
          animation: 'fade_from_bottom',
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="onboarding/welcome" options={{ animation: 'fade' }} />
        <Stack.Screen name="onboarding/setup" />
        <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
        <Stack.Screen name="note/[id]" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="journal/[date]" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="day/[date]" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="settings" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="wrap-up" options={{ presentation: 'modal' }} />
      </Stack>
      {locked || curtain ? (
        <View style={[StyleSheet.absoluteFillObject, { pointerEvents: 'auto' }]}>
          {locked ? <LockScreen /> : <PrivacyCurtain />}
        </View>
      ) : null}
    </View>
  );
}

/**
 * Work that must happen right after the gate opens:
 *  - lock today's discipline quote (and roll over at midnight),
 *  - reclaim orphaned media files,
 *  - make sure the end-of-day prompt is scheduled,
 *  - open the gratitude wrap-up once per evening when it is time.
 */
function usePostUnlockChores() {
  const db = useSQLiteContext();
  const router = useRouter();
  const { locked, armed } = useLock();
  const { profile, settings, today, updateSettings, bumpData } = useApp();
  const lastQuoteDay = useRef<string | null>(null);
  const cleanedOnce = useRef(false);
  const onboarded = profile?.onboarding_completed === 1;

  useEffect(() => {
    if (!onboarded || (armed && locked)) return;
    let cancelled = false;
    (async () => {
      if (lastQuoteDay.current !== today) {
        lastQuoteDay.current = today;
        await getTodaysQuote(db, today);
        if (!cancelled) bumpData();
      }
      if (!cleanedOnce.current) {
        cleanedOnce.current = true;
        ensureMediaDirectories();
        cleanupOrphanedMedia(db).catch(() => undefined);
        if (!settings.end_of_day_notification_id) {
          const id = await scheduleEndOfDayPrompt(settings.end_of_day_time, null);
          if (id && !cancelled) await updateSettings({ end_of_day_notification_id: id });
        }
      }
      // Evening prompt: once per calendar day, only after the configured time.
      const due = combineDateAndTime(today, settings.end_of_day_time).getTime() <= Date.now();
      if (due && settings.eod_prompted_date !== today) {
        const existing = await getGratitude(db, today);
        if (cancelled) return;
        await updateSettings({ eod_prompted_date: today });
        if (!existing) router.push({ pathname: '/wrap-up', params: { date: today } });
      }
    })().catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onboarded, armed, locked, today, db]);
}
