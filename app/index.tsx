import { Redirect } from 'expo-router';
import React from 'react';

import { useApp } from '@/state/AppProvider';

export default function Index() {
  const { profile } = useApp();
  if (profile?.onboarding_completed === 1) {
    return <Redirect href="/(tabs)" />;
  }
  return <Redirect href="/onboarding/welcome" />;
}
