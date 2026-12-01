import * as Linking from 'expo-linking';
import { Stack, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { SQLiteProvider, useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { CelebrationProvider } from '@/components/celebration/CelebrationProvider';
import { LockScreen, PrivacyCurtain } from '@/components/LockScreen';
import { StartupGate } from '@/components/StartupGate';
import { DATABASE_NAME, initializeDatabase } from '@/db/client';
import { getGratitude } from '@/db/repositories/gratitude';
import { useGlobalTimerAlerts } from '@/hooks/useGlobalTimerAlerts';
import { useNotificationRouting } from '@/hooks/useNotificationRouting';
import { completeAuthFromUrl, isAuthUrl, isBillingReturnUrl } from '@/services/account';
import { codeFromUrl } from '@/services/partners';
import { installCrashLogger, recordError } from '@/services/crashLog';
import { currentMonthKey } from '@/services/fortress';
import { cleanupOrphanedMedia, ensureMediaDirectories } from '@/services/media';
import { scheduleEndOfDayPrompt, scheduleFortressPrompt, scheduleMorningPrompt } from '@/services/notifications';
import { getTodaysQuote } from '@/services/quoteRotation';
import { expectStartupSteps, markStartupDone, markStep } from '@/services/startup';
import { AccountProvider, useAccount } from '@/state/AccountProvider';
import { AppProvider, useApp } from '@/state/AppProvider';
import { LockProvider, useLock } from '@/state/LockProvider';
import { defineBackgroundSyncTask } from '@/sync/background';
import { ThemeProvider, useTheme } from '@/theme/ThemeProvider';
import { combineDateAndTime } from '@/utils/dates';

SplashScreen.preventAutoHideAsync().catch(() => undefined);
installCrashLogger();
expectStartupSteps(['database', 'settings', 'account']);
// Background sync must be defined in the global scope so Android can run it headless.
defineBackgroundSyncTask();

/** Database step of start-up: reports to the StartupGate and releases the connection on failure. */
async function openDatabaseStep(db: SQLiteDatabase): Promise<void> {
  try {
    await initializeDatabase(db);
    markStep('database', 'ok');
  } catch (e) {
    markStep('database', 'failed', e);
    recordError(e, 'database');
    await db.closeAsync().catch(() => undefined);
    throw e;
  }
}

export const unstable_settings = {
  anchor: '(tabs)',
};

/**
 * Rendered by Expo Router when a screen throws during render. Without it a
 * release build simply closes; with it the error is shown and recoverable.
 */
export function ErrorBoundary({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  useEffect(() => {
    recordError(error, 'render');
  }, [error]);
  return (
    <View style={{ flex: 1, backgroundColor: '#F3F2F7', padding: 24, paddingTop: 72 }}>
      <Text style={{ fontSize: 26, fontWeight: '700', color: '#17151F', marginBottom: 8 }}>Something went wrong</Text>
      <Text style={{ fontSize: 15, color: '#6F6C80', marginBottom: 16 }}>
        Your data is safe. The details below are also kept in Settings → About → Last error.
      </Text>
      <ScrollView style={{ flex: 1, backgroundColor: '#FFFFFF', borderRadius: 20, padding: 16, marginBottom: 16 }}>
        <Text selectable style={{ fontSize: 12, color: '#17151F', fontFamily: 'monospace' }}>
          {error.message}
          {'\n\n'}
          {error.stack ?? ''}
        </Text>
      </ScrollView>
      <Pressable
        onPress={() => retry().catch(() => undefined)}
        accessibilityRole="button"
        style={{ height: 52, borderRadius: 16, backgroundColor: '#5436E8', alignItems: 'center', justifyContent: 'center' }}
      >
        <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '600' }}>Try again</Text>
      </Pressable>
    </View>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <StartupGate appName="Excerpts Cloud">
        <SQLiteProvider databaseName={DATABASE_NAME} onInit={openDatabaseStep}>
          <AppProvider>
            <AccountProvider>
              <ThemeProvider>
                <LockProvider>
                  <CelebrationProvider>
                    <RootNavigator />
                  </CelebrationProvider>
                </LockProvider>
              </ThemeProvider>
            </AccountProvider>
          </AppProvider>
        </SQLiteProvider>
      </StartupGate>
    </SafeAreaProvider>
  );
}

function RootNavigator() {
  const theme = useTheme();
  const { locked, curtain } = useLock();
  const { ready } = useApp();
  const { ready: accountReady } = useAccount();

  useEffect(() => {
    if (!ready || !accountReady) return;
    markStartupDone();
    SplashScreen.hideAsync().catch(() => undefined);
  }, [ready, accountReady]);

  useNotificationRouting();
  useGlobalTimerAlerts();
  usePostUnlockChores();
  useAuthDeepLinks();
  useAccountGuards();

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
        <Stack.Screen name="auth/sign-in" options={{ animation: 'fade' }} />
        <Stack.Screen name="auth/reset" />
        <Stack.Screen name="auth/switch" options={{ animation: 'fade' }} />
        <Stack.Screen name="pricing" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="account" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="partners/index" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="partners/invite" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="partners/[id]" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="partners/joint/[pair]" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="onboarding/welcome" options={{ animation: 'fade' }} />
        <Stack.Screen name="onboarding/setup" />
        <Stack.Screen name="onboarding/plan" options={{ presentation: 'transparentModal', animation: 'slide_from_bottom', gestureEnabled: false }} />
        <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
        <Stack.Screen name="note/[id]" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="journal/[date]" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="day/[date]" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="settings" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="fortress/index" options={{ animation: 'slide_from_right' }} />
        <Stack.Screen name="fortress/[month]" options={{ animation: 'slide_from_right' }} />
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
 *  - make sure the end-of-day and morning prompts are scheduled,
 *  - keep the month-end Gratitude Fortress alert pointed at the current month,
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
        if (settings.morning_enabled && !settings.morning_notification_id) {
          const id = await scheduleMorningPrompt(settings.morning_time, null);
          if (id && !cancelled) await updateSettings({ morning_notification_id: id });
        }
      }
      // Month-end fortress alert: a one-shot per month, re-armed when the month changes.
      const month = currentMonthKey(today);
      if (settings.fortress_enabled && settings.fortress_notification_month !== month) {
        const id = await scheduleFortressPrompt(month, settings.fortress_notification_id);
        if (!cancelled) await updateSettings({ fortress_notification_id: id ?? '', fortress_notification_month: month });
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

/**
 * Deep links back into the app: OAuth / email links finish the sign-in,
 * the checkout return refreshes the plan.
 */
function useAuthDeepLinks() {
  const router = useRouter();
  const { refreshProfile, syncNow } = useAccount();
  const handled = useRef<Set<string>>(new Set());

  useEffect(() => {
    const handle = async (url: string | null) => {
      if (!url || handled.current.has(url)) return;
      handled.current.add(url);
      try {
        if (isAuthUrl(url)) await completeAuthFromUrl(url);
        else if (isBillingReturnUrl(url)) {
          await refreshProfile();
          syncNow().catch(() => undefined);
        } else {
          const code = codeFromUrl(url);
          if (code) router.push({ pathname: '/partners/invite', params: { code } });
        }
      } catch (e) {
        recordError(e, 'deep-link');
      }
    };
    Linking.getInitialURL().then(handle).catch(() => undefined);
    const sub = Linking.addEventListener('url', (event) => {
      handle(event.url).catch(() => undefined);
    });
    return () => sub.remove();
  }, [refreshProfile, syncNow, router]);
}

/** Sends the user to the screens the account state demands. */
function useAccountGuards() {
  const router = useRouter();
  const { configured, ready, session, conflict, recovery } = useAccount();
  useEffect(() => {
    if (!configured || !ready) return;
    if (conflict) router.replace('/auth/switch');
    else if (recovery) router.replace('/auth/reset');
    else if (!session) router.replace('/auth/sign-in');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configured, ready, !!session, !!conflict, recovery]);
}
