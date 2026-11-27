const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);

/**
 * mm:ss for anything under an hour, h:mm:ss above. Negative input is clamped
 * to zero; callers format overtime separately with a leading "+".
 */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}:${pad(m)}:${pad(sec)}`;
  return `${pad(m)}:${pad(sec)}`;
}

/** "+04:18" red overtime badge text */
export function formatOvertime(seconds: number): string {
  return `+${formatDuration(seconds)}`;
}

/** Compact human duration: "1h 15m", "45m", "30s" */
export function formatDurationHuman(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  if (s < 60) return `${s}s`;
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}

/** "00:30" / "01:15" allocation picker display from seconds */
export function formatAllocation(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${pad(h)}:${pad(m)}`;
}

export function allocationToSeconds(hours: number, minutes: number): number {
  const h = Number.isFinite(hours) ? Math.max(0, Math.floor(hours)) : 0;
  const m = Number.isFinite(minutes) ? Math.max(0, Math.min(59, Math.floor(minutes))) : 0;
  return h * 3600 + m * 60;
}

const symbolFallback: Record<string, string> = {
  USD: '$',
  EUR: '€',
  GBP: '£',
  NGN: '₦',
  JPY: '¥',
  INR: '₹',
  KES: 'KSh',
  GHS: 'GH₵',
  ZAR: 'R',
  CAD: 'CA$',
  AUD: 'A$',
  BRL: 'R$',
  CNY: '¥',
};

export const CURRENCY_OPTIONS = Object.keys(symbolFallback);

export function currencySymbol(code: string): string {
  return symbolFallback[code] ?? code;
}

export function formatMoney(amount: number, currency: string, opts?: { compact?: boolean }): string {
  const value = Number.isFinite(amount) ? amount : 0;
  try {
    const formatter = new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: opts?.compact && Math.abs(value) >= 1000 ? 0 : 2,
      minimumFractionDigits: opts?.compact ? 0 : 2,
    });
    return formatter.format(value);
  } catch {
    const fixed = value.toFixed(opts?.compact ? 0 : 2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return `${currencySymbol(currency)}${fixed}`;
  }
}

export function formatNumber(n: number): string {
  try {
    return new Intl.NumberFormat().format(n);
  } catch {
    return `${n}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
}

export function formatPercent(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${Math.round(value)}%`;
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/** Safe percentage: returns null when the denominator is zero. */
export function safePercent(numerator: number, denominator: number): number | null {
  if (!denominator || denominator <= 0) return null;
  return clamp((numerator / denominator) * 100, 0, 100);
}

export function parseAmount(input: string): number {
  const cleaned = input.replace(/[^0-9.,-]/g, '').replace(/,/g, '');
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'E';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function greetingForHour(hour: number): string {
  if (hour < 5) return 'Still going';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  if (hour < 21) return 'Good evening';
  return 'Winding down';
}
