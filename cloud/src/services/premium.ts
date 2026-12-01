import * as Crypto from 'expo-crypto';

import premiumConfig from '@/config/premium.json';
import type { AppSettings, DateKey } from '@/types';
import { isValidDateKey } from '@/utils/dates';

/**
 * Cloud-backup plan ("$5 per month") unlocked with an activation code.
 *
 * No payment processor exists inside the app (and the app has no internet
 * permission), so the flow is: the buyer pays through PAYMENT_URL (any payment
 * page you own), you generate a code with `node tools/make-activation-code.js`
 * and send it to them, they type it into the Upgrade screen. Codes are
 * self-validating — no server is contacted.
 *
 * Code format:  EXC-YYYYMMDD-NNNN-SSSSSSSS
 *   YYYYMMDD  the day the plan expires
 *   NNNN      a random nonce
 *   SSSSSSSS  first 8 hex chars of SHA-256(secret | YYYYMMDD | NNNN)
 */

export const PREMIUM = {
  priceLabel: premiumConfig.priceLabel,
  months: premiumConfig.months,
  paymentUrl: premiumConfig.paymentUrl,
  supportEmail: premiumConfig.supportEmail,
  /** Shown under the Get Plus button; the hosted checkout offers whichever the server's provider supports. */
  paymentMethodsLabel: 'Pay with Google Pay, Apple Pay or a card on a secure checkout page',
} as const;

const SECRET = premiumConfig.licenseSecret;

export function isPremiumActive(settings: Pick<AppSettings, 'premium_until'>, today: DateKey): boolean {
  return !!settings.premium_until && isValidDateKey(settings.premium_until) && settings.premium_until >= today;
}

export function normalizeCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/^EXC/, '');
}

async function signature(expiryDigits: string, nonce: string): Promise<string> {
  const hex = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${SECRET}|${expiryDigits}|${nonce}`);
  return hex.slice(0, 8).toUpperCase();
}

export type CodeCheck =
  | { ok: true; expires: DateKey }
  | { ok: false; reason: 'format' | 'signature' | 'expired' };

/** Validates an activation code offline and returns the expiry date it carries. */
export async function checkActivationCode(raw: string, today: DateKey): Promise<CodeCheck> {
  const compact = normalizeCode(raw); // YYYYMMDDNNNNSSSSSSSS
  if (!/^\d{8}[A-Z0-9]{4}[A-F0-9]{8}$/.test(compact)) return { ok: false, reason: 'format' };
  const expiryDigits = compact.slice(0, 8);
  const nonce = compact.slice(8, 12);
  const sig = compact.slice(12, 20);
  const expected = await signature(expiryDigits, nonce);
  if (sig !== expected) return { ok: false, reason: 'signature' };
  const expires: DateKey = `${expiryDigits.slice(0, 4)}-${expiryDigits.slice(4, 6)}-${expiryDigits.slice(6, 8)}`;
  if (!isValidDateKey(expires)) return { ok: false, reason: 'format' };
  if (expires < today) return { ok: false, reason: 'expired' };
  return { ok: true, expires };
}

export function formatCodeForDisplay(raw: string): string {
  const compact = normalizeCode(raw);
  if (compact.length !== 20) return raw;
  return `EXC-${compact.slice(0, 8)}-${compact.slice(8, 12)}-${compact.slice(12, 20)}`;
}
