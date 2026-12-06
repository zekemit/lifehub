import { useState } from 'react';
import { ApiError, type AutoRecharge, type CreditBalance, type Pack } from '../lib/api';
import { creditsLabel, formatCents } from '../lib/format';
import { Alert, Button, Card, Modal, cx } from './ui';

/** Monthly auto-recharge spend caps the member can pick (the Worker accepts any whole cent amount from the pack price to $500). */
export const CAP_CHOICES_CENTS = [2000, 5000, 10000, 20000] as const;

export interface TopUpPanelProps {
  balance: CreditBalance;
  reason?: string | undefined;
  buying: Pack['sku'] | null;
  error: string | null;
  autoRechargeBusy: boolean;
  /** Where Stripe sent the member back: shows a short confirmation. */
  returned?: 'success' | 'canceled' | null;
  onBuy: (sku: Pack['sku']) => void;
  onAutoRecharge: (settings: { enabled: boolean; pack_sku: Pack['sku']; monthly_cap_cents: number }) => void;
}

export function TopUpPanel({ balance, reason, buying, error, autoRechargeBusy, returned, onBuy, onAutoRecharge }: TopUpPanelProps) {
  const auto: AutoRecharge | null = balance.auto_recharge;
  const [sku, setSku] = useState<Pack['sku']>(auto?.pack_sku ?? 'pack_10');
  const [cap, setCap] = useState<number>(auto?.monthly_cap_cents ?? 2000);
  const pack = balance.packs.find((p) => p.sku === sku);
  const capChoices = CAP_CHOICES_CENTS.filter((c) => pack === undefined || c >= pack.price_cents);
  return (
    <div className="flex flex-col gap-4">
      {reason ? <Alert tone="warn">{reason}</Alert> : null}
      {returned === 'success' ? <Alert tone="info">Thanks. Your credits land in a few seconds.</Alert> : null}
      {returned === 'canceled' ? <Alert tone="info">Checkout was canceled. Nothing was charged.</Alert> : null}
      <p className="text-sm text-slate-600 dark:text-slate-400">
        You have <strong>{creditsLabel(balance.balance)}</strong>: {balance.subscription_credits} monthly (they renew) and {balance.purchased_credits} purchased (they never expire). Monthly credits are used first.
      </p>
      <ul className="flex flex-col gap-2" aria-label="Credit packs">
        {balance.packs.map((p) => (
          <li key={p.sku}>
            <Card className="flex items-center justify-between gap-3">
              <div>
                <p className="font-semibold">{p.credits} credits</p>
                <p className="text-xs text-slate-500">{formatCents(p.price_cents)} · never expire</p>
              </div>
              <Button busy={buying === p.sku} disabled={buying !== null && buying !== p.sku} onClick={() => onBuy(p.sku)} aria-label={`Buy ${p.credits} credits for ${formatCents(p.price_cents)}`}>
                Buy {formatCents(p.price_cents)}
              </Button>
            </Card>
          </li>
        ))}
      </ul>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <fieldset className="flex flex-col gap-3 rounded-2xl p-3 ring-1 ring-slate-200 dark:ring-slate-800" disabled={autoRechargeBusy}>
        <legend className="px-1 text-sm font-semibold">Auto-recharge</legend>
        <p className="text-xs text-slate-500">When a card needs credits you do not have, we buy this pack with the card you saved at checkout, up to your monthly limit. Your card number stays with Stripe.</p>
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>Pack</span>
          <select className="min-h-11 rounded-lg bg-white px-2 ring-1 ring-slate-300 dark:bg-slate-800 dark:ring-slate-600" value={sku} onChange={(e) => setSku(e.target.value as Pack['sku'])}>
            {balance.packs.map((p) => (
              <option key={p.sku} value={p.sku}>{`${p.credits} credits · ${formatCents(p.price_cents)}`}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center justify-between gap-3 text-sm">
          <span>Monthly limit</span>
          <select className="min-h-11 rounded-lg bg-white px-2 ring-1 ring-slate-300 dark:bg-slate-800 dark:ring-slate-600" value={capChoices.includes(cap as never) ? cap : (capChoices[0] ?? cap)} onChange={(e) => setCap(Number(e.target.value))}>
            {capChoices.map((c) => (
              <option key={c} value={c}>{formatCents(c)}</option>
            ))}
          </select>
        </label>
        <div className="flex items-center justify-between gap-3">
          <span className={cx('text-sm', auto?.enabled ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'text-slate-600 dark:text-slate-400')}>
            {auto === null ? 'Not available' : auto.enabled ? `On · ${formatCents(auto.spent_this_month_cents)} of ${formatCents(auto.monthly_cap_cents)} used this month` : 'Off'}
          </span>
          <Button
            variant={auto?.enabled ? 'secondary' : 'primary'}
            busy={autoRechargeBusy}
            disabled={auto === null}
            onClick={() => onAutoRecharge({ enabled: auto?.enabled !== true, pack_sku: sku, monthly_cap_cents: capChoices.includes(cap as never) ? cap : (capChoices[0] ?? cap) })}
          >
            {auto?.enabled ? 'Turn off' : 'Turn on'}
          </Button>
        </div>
        {auto !== null && !auto.has_payment_method ? <p className="text-xs text-slate-500">Buy a pack first so Stripe can save your card, then turn this on.</p> : null}
      </fieldset>
    </div>
  );
}

/** Wraps the panel in the modal and wires it to the API. */
export function TopUpModal({ open, onClose, balance, reason, returned, api, onChanged }: {
  open: boolean;
  onClose: () => void;
  balance: CreditBalance | null;
  reason?: string | undefined;
  returned?: 'success' | 'canceled' | null;
  api: { checkout: (sku: Pack['sku']) => Promise<{ checkout_url: string }>; autoRecharge: (s: { enabled: boolean; pack_sku?: Pack['sku']; monthly_cap_cents?: number }) => Promise<unknown> };
  onChanged: () => void;
}) {
  const [buying, setBuying] = useState<Pack['sku'] | null>(null);
  const [autoBusy, setAutoBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal open={open} title="Top up credits" onClose={onClose}>
      {balance === null ? (
        <Alert tone="error">Your balance could not be loaded. Close this and try again.</Alert>
      ) : (
        <TopUpPanel
          balance={balance}
          reason={reason}
          returned={returned ?? null}
          buying={buying}
          error={error}
          autoRechargeBusy={autoBusy}
          onBuy={(sku) => {
            setError(null);
            setBuying(sku);
            api.checkout(sku).then(
              (s) => {
                window.location.assign(s.checkout_url);
              },
              (err: unknown) => {
                setBuying(null);
                setError(err instanceof ApiError ? err.message : 'Checkout could not start. Try again.');
              },
            );
          }}
          onAutoRecharge={(settings) => {
            setError(null);
            setAutoBusy(true);
            api.autoRecharge(settings).then(
              () => {
                setAutoBusy(false);
                onChanged();
              },
              (err: unknown) => {
                setAutoBusy(false);
                setError(err instanceof ApiError ? err.message : 'That setting could not be saved.');
              },
            );
          }}
        />
      )}
    </Modal>
  );
}
