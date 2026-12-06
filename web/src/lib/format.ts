/** web/src/lib/format.ts — small, pure formatting helpers (no DOM, no React), so they are unit-tested directly. */

/** 29,900 cents -> "$299"; 1,250 -> "$12.50". Whole dollars drop the cents. */
export function formatCents(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.round(cents));
  const dollars = Math.floor(abs / 100);
  const rest = abs % 100;
  return `${sign}$${dollars.toLocaleString('en-US')}${rest === 0 ? '' : `.${String(rest).padStart(2, '0')}`}`;
}

/** 0.25 -> "$0.25"; 1.25 -> "$1.25" (model-spend caps are always shown to the cent). */
export const formatUsd = (usd: number): string => `$${usd.toFixed(2)}`;

export const creditsLabel = (n: number): string => `${n} credit${n === 1 ? '' : 's'}`;

/** When a card expires, in the member's words. Days are counted on the calendar (UTC), so 20:00 tonight is "today", not "tomorrow". */
export function relativeDays(iso: string | null, now: Date): string | null {
  if (iso === null) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  if (t < now.getTime()) return 'expired';
  const day = (ms: number): number => {
    const d = new Date(ms);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  };
  const days = Math.round((day(t) - day(now.getTime())) / 86_400_000);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  return `in ${days} days`;
}

/** "h_ab12cd@in.example" -> its two halves, for display next to the copy button. */
export const splitAddress = (address: string): { local: string; domain: string } => {
  const at = address.lastIndexOf('@');
  return at < 0 ? { local: address, domain: '' } : { local: address.slice(0, at), domain: address.slice(at + 1) };
};

/** Only http(s) URLs are ever put in an href or an iframe src. Anything else (javascript:, data:) is refused. */
export function safeHttpUrl(value: string | null | undefined): string | null {
  if (typeof value !== 'string' || value === '') return null;
  try {
    const u = new URL(value, 'https://placeholder.invalid');
    return u.protocol === 'https:' || u.protocol === 'http:' ? value : null;
  } catch {
    return null;
  }
}

/** The week the Sunday receipt covers: "Week of Nov 23". */
export function weekLabel(weekStart: string): string {
  const d = new Date(`${weekStart}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? weekStart : `Week of ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}`;
}
