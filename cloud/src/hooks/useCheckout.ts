import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert } from 'react-native';

import { AccountError, createCheckout, openCheckout } from '@/services/account';
import { hapticSuccess, hapticWarning } from '@/services/haptics';
import { useAccount } from '@/state/AccountProvider';
import { formatDayLong } from '@/utils/dates';

export type CheckoutOutcome = 'active' | 'pending' | 'closed' | 'sign-in' | 'error';

/**
 * The Plus checkout, shared by the Plans screen and the first-run plan choice:
 * the server creates a hosted checkout page (Paystack or Stripe — cards, and
 * Google Pay / Apple Pay where the wallet exists), the browser opens it, and
 * when it returns we poll the profile until the webhook has flipped the plan.
 */
export function useCheckout() {
  const router = useRouter();
  const { user, refreshProfile, syncNow } = useAccount();
  const [checkingOut, setCheckingOut] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  /** After the browser returns, the webhook may take a few seconds to land. */
  const confirmPayment = useCallback(async (): Promise<boolean> => {
    setConfirming(true);
    try {
      for (let i = 0; i < 8; i++) {
        const p = await refreshProfile();
        if (p?.premium_until && p.premium_until >= new Date().toISOString().slice(0, 10)) {
          hapticSuccess();
          setStatus(`Plus is active until ${formatDayLong(p.premium_until)}. Syncing now…`);
          syncNow().catch(() => undefined);
          return true;
        }
        await new Promise((r) => setTimeout(r, 2500));
      }
      setStatus('Payment not confirmed yet. If you completed it, check again in a minute — the confirmation can take a moment to arrive.');
      return false;
    } finally {
      setConfirming(false);
    }
  }, [refreshProfile, syncNow]);

  const subscribe = useCallback(async (): Promise<CheckoutOutcome> => {
    if (!user) {
      router.push('/auth/sign-in');
      return 'sign-in';
    }
    setStatus(null);
    setCheckingOut(true);
    try {
      const { url } = await createCheckout();
      const outcome = await openCheckout(url);
      if (outcome === 'returned') return (await confirmPayment()) ? 'active' : 'pending';
      setStatus('Checkout closed. You can come back any time from Settings → Plans.');
      return 'closed';
    } catch (e) {
      hapticWarning();
      const message = e instanceof AccountError ? e.message : 'Could not open checkout.';
      Alert.alert('Checkout', message);
      return 'error';
    } finally {
      setCheckingOut(false);
    }
  }, [user, router, confirmPayment]);

  return { subscribe, confirmPayment, checkingOut, confirming, status, setStatus };
}
