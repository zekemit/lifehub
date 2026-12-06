import { useState } from 'react';
import { useApp } from '../app/context';
import { Alert, Badge, Button, Card, RemoteView } from '../components/ui';
import { ApiError, type CreditBalance, type InboxSetup, type Me, type SyncSummary } from '../lib/api';
import { creditsLabel, formatCents } from '../lib/format';
import { useRemote } from '../lib/hooks';
import { navigate } from '../lib/router';
import type { Remote } from '../lib/remote';

export const GUARANTEES: ReadonlyArray<{ title: string; body: string }> = [
  { title: 'Redacted before any AI', body: 'SSNs, account and card numbers are masked before a model sees anything. We keep the last four digits.' },
  { title: 'One-time codes are dropped', body: 'Passwords, PINs and one-time codes in your mail are quarantined, never stored in readable form and never sent to a model.' },
  { title: 'You approve every step', body: 'Cards are private until you tap. Nothing is booked, paid or sent for you; the last step is a link you open yourself.' },
  { title: 'Encrypted vault', body: 'Your documents are encrypted with a key unique to your household.' },
];

export interface SettingsPanelProps {
  me: Remote<Me>;
  setup: Remote<InboxSetup>;
  credits: Remote<CreditBalance>;
  syncing: boolean;
  syncResult: SyncSummary | null;
  syncMessage: string | null;
  onSync: () => void;
  onOpenTopUp: () => void;
  onRetry: () => void;
  onSignOut: () => void;
  signingOut: boolean;
}

export function SettingsPanel({ me, setup, credits, syncing, syncResult, syncMessage, onSync, onOpenTopUp, onRetry, onSignOut, signingOut }: SettingsPanelProps) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-extrabold tracking-tight">Settings</h1>

      <Card className="flex flex-col gap-2">
        <h2 className="text-base font-bold">Your privacy</h2>
        <ul className="flex flex-col gap-3">
          {GUARANTEES.map((g) => (
            <li key={g.title}>
              <p className="text-sm font-semibold">{g.title}</p>
              <p className="text-sm text-slate-600 dark:text-slate-400">{g.body}</p>
            </li>
          ))}
        </ul>
      </Card>

      <Card className="flex flex-col gap-3">
        <h2 className="text-base font-bold">Inbox</h2>
        <RemoteView state={setup} onRetry={onRetry} loadingLines={3}>
          {(s) => (
            <>
              <p className="break-all text-sm"><span className="text-slate-500">Forwarding address: </span><code>{s.forwarding_address}</code></p>
              <p className="text-sm" data-testid="forwarding-status">{s.forwarding_verified_at !== null ? <Badge tone="good">Forwarding verified</Badge> : <Badge tone="warn">Forwarding not verified yet</Badge>}</p>
              <p className="text-xs text-slate-500">{s.triage_dropped_bulk_count} promotional emails skipped so far.</p>
              {s.gmail_connected ? (
                <>
                  <Button variant="secondary" busy={syncing} onClick={onSync}>Sync Gmail now</Button>
                  {syncResult !== null ? <Alert tone="info">Read {syncResult.seen} messages: {syncResult.ingested} new, {syncResult.duplicates} already had, {syncResult.dropped_bulk} promotions skipped.{syncResult.has_more ? ' There is more; sync again.' : ''}</Alert> : null}
                </>
              ) : s.gmail_oauth_enabled ? (
                <a href="/api/auth/google/gmail-connect" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-slate-300">Connect Gmail</a>
              ) : (
                <Badge>Native Gmail OAuth — Coming after Google CASA audit</Badge>
              )}
              {syncMessage ? <Alert tone="warn">{syncMessage}</Alert> : null}
            </>
          )}
        </RemoteView>
      </Card>

      <Card className="flex flex-col gap-3">
        <h2 className="text-base font-bold">Billing</h2>
        <RemoteView state={credits} onRetry={onRetry} loadingLines={3}>
          {(c) => (
            <>
              <p className="text-sm">Plan: <strong className="capitalize">{c.plan ?? 'trial'}</strong></p>
              <p className="text-sm">{creditsLabel(c.balance)} ({c.subscription_credits} monthly · {c.purchased_credits} purchased, never expire)</p>
              <p className="text-sm text-slate-600 dark:text-slate-400" data-testid="auto-recharge">
                {c.auto_recharge === null ? 'Auto-recharge is not available.' : c.auto_recharge.enabled ? `Auto-recharge is on: ${formatCents(c.auto_recharge.spent_this_month_cents)} of ${formatCents(c.auto_recharge.monthly_cap_cents)} used this month.` : 'Auto-recharge is off.'}
              </p>
              <Button variant="secondary" onClick={onOpenTopUp}>Top up or change auto-recharge</Button>
            </>
          )}
        </RemoteView>
      </Card>

      <Card className="flex flex-col gap-2">
        <h2 className="text-base font-bold">Account</h2>
        <RemoteView state={me} onRetry={onRetry} loadingLines={2}>{(m) => <p className="text-sm">Signed in as <strong>{m.email}</strong></p>}</RemoteView>
        <Button variant="danger" busy={signingOut} onClick={onSignOut}>Sign out</Button>
      </Card>
    </div>
  );
}

export function SettingsView() {
  const { api, me, credits, openTopUp, signOut } = useApp();
  const setup = useRemote(() => api.inboxSetup());
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<SyncSummary | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const meState: Remote<Me> = me === null ? { status: 'loading' } : { status: 'ready', data: me };
  return (
    <SettingsPanel
      me={meState}
      setup={setup.state}
      credits={credits}
      syncing={syncing}
      syncResult={syncResult}
      syncMessage={syncMessage}
      signingOut={signingOut}
      onRetry={setup.reload}
      onOpenTopUp={() => openTopUp()}
      onSignOut={() => {
        setSigningOut(true);
        void signOut().finally(() => {
          setSigningOut(false);
          navigate('/welcome', true);
        });
      }}
      onSync={() => {
        setSyncing(true);
        setSyncMessage(null);
        api.inboxSync().then(
          (r) => {
            setSyncing(false);
            setSyncResult(r);
            setup.reload();
          },
          (err: unknown) => {
            setSyncing(false);
            setSyncMessage(err instanceof ApiError ? err.message : 'The sync did not work. Try again.');
          },
        );
      }}
    />
  );
}
