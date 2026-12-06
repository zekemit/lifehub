import { useRef, useState, type ReactNode } from 'react';
import { useApp } from '../app/context';
import { Alert, Badge, Button, Card, CopyButton, EmptyState, RemoteView, cx } from '../components/ui';
import { ApiError, type CardCatalog, type InboxSetup } from '../lib/api';
import { formatCents, safeHttpUrl } from '../lib/format';
import { useRemote, usePoll } from '../lib/hooks';
import { shouldPollInbox } from '../lib/poll';
import { enablePush, pushSupported } from '../lib/push';
import { statementFileProblem } from '../lib/pushKey';
import { navigate } from '../lib/router';
import type { Remote } from '../lib/remote';

// ─── step frame ─────────────────────────────────────────────────────────────

export function StepFrame({ n, title, subtitle, state, open, onOpen, children }: { n: number; title: string; subtitle: string; state: 'done' | 'current' | 'upcoming'; open: boolean; onOpen: () => void; children: ReactNode }) {
  return (
    <Card className={cx(state === 'upcoming' && 'opacity-80')}>
      <button type="button" onClick={onOpen} aria-expanded={open} className="flex min-h-11 w-full items-center gap-3 text-left">
        <span aria-hidden="true" className={cx('grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold', state === 'done' ? 'bg-emerald-600 text-white' : 'bg-teal-700 text-white')}>{state === 'done' ? '✓' : n}</span>
        <span className="flex flex-col">
          <span className="font-semibold">{title}</span>
          <span className="text-xs text-slate-500">{state === 'done' ? 'Done' : subtitle}</span>
        </span>
      </button>
      {open ? <div className="mt-3 flex flex-col gap-3">{children}</div> : null}
    </Card>
  );
}

// ─── step 1: cards ──────────────────────────────────────────────────────────

export interface CardsStepProps {
  catalog: Remote<CardCatalog>;
  selected: ReadonlySet<string>;
  saving: boolean;
  error: string | null;
  saved: boolean;
  onRetry: () => void;
  onToggle: (product: string) => void;
  onSave: () => void;
  onSkip: () => void;
}

export function CardsStep({ catalog, selected, saving, error, saved, onRetry, onToggle, onSave, onSkip }: CardsStepProps) {
  return (
    <>
      <p className="text-sm text-slate-600 dark:text-slate-400">Pick the cards you carry. No card numbers, ever. We only need the name.</p>
      <RemoteView state={catalog} onRetry={onRetry} loadingLines={3} isEmpty={(c) => c.cards.length === 0} empty={<EmptyState title="No cards to pick yet">Card perks are not set up on this server. You can still forward receipts in the next step.</EmptyState>}>
        {(c) => (
          <>
            <ul className="flex flex-wrap gap-2" aria-label="Cards">
              {c.cards.map((card) => {
                const on = selected.has(card.card_product);
                const yearly = card.benefits.reduce((sum, b) => sum + b.amount_cents * (b.cadence === 'monthly' ? 12 : b.cadence === 'quarterly' ? 4 : b.cadence === 'semiannual' ? 2 : 1), 0);
                return (
                  <li key={card.card_product}>
                    <button
                      type="button"
                      aria-pressed={on}
                      onClick={() => onToggle(card.card_product)}
                      className={cx('flex min-h-11 flex-col items-start rounded-2xl px-4 py-2 text-left text-sm ring-1 transition', on ? 'bg-teal-700 text-white ring-teal-700' : 'bg-white ring-slate-300 hover:bg-slate-50 dark:bg-slate-800 dark:ring-slate-600')}
                    >
                      <span className="font-semibold">{card.name}</span>
                      <span className={cx('text-xs', on ? 'text-teal-100' : 'text-slate-500')}>{card.benefit_count} credits tracked · up to {formatCents(yearly)}/yr</span>
                    </button>
                  </li>
                );
              })}
              {c.coming_soon.map((name) => (
                <li key={name}>
                  <span aria-disabled="true" className="flex min-h-11 flex-col items-start rounded-2xl bg-slate-100 px-4 py-2 text-sm text-slate-500 dark:bg-slate-800">
                    <span className="font-semibold">{name}</span>
                    <span className="text-xs">Coming soon</span>
                  </span>
                </li>
              ))}
            </ul>
            {error ? <Alert tone="error">{error}</Alert> : null}
            <div className="flex flex-wrap gap-2">
              <Button busy={saving} disabled={selected.size === 0} onClick={onSave}>{saved ? 'Update my cards' : 'Find my savings'}</Button>
              <Button variant="ghost" onClick={onSkip}>Skip for now</Button>
            </div>
          </>
        )}
      </RemoteView>
    </>
  );
}

// ─── step 2: inbox autopilot ────────────────────────────────────────────────

