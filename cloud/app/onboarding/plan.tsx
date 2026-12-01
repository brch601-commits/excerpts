import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/ui/Button';
import { Txt } from '@/components/ui/Typography';
import { useCheckout } from '@/hooks/useCheckout';
import { PREMIUM } from '@/services/premium';
import { useAccount } from '@/state/AccountProvider';
import { useApp } from '@/state/AppProvider';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * The Free / Plus choice, shown once right after setup and before the
 * dashboard. Free is the whole app on this phone; Plus ($5 / month) adds
 * cloud sync, partners / helpmates and video. Pay on the hosted checkout
 * (cards, Google Pay, Apple Pay) or continue free and decide later.
 */
export default function PlanChoiceScreen() {
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { updateSettings } = useApp();
  const { isPremium, configured, user } = useAccount();
  const { subscribe, checkingOut, confirming, status } = useCheckout();

  useEffect(() => {
    updateSettings({ plan_prompt_done: true }).catch(() => undefined);
  }, [updateSettings]);

  const goHome = () => router.replace('/(tabs)');

  const choosePlus = async () => {
    const outcome = await subscribe();
    if (outcome === 'active') goHome();
  };

  const line = (text: string, on = true) => (
    <View key={text} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Feather name={on ? 'check' : 'minus'} size={14} color={on ? theme.colors.success : theme.colors.textTertiary} />
      <Txt variant="label" tone={on ? 'primary' : 'tertiary'} style={{ flex: 1 }}>
        {text}
      </Txt>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: 'rgba(23,21,31,0.55)', justifyContent: 'flex-end' }}>
      <View style={{ backgroundColor: theme.colors.background, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 18, paddingBottom: insets.bottom + 16, maxHeight: '94%' }}>
        <View style={{ alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: theme.colors.border, marginBottom: 14 }} />
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, gap: 14 }} showsVerticalScrollIndicator={false}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <BrandMark size={40} />
            <View style={{ flex: 1 }}>
              <Txt variant="title">Choose your plan</Txt>
              <Txt variant="label" tone="secondary">
                You can change this any time in Settings → Plans.
              </Txt>
            </View>
          </View>

          <Pressable onPress={goHome} accessibilityRole="button" style={{ backgroundColor: theme.colors.surface, borderRadius: theme.radius.card, padding: 16, borderWidth: 1, borderColor: theme.colors.border, gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
              <Txt variant="heading">Free</Txt>
              <Txt variant="label" tone="secondary">
                $0 · on this phone
              </Txt>
            </View>
            {line('Tasks with timers, planned vs actual times')}
            {line('Notes, journal with voice and photos, budgets')}
            {line('Morning plan, evening wrap-up, My Gratitude Fortress')}
            {line('Cloud sync, several devices, restore on a new phone', false)}
            {line('Accountability partner / helpmate, joint lists, video', false)}
          </Pressable>

          <View style={{ backgroundColor: theme.colors.surfaceTint, borderRadius: theme.radius.card, padding: 16, borderWidth: 1, borderColor: theme.colors.accent, gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
              <Txt variant="heading">Plus</Txt>
              <Txt variant="label" tone="secondary">
                {PREMIUM.priceLabel}
              </Txt>
            </View>
            {line('Everything in Free')}
            {line('Background cloud sync — every device, always up to date')}
            {line('Restore everything on a new phone by signing in')}
            {line('An accountability partner or helpmate: progress, shared list, tick-off, joint list')}
            {line('Video in the journal, kept in your private cloud')}
            {line('Cancel any time; runs to the end of the month')}
          </View>

          {status ? (
            <Txt variant="label" tone="secondary">
              {status}
            </Txt>
          ) : null}

          <View style={{ gap: 8, marginTop: 4 }}>
            {isPremium ? (
              <Button label="Continue with Plus" icon="cloud" size="lg" fullWidth onPress={goHome} />
            ) : (
              <Button
                label={user ? `Get Plus — ${PREMIUM.priceLabel}` : 'Sign in to get Plus'}
                icon="cloud"
                size="lg"
                fullWidth
                loading={checkingOut || confirming}
                disabled={!configured}
                onPress={choosePlus}
              />
            )}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
              <Feather name="credit-card" size={12} color={theme.colors.textTertiary} />
              <Txt variant="caption" tone="tertiary" align="center">
                {configured ? PREMIUM.paymentMethodsLabel : 'Checkout is not set up on this build yet'}
              </Txt>
            </View>
            {!isPremium ? <Button label="Continue with Free" variant="secondary" size="lg" fullWidth onPress={goHome} disabled={checkingOut || confirming} /> : null}
          </View>
        </ScrollView>
      </View>
    </View>
  );
}
