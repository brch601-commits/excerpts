import * as Clipboard from 'expo-clipboard';
import { deleteDatabaseAsync } from 'expo-sqlite';
import * as SplashScreen from 'expo-splash-screen';
import React, { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';

import { DATABASE_NAME } from '@/db/client';
import { clearErrorLog, readErrorLog, recordError } from '@/services/crashLog';
import { describeError, resetStartup, stepLabel, useStartupState, type StartupStep, type StepStatus } from '@/services/startup';

/**
 * Wraps the whole app. Two jobs:
 *  1. Error boundary for everything under it (the database provider, the
 *     state providers, the navigator). A throw during render shows the
 *     recovery screen instead of closing the app.
 *  2. Watchdog: if start-up has not finished a few seconds after launch, or a
 *     start-up step reports a failure, the splash is replaced by the same
 *     screen — which step is stuck, the error text, Copy / Share, Try again,
 *     and (when the database itself is the problem) a last-resort reset.
 *
 * Deliberately styled with plain components and fixed colours: it must render
 * even when the theme, the database or the settings are the thing that broke.
 */

const COLORS = {
  background: '#F3F2F7',
  card: '#FFFFFF',
  ink: '#17151F',
  inkSoft: '#6F6C80',
  brand: '#5436E8',
  brandTint: '#E7E2FB',
  danger: '#C4314B',
  ok: '#1E9E6A',
};

const SLOW_AFTER_MS = 12_000;

interface GateProps {
  children: React.ReactNode;
  appName: string;
}

interface GateState {
  error: Error | null;
  attempt: number;
}

export class StartupGate extends React.Component<GateProps, GateState> {
  state: GateState = { error: null, attempt: 0 };

  static getDerivedStateFromError(error: Error): Partial<GateState> {
    return { error };
  }

  componentDidCatch(error: Error): void {
    recordError(error, 'render');
  }

  restart = (): void => {
    resetStartup();
    this.setState((s) => ({ error: null, attempt: s.attempt + 1 }));
  };

  render(): React.ReactNode {
    if (this.state.error) {
      return <StartupTrouble appName={this.props.appName} renderError={this.state.error} onRestart={this.restart} />;
    }
    return (
      <StartupWatchdog key={this.state.attempt} appName={this.props.appName} onRestart={this.restart}>
        {this.props.children}
      </StartupWatchdog>
    );
  }
}

function StartupWatchdog({ children, appName, onRestart }: { children: React.ReactNode; appName: string; onRestart: () => void }) {
  const state = useStartupState();
  const [slow, setSlow] = useState(false);
  const failed = Object.values(state.steps).some((s) => s === 'failed');

  useEffect(() => {
    if (state.done) return undefined;
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [state.done, state.attempt]);

  const show = !state.done && (slow || failed);

  return (
    <View style={{ flex: 1 }}>
      {children}
      {show ? (
        <View style={StyleSheet.absoluteFillObject}>
          <StartupTrouble appName={appName} onRestart={onRestart} />
        </View>
      ) : null}
    </View>
  );
}

function StartupTrouble({ appName, renderError, onRestart }: { appName: string; renderError?: Error | null; onRestart: () => void }) {
  const state = useStartupState();
  const [log, setLog] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    SplashScreen.hideAsync().catch(() => undefined);
    readErrorLog().then(setLog).catch(() => undefined);
  }, []);

  const failedSteps = (Object.keys(state.steps) as StartupStep[]).filter((s) => state.steps[s] === 'failed');
  const dbFailed = failedSteps.includes('database');
  const title = renderError || failedSteps.length ? `${appName} couldn't start` : `${appName} is taking longer than usual`;
  const detail = [
    renderError ? `Render error\n${describeError(renderError)}` : '',
    ...state.errors.map((e) => `${e.step} failed\n${e.message}`),
    log ? `Recent errors (Settings → About → Last error)\n${log}` : '',
  ]
    .filter(Boolean)
    .join('\n\n---\n\n');
  const report = `${title}\n${(Object.keys(state.steps) as StartupStep[]).map((s) => `${statusMark(state.steps[s])} ${stepLabel(s)}`).join('\n')}\n\n${detail || 'No error text was recorded. The app is still waiting on one of the steps above.'}`;

  const copy = async () => {
    try {
      await Clipboard.setStringAsync(report);
      Alert.alert('Copied', 'Paste it into a message to the developer.');
    } catch {
      Alert.alert('Could not copy', 'Select the text and copy it by hand.');
    }
  };

  const share = async () => {
    try {
      await Share.share({ message: report, title: `${appName} start-up report` });
    } catch {
      /* cancelled */
    }
  };

  const reset = () => {
    Alert.alert(
      'Reset all app data?',
      `This deletes every entry stored in ${appName} on this phone and starts fresh. Only do this if the app cannot open at all.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete everything',
          style: 'destructive',
          onPress: () =>
            Alert.alert('Are you sure?', 'Your tasks, notes, journal, budgets and gratitude entries on this phone will be gone.', [
              { text: 'Keep my data', style: 'cancel' },
              {
                text: 'Yes, delete and restart',
                style: 'destructive',
                onPress: async () => {
                  setBusy(true);
                  try {
                    await deleteDatabaseAsync(DATABASE_NAME);
                  } catch (e) {
                    recordError(e, 'reset-database');
                  }
                  clearErrorLog();
                  setBusy(false);
                  onRestart();
                },
              },
            ]),
        },
      ],
    );
  };

  return (
    <View style={styles.screen}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.subtitle}>
        Your entries are safe on this phone. Copy the details below and send them to the developer, then try again.
      </Text>
      <View style={styles.steps}>
        {(Object.keys(state.steps) as StartupStep[]).map((s) => (
          <View key={s} style={styles.stepRow}>
            <Text style={[styles.stepMark, { color: statusColor(state.steps[s]) }]}>{statusMark(state.steps[s])}</Text>
            <Text style={styles.stepLabel}>{stepLabel(s)}</Text>
          </View>
        ))}
      </View>
      <ScrollView style={styles.card} contentContainerStyle={{ padding: 14 }}>
        <Text selectable style={styles.mono}>
          {detail || 'No error text was recorded yet. The app is still waiting on one of the steps above — tap Try again, and if it keeps happening send this screen to the developer.'}
        </Text>
      </ScrollView>
      <View style={styles.row}>
        <Pressable onPress={copy} accessibilityRole="button" style={[styles.button, styles.rowButton, styles.secondary, { marginRight: 10 }]}>
          <Text style={[styles.buttonText, { color: COLORS.brand }]}>Copy details</Text>
        </Pressable>
        <Pressable onPress={share} accessibilityRole="button" style={[styles.button, styles.rowButton, styles.secondary]}>
          <Text style={[styles.buttonText, { color: COLORS.brand }]}>Share</Text>
        </Pressable>
      </View>
      <Pressable onPress={onRestart} disabled={busy} accessibilityRole="button" style={[styles.button, styles.primary]}>
        <Text style={[styles.buttonText, { color: '#FFFFFF' }]}>Try again</Text>
      </Pressable>
      {dbFailed ? (
        <Pressable onPress={reset} disabled={busy} accessibilityRole="button" style={[styles.button, { marginTop: 10 }]}>
          <Text style={[styles.buttonText, { color: COLORS.danger }]}>Reset app data (last resort)</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function statusMark(status: StepStatus | undefined): string {
  if (status === 'ok') return '✓';
  if (status === 'failed') return '✗';
  return '…';
}

function statusColor(status: StepStatus | undefined): string {
  if (status === 'ok') return COLORS.ok;
  if (status === 'failed') return COLORS.danger;
  return COLORS.inkSoft;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.background, paddingHorizontal: 20, paddingTop: 64, paddingBottom: 24 },
  title: { fontSize: 24, fontWeight: '700', color: COLORS.ink, marginBottom: 8 },
  subtitle: { fontSize: 15, color: COLORS.inkSoft, lineHeight: 21, marginBottom: 16 },
  steps: { marginBottom: 12 },
  stepRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 3 },
  stepMark: { width: 24, fontSize: 16, fontWeight: '700' },
  stepLabel: { fontSize: 14, color: COLORS.ink },
  card: { flex: 1, backgroundColor: COLORS.card, borderRadius: 18, marginBottom: 14 },
  mono: { fontSize: 12, color: COLORS.ink, fontFamily: 'monospace', lineHeight: 17 },
  row: { flexDirection: 'row', marginBottom: 10 },
  button: { height: 50, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  rowButton: { flex: 1 },
  primary: { backgroundColor: COLORS.brand },
  secondary: { backgroundColor: COLORS.brandTint },
  buttonText: { fontSize: 15, fontWeight: '600' },
});
