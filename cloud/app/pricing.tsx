import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';

import { Button, IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Screen } from '@/components/ui/Screen';
import { TextField } from '@/components/ui/TextField';
import { Txt } from '@/components/ui/Typography';
import { useCheckout } from '@/hooks/useCheckout';
import { redeemActivationCode } from '@/services/account';
import { hapticSuccess, hapticWarning } from '@/services/haptics';
import { PREMIUM, formatCodeForDisplay } from '@/services/premium';
import { useAccount } from '@/state/AccountProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { formatDayLong } from '@/utils/dates';

/**
 * Free vs Plus. Free is the whole app on this phone. Plus ($5 / month) adds
 * background cloud sync, every device, restore to a new phone, accountability
 * partners / helpmates and video in the journal. Payment happens on the
 * hosted checkout page (Paystack or Stripe — cards, Google Pay, Apple Pay);
 * the server confirms it and the plan turns on here within seconds.
 */
export default function PricingScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { user, isPremium, premiumUntil, profile, refreshProfile, syncNow, configured } = useAccount();
  const paysWith = PREMIUM.paymentMethodsLabel;

  const { subscribe, checkingOut, confirming, status, setStatus } = useCheckout();
  const [code, setCode] = useState('');
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);

  const feature = (icon: string, text: string, included = true) => (
    <View key={text} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Feather name={included ? 'check' : icon} size={15} color={included ? theme.colors.success : theme.colors.textTertiary} />
      <Txt variant="label" tone={included ? 'primary' : 'tertiary'} style={{ flex: 1 }}>
        {text}
      </Txt>
    </View>
  );

  const redeem = async () => {
    setCodeError(null);
    setCodeBusy(true);
    try {
      const until = await redeemActivationCode(code);
      hapticSuccess();
      setCode('');
      await refreshProfile();
      setStatus(`Code accepted. Plus is active until ${formatDayLong(until)}.`);
      syncNow().catch(() => undefined);
    } catch (e) {
      hapticWarning();
      setCodeError(e instanceof Error ? e.message : 'That code is not valid.');
    } finally {
      setCodeBusy(false);
    }
  };

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <IconButton icon="arrow-left" onPress={() => router.back()} accessibilityLabel="Back" />
        <View style={{ flex: 1 }}>
          <Txt variant="display">Plans</Txt>
          <Txt variant="label" tone="secondary">
            Everything works on this phone for free. Plus keeps it in the cloud.
          </Txt>
        </View>
      </View>

      {isPremium ? (
        <Card variant="navy">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' }}>
              <Feather name="cloud" size={20} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <Txt variant="heading" style={{ color: '#FFFFFF' }}>
                Plus is active
              </Txt>
              <Txt variant="caption" style={{ color: 'rgba(255,255,255,0.72)' }}>
                Until {premiumUntil ? formatDayLong(premiumUntil) : '—'}
                {profile?.premium_source ? ` · via ${profile.premium_source}` : ''}
              </Txt>
            </View>
          </View>
        </Card>
      ) : null}

      <Card>
        <Txt variant="micro" tone="secondary" style={{ marginBottom: 8 }}>
          Free
        </Txt>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, marginBottom: 12 }}>
          <Txt variant="display">$0</Txt>
          <Txt variant="label" tone="secondary">
            forever, on this phone
          </Txt>
        </View>
        <View style={{ gap: 8 }}>
          {feature('check', 'Tasks, timers and alarms')}
          {feature('check', 'Notes, checklists, voice clips and photos')}
          {feature('check', 'Journal, budgets, insights, evening wrap-up')}
          {feature('check', 'My Gratitude Fortress')}
          {feature('check', 'Works fully offline')}
          {feature('cloud-off', 'Cloud sync and multi-device', false)}
          {feature('users', 'Accountability partner / helpmate and joint lists', false)}
          {feature('video', 'Video in the journal', false)}
        </View>
      </Card>

      <Card variant="tint">
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <Txt variant="micro" tone="secondary">
            Plus
          </Txt>
          <View style={{ backgroundColor: theme.colors.navPill, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 }}>
            <Txt variant="micro" tone="inherit" style={{ color: theme.colors.navIcon }}>
              Recommended
            </Txt>
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, marginBottom: 12 }}>
          <Txt variant="display">{PREMIUM.priceLabel.split(' ')[0]}</Txt>
          <Txt variant="label" tone="secondary">
            {PREMIUM.priceLabel.replace(/^\S+\s*/, '')}
          </Txt>
        </View>
        <View style={{ gap: 8 }}>
          {feature('check', 'Everything in Free')}
          {feature('check', 'Background sync whenever you are online — nothing ever waits for the network')}
          {feature('check', 'Use on all your phones and tablets, always up to date')}
          {feature('check', 'Restore everything on a new phone by signing in')}
          {feature('check', 'Photos, voice clips and videos kept in your own private cloud storage')}
          {feature('check', 'An accountability partner or helpmate: progress, shared lists, tick-off, joint lists')}
          {feature('check', 'Cancel any time; the plan runs to the end of the month')}
        </View>
        <View style={{ marginTop: 16, gap: 8 }}>
          <Button label={isPremium ? 'Extend by a month' : user ? `Get Plus — ${PREMIUM.priceLabel}` : 'Sign in to get Plus'} icon="cloud" size="lg" fullWidth loading={checkingOut || confirming} disabled={!configured} onPress={subscribe} />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
            <Feather name="credit-card" size={12} color={theme.colors.textTertiary} />
            <Txt variant="caption" tone="tertiary" align="center">
              {paysWith}
            </Txt>
          </View>
          {confirming ? (
            <Txt variant="caption" tone="secondary" align="center">
              Waiting for the payment confirmation…
            </Txt>
          ) : null}
        </View>
      </Card>

      {status ? (
        <Card variant="outline">
          <Txt variant="label">{status}</Txt>
        </Card>
      ) : null}

      <Card>
        <Txt variant="heading" style={{ marginBottom: 4 }}>
          Have an activation code?
        </Txt>
        <Txt variant="caption" tone="secondary" style={{ marginBottom: 10 }}>
          Codes look like EXC-XXXXXXXX-XXXX-XXXXXXXX. They are checked on the server and apply to your account on every device.
        </Txt>
        <TextField value={code} onChangeText={(v) => setCode(formatCodeForDisplay(v))} placeholder="EXC-…" autoCapitalize="characters" error={codeError ?? undefined} />
        <Button label="Redeem" icon="key" size="sm" variant="secondary" loading={codeBusy} disabled={!user || code.trim().length < 20} onPress={redeem} style={{ marginTop: 8, alignSelf: 'flex-start' }} />
      </Card>

      <Txt variant="caption" tone="tertiary" align="center">
        {PREMIUM.supportEmail ? `Questions? ${PREMIUM.supportEmail}` : 'Payments are handled on a secure checkout page; the app never sees your card.'}
      </Txt>
    </Screen>
  );
}