export function InboxStep({ setup, onRetry }: { setup: Remote<InboxSetup>; onRetry: () => void }) {
  return (
    <RemoteView state={setup} onRetry={onRetry} loadingLines={4}>
      {(s) => {
        const url = safeHttpUrl(s.forwarding_confirm_url);
        const verified = s.forwarding_verified_at !== null;
        return (
          <>
            <p className="text-sm text-slate-600 dark:text-slate-400">Forward a few receipts to your private address. We read them for you; nothing in your inbox changes.</p>
            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Your forwarding address</p>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded-lg bg-slate-100 px-3 py-3 text-sm dark:bg-slate-800" data-testid="forwarding-address">{s.forwarding_address}</code>
                <CopyButton text={s.forwarding_address} />
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Gmail filter (auto-forward only receipts)</p>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded-lg bg-slate-100 px-3 py-3 text-xs dark:bg-slate-800" data-testid="gmail-filter">{s.gmail_filter_query}</code>
                <CopyButton text={s.gmail_filter_query} />
              </div>
            </div>
            {verified ? (
              <Alert tone="info" title="Forwarding is verified">Receipts you forward now are read automatically.</Alert>
            ) : s.forwarding_confirm_code !== null || url !== null ? (
              <Alert tone="info" title="Gmail asked you to confirm forwarding">
                {s.forwarding_confirm_code !== null ? <p>Confirmation code: <strong className="font-mono text-base" data-testid="confirm-code">{s.forwarding_confirm_code}</strong></p> : null}
                {url !== null ? (
                  <a href={url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-11 items-center justify-center rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white hover:bg-teal-800">Verify Forwarding</a>
                ) : (
                  <p className="mt-1 text-xs">Paste the code into Gmail's forwarding settings to finish.</p>
                )}
              </Alert>
            ) : (
              <p className="text-sm text-slate-500" aria-live="polite">Waiting for Gmail's confirmation email. Add the address in Gmail settings under Forwarding and it will appear here within seconds.</p>
            )}
            {s.gmail_oauth_enabled ? (
              <a href="/api/auth/google/gmail-connect" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-white px-4 text-sm font-semibold text-slate-900 ring-1 ring-slate-300">Connect Gmail directly</a>
            ) : (
              <Badge tone="neutral">Native Gmail OAuth — Coming after Google CASA audit</Badge>
            )}
          </>
        );
      }}
    </RemoteView>
  );
}

// ─── step 3: statement + alerts ─────────────────────────────────────────────

export interface UploadStepProps {
  uploading: boolean;
  uploaded: 'accepted' | 'duplicate' | null;
  uploadError: string | null;
  onFile: (file: File) => void;
  pushState: 'idle' | 'busy' | 'on' | 'error';
  pushMessage: string | null;
  pushAvailable: boolean;
  onEnablePush: () => void;
  onFinish: () => void;
}

export function UploadStep({ uploading, uploaded, uploadError, onFile, pushState, pushMessage, pushAvailable, onEnablePush, onFinish }: UploadStepProps) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <>
      <p className="text-sm text-slate-600 dark:text-slate-400">Optional: drop a CSV export from your bank or Monarch and we will find subscriptions, duplicate charges and unused credits. Statement text works too.</p>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const f = e.dataTransfer.files[0];
          if (f !== undefined) onFile(f);
        }}
        className={cx('flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed p-6 text-center', over ? 'border-teal-600 bg-teal-50 dark:bg-teal-950' : 'border-slate-300 dark:border-slate-700')}
      >
        <p className="text-sm font-semibold">{uploading ? 'Uploading…' : 'Drag a CSV or .txt statement here'}</p>
        <Button variant="secondary" busy={uploading} onClick={() => input.current?.click()}>Choose a file</Button>
        <input
          ref={input}
          type="file"
          accept=".csv,.txt,text/csv,text/plain"
          className="sr-only"
          aria-label="Statement file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f !== undefined) onFile(f);
            e.target.value = '';
          }}
        />
      </div>
      {uploaded === 'accepted' ? <Alert tone="info">Got it. We are reading it now; your savings will update on Home.</Alert> : null}
      {uploaded === 'duplicate' ? <Alert tone="info">We already have that file.</Alert> : null}
      {uploadError ? <Alert tone="error">{uploadError}</Alert> : null}
      <div className="flex flex-col gap-2">
        <Button variant={pushState === 'on' ? 'secondary' : 'primary'} busy={pushState === 'busy'} disabled={!pushAvailable || pushState === 'on'} onClick={onEnablePush}>
          {pushState === 'on' ? 'Real-time alerts are on' : 'Enable Real-Time Alerts'}
        </Button>
        <p className="text-xs text-slate-500">Alerts say only that something is waiting. The details stay in the app.</p>
        {pushMessage ? <Alert tone={pushState === 'error' ? 'warn' : 'info'}>{pushMessage}</Alert> : null}
      </div>
      <Button onClick={onFinish}>See My Staged Savings →</Button>
    </>
  );
}

// ─── the page ───────────────────────────────────────────────────────────────

