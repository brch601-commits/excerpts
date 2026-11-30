import { Redirect } from 'expo-router';
import React from 'react';

import { useAccount } from '@/state/AccountProvider';
import { useApp } from '@/state/AppProvider';

/**
 * Entry: signed out → sign-in; signed in but not set up → onboarding; else the app.
 * An unconfigured build (no cloud settings) skips sign-in so the app still works.
 */
export default function Index() {
  const { profile } = useApp();
  const { configured, ready, session, recovery } = useAccount();
  if (configured && !ready) return null;
  if (configured && !session) return <Redirect href="/auth/sign-in" />;
  if (recovery) return <Redirect href="/auth/reset" />;
  if (profile?.onboarding_completed === 1) return <Redirect href="/(tabs)" />;
  return <Redirect href="/onboarding/welcome" />;
}
