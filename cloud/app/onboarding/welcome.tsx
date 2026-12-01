import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { Image, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/ui/Button';
import { Txt } from '@/components/ui/Typography';
import { useTheme } from '@/theme/ThemeProvider';

const hero = require('../../assets/images/excerpts-welcome-hero.png');

const FEATURES: { icon: string; text: string }[] = [
  { icon: 'check-square', text: 'Daily tasks with planned times, one-tap countdowns and red overtime tracking' },
  { icon: 'users', text: 'An accountability partner who sees your progress, and a helpmate who can tick things off and share a joint list' },
  { icon: 'edit-3', text: 'Rich notes and a journal with voice clips, photos and video' },
  { icon: 'credit-card', text: 'A budget for every day, with each expense logged' },
  { icon: 'zap', text: '370 discipline quotes, a new one every morning' },
  { icon: 'star', text: 'Three gratitudes each evening, a verdict on your day, and My Gratitude Fortress each month' },
  { icon: 'cloud', text: 'Works offline; syncs across your devices with Plus' },
];

export default function WelcomeScreen() {
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const heroWidth = width - 40;

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 20, paddingHorizontal: 20 }}>
      <View style={{ flex: 1, gap: 18 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <BrandMark size={44} />
          <Txt variant="title">Excerpts</Txt>
        </View>
        <Image source={hero} style={{ width: heroWidth, height: heroWidth * 0.72, borderRadius: 28 }} resizeMode="cover" accessibilityLabel="Excerpts illustration" />
        <View style={{ gap: 6 }}>
          <Txt variant="display">Your day, kept.</Txt>
          <Txt variant="body" tone="secondary">
            Plan the day, keep your word to yourself, and have someone in your corner. Time each task, write and record, keep the budget, and end every day knowing how it really went.
          </Txt>
        </View>
        <View style={{ gap: 10 }}>
          {FEATURES.map((f) => (
            <View key={f.icon} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: theme.colors.surfaceTint, alignItems: 'center', justifyContent: 'center' }}>
                <Feather name={f.icon} size={15} color={theme.colors.accentStrong} />
              </View>
              <Txt variant="label" style={{ flex: 1 }}>
                {f.text}
              </Txt>
            </View>
          ))}
        </View>
      </View>
      <View style={{ gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'center' }}>
          <Feather name="cloud" size={13} color={theme.colors.textTertiary} />
          <Txt variant="caption" tone="tertiary">
            offline-first · fingerprint, face or password lock · private storage
          </Txt>
        </View>
        <Button label="Get Started" iconRight="arrow-right" size="lg" fullWidth onPress={() => router.push('/onboarding/setup')} />
      </View>
    </View>
  );
}