export function OnboardingView() {
  const { api, meta, me } = useApp();
  const [open, setOpen] = useState(1);
  const [done, setDone] = useState<Record<number, boolean>>({});
  const catalog = useRemote(() => api.cardCatalog());
  const setup = useRemote(() => api.inboxSetup());
  const [selected, setSelected] = useState<ReadonlySet<string> | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploaded, setUploaded] = useState<'accepted' | 'duplicate' | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [pushState, setPushState] = useState<'idle' | 'busy' | 'on' | 'error'>('idle');
  const [pushMessage, setPushMessage] = useState<string | null>(null);

  const setupData = setup.state.status === 'ready' ? setup.state.data : null;
  // 3 s polling while forwarding is unverified, and only while the inbox step is open; stops once verified or when the step closes
  usePoll(async () => {
    const next = await api.inboxSetup();
    setup.set(next);
  }, open === 2 && shouldPollInbox(setupData));

  const chosen: ReadonlySet<string> = selected ?? new Set(catalog.state.status === 'ready' ? catalog.state.data.cards.filter((c) => c.saved).map((c) => c.card_product) : []);
  const markDone = (n: number): void => {
    setDone((d) => ({ ...d, [n]: true }));
    setOpen(n + 1);
  };
  const stateOf = (n: number): 'done' | 'current' | 'upcoming' => (done[n] === true ? 'done' : open === n ? 'current' : 'upcoming');

  const saveCards = async (): Promise<void> => {
    setSaving(true);
    setSaveError(null);
    try {
      await api.saveCards([...chosen]);
      // a connected calendar adds free evenings to the cards; without one the sweep that saving started is already staging them
      if (me?.calendar_connected === true) {
        await api.calendarSync().catch((err: unknown) => {
          if (!(err instanceof ApiError && err.status === 409)) throw err;
        });
      }
      catalog.reload();
      markDone(1);
    } catch (err) {
      setSaveError(err instanceof ApiError ? err.message : 'Your cards could not be saved. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const uploadFile = async (file: File): Promise<void> => {
    setUploadError(null);
    setUploaded(null);
    const head = await file.slice(0, 5).text();
    const problem = statementFileProblem(file.name, file.size, head);
    if (problem !== null) {
      setUploadError(problem);
      return;
    }
    setUploading(true);
    try {
      const res = await api.uploadStatement(file, file.name);
      setUploaded(res.status);
    } catch (err) {
      setUploadError(err instanceof ApiError ? err.message : 'The upload failed. Try again.');
    } finally {
      setUploading(false);
    }
  };

  const turnOnPush = async (): Promise<void> => {
    setPushState('busy');
    setPushMessage(null);
    const out = await enablePush(api, meta);
    if (out.ok) {
      setPushState('on');
      setPushMessage('Done. We will tap you when something is waiting.');
    } else {
      setPushState('error');
      setPushMessage(out.message);
    }
  };

  return (
    <main className="mx-auto flex w-full max-w-xl flex-col gap-3 px-4 pb-16 pt-6">
      <header className="mb-2 flex flex-col gap-1">
        <h1 className="text-2xl font-extrabold tracking-tight">Let's find your first savings</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">Three quick steps. Only the first one matters today.</p>
      </header>
      <StepFrame n={1} title="Unlock expiring card perks" subtitle="About 15 seconds" state={stateOf(1)} open={open === 1} onOpen={() => setOpen(1)}>
        <CardsStep
          catalog={catalog.state}
          selected={chosen}
          saving={saving}
          error={saveError}
          saved={done[1] === true}
          onRetry={catalog.reload}
          onToggle={(p) => {
            const next = new Set(chosen);
            if (next.has(p)) next.delete(p);
            else next.add(p);
            setSelected(next);
          }}
          onSave={() => void saveCards()}
          onSkip={() => setOpen(2)}
        />
      </StepFrame>
      <StepFrame n={2} title="Zero-friction inbox autopilot" subtitle="Forward receipts, we do the rest" state={setupData?.forwarding_verified_at != null ? 'done' : stateOf(2)} open={open === 2} onOpen={() => setOpen(2)}>
        <InboxStep setup={setup.state} onRetry={setup.reload} />
        <Button variant="ghost" onClick={() => markDone(2)}>{setupData?.forwarding_verified_at != null ? 'Continue' : 'Skip for now'}</Button>
      </StepFrame>
      <StepFrame n={3} title="Statement drop and push alerts" subtitle="Optional" state={stateOf(3)} open={open === 3} onOpen={() => setOpen(3)}>
        <UploadStep
          uploading={uploading}
          uploaded={uploaded}
          uploadError={uploadError}
          onFile={(f) => void uploadFile(f)}
          pushState={pushState}
          pushMessage={pushMessage}
          pushAvailable={pushSupported()}
          onEnablePush={() => void turnOnPush()}
          onFinish={() => navigate('/')}
        />
      </StepFrame>
      <Button variant="ghost" onClick={() => navigate('/')}>Skip all and go to Home</Button>
    </main>
  );
}
