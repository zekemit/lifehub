import { useEffect, useRef, useState } from 'react';
import { useApp } from '../app/context';
import { Alert, Badge, Button, Card, EmptyState, RemoteView, cx } from '../components/ui';
import { ApiError, type CreditBalance, type EvidenceChip, type HomeCard, type HomeFeed } from '../lib/api';
import { creditsLabel, formatCents, relativeDays, safeHttpUrl } from '../lib/format';
import { cardActionFlow, homePollingEnabled, prunePending, type Pending } from '../lib/flows';
import { useRemote, usePoll } from '../lib/hooks';
import { BUTTON_LABELS, categoryOf, cardActions, isWorking, missionCall, workingLabel, type CardAction } from '../lib/missionUi';
import { navigate } from '../lib/router';
import type { Remote } from '../lib/remote';

// ─── header: found while you slept, and the two-bucket credit pill ──────────

export function CreditPill({ credits, onOpen, onRetry }: { credits: Remote<CreditBalance>; onOpen: () => void; onRetry: () => void }) {
  if (credits.status === 'loading') return <span className="h-11 w-28 animate-pulse rounded-full bg-slate-200 dark:bg-slate-800" aria-label="Loading credits" />;
  if (credits.status === 'error') {
    return (
      <button type="button" onClick={onRetry} className="min-h-11 rounded-full bg-amber-100 px-3 text-xs font-semibold text-amber-900">
        Credits unavailable · Retry
      </button>
    );
  }
  const c = credits.data;
  return (
    <button type="button" onClick={onOpen} aria-label={`Credits: ${c.subscription_credits} monthly and ${c.purchased_credits} purchased. Open top-up.`} className="flex min-h-11 items-center gap-2 rounded-full bg-white px-3 text-sm font-semibold ring-1 ring-slate-300 hover:bg-slate-50 dark:bg-slate-900 dark:ring-slate-700" data-testid="credit-pill">
      <span title="Monthly credits renew each month">{c.subscription_credits} monthly</span>
      <span aria-hidden="true" className="text-slate-400">+</span>
      <span title="Purchased credits never expire">{c.purchased_credits} purchased</span>
    </button>
  );
}

export function ValueHeader({ header }: { header: HomeFeed['header'] }) {
  return (
    <Card hero className="flex flex-col gap-1">
      <p className="text-xs font-semibold uppercase tracking-wide text-teal-100">Found while you slept</p>
      <p className="text-4xl font-extrabold" data-testid="found">{formatCents(header.found_cents)}</p>
      <p className="text-sm text-teal-50">
        <span data-testid="filed">{header.filed_count} filed</span> · <span data-testid="waiting">{header.waiting_count} waiting on you</span>
      </p>
    </Card>
  );
}

// ─── a mission card ─────────────────────────────────────────────────────────

export function EvidenceChips({ chips }: { chips: EvidenceChip[] }) {
  if (chips.length === 0) return null;
  return (
    <ul className="flex flex-col gap-2" aria-label="Evidence">
      {chips.map((chip) => (
        <li key={`${chip.claim_id}-${chip.fact_id}`}>
          <details className="rounded-xl bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200 dark:bg-slate-800 dark:ring-slate-700">
            <summary className="min-h-8 cursor-pointer font-medium">{chip.claim}</summary>
            <blockquote className="mt-2 border-l-4 border-teal-600 pl-3 italic">“{chip.quote}”</blockquote>
            <p className="mt-1 text-xs text-slate-500">From your {chip.source.replace(/_/g, ' ')}</p>
          </details>
        </li>
      ))}
    </ul>
  );
}

export interface MissionCardProps {
  card: HomeCard;
  busy: CardAction | null;
  error: string | null;
  now: Date;
  onAction: (card: HomeCard, action: CardAction) => void;
}

export function MissionCard({ card, busy, error, now, onAction }: MissionCardProps) {
  const actions = cardActions(card);
  const link = safeHttpUrl(card.link?.url);
  const expires = relativeDays(card.expires_at, now);
  return (
    <Card className="flex flex-col gap-3" >
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="info">{categoryOf(card.template_key)}</Badge>
        {card.recoverable_cents > 0 ? <Badge tone="good">{formatCents(card.recoverable_cents)} to recover</Badge> : null}
        <Badge>{creditsLabel(card.credit_cost)}</Badge>
        {card.unconfirmed ? <Badge tone="warn">Needs your history to confirm</Badge> : null}
      </div>
      <div>
        <h3 className="text-base font-bold leading-snug">{card.title}</h3>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{card.why}</p>
        {expires !== null && card.expires_at !== null ? <p className="mt-1 text-xs text-slate-500">Offer ends {expires}</p> : null}
      </div>
      <EvidenceChips chips={card.evidence} />
      {card.script !== null ? <pre className="whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800" aria-label="Script">{card.script}</pre> : null}
      {card.state === 'INSUFFICIENT_CREDITS' ? <Alert tone="warn" title="Out of credits">{card.top_up?.auto_recharge ? `Auto-recharge did not run (${card.top_up.auto_recharge.replace(/_/g, ' ')}). ` : ''}Top up and this card picks up where it stopped.</Alert> : null}
      {actions.length === 0 ? <p className="flex items-center gap-2 text-sm text-slate-500" aria-live="polite">{isWorking(card) ? <span className="size-3 animate-pulse rounded-full bg-teal-600" aria-hidden="true" /> : null}{isWorking(card) ? workingLabel(card) : 'Nothing to do on this card yet.'}</p> : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {actions.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {actions.map((a) =>
            a === 'open_link' ? (
              link === null ? null : (
                <a key={a} href={link} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white hover:bg-teal-800">{BUTTON_LABELS[a]}</a>
              )
            ) : (
              <Button
                key={a}
                variant={a === 'decline' ? 'ghost' : a === 'start' || a === 'approve' || a === 'topup' ? 'primary' : 'secondary'}
                className={cx(a !== 'decline' && 'flex-1')}
                busy={busy === a}
                disabled={busy !== null && busy !== a}
                onClick={() => onAction(card, a)}
              >
                {a === 'start' && card.r2_label !== '' ? card.r2_label : BUTTON_LABELS[a]}
              </Button>
            ),
          )}
        </div>
      ) : null}
    </Card>
  );
}

// ─── the feed (presentational) ──────────────────────────────────────────────

export interface HomePanelProps {
  feed: Remote<HomeFeed>;
  credits: Remote<CreditBalance>;
  busy: Readonly<Record<string, CardAction | undefined>>;
  errors: Readonly<Record<string, string | undefined>>;
  now: Date;
  onAction: (card: HomeCard, action: CardAction) => void;
  onRetry: () => void;
  onRetryCredits: () => void;
  onOpenTopUp: () => void;
  onGoOnboarding: () => void;
}

export function HomePanel({ feed, credits, busy, errors, now, onAction, onRetry, onRetryCredits, onOpenTopUp, onGoOnboarding }: HomePanelProps) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-extrabold tracking-tight">This week</h1>
        <CreditPill credits={credits} onOpen={onOpenTopUp} onRetry={onRetryCredits} />
      </div>
      {feed.status === 'ready' && credits.status === 'error' ? <Alert tone="warn">Your cards loaded, but your credit balance did not. You can still decline cards; approving may ask you to try again.</Alert> : null}
      <RemoteView
        state={feed}
        onRetry={onRetry}
        loadingLines={6}
        isEmpty={(f) => f.cards.length === 0}
        empty={
          <>
            {feed.status === 'ready' ? <ValueHeader header={feed.data.header} /> : null}
            <EmptyState title="Nothing is waiting on you" action={<Button variant="secondary" onClick={onGoOnboarding}>Add a card or forward a receipt</Button>}>
              We check every night. Pick your cards or forward a few receipts and your first savings show up here.
            </EmptyState>
          </>
        }
      >
        {(f) => (
          <>
            <ValueHeader header={f.header} />
            <ul className="flex flex-col gap-3" aria-label="Staged savings">
              {f.cards.map((card) => (
                <li key={card.run_id}>
                  <MissionCard card={card} busy={busy[card.run_id] ?? null} error={errors[card.run_id] ?? null} now={now} onAction={onAction} />
                </li>
              ))}
            </ul>
          </>
        )}
      </RemoteView>
    </div>
  );
}

// ─── the page ───────────────────────────────────────────────────────────────

export function HomeView() {
  const { api, openTopUp, credits, reloadCredits } = useApp();
  const home = useRemote(() => api.home());
  const [busy, setBusy] = useState<Record<string, CardAction | undefined>>({});
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const announced = useRef(new Set<string>());
  const feed = home.state;

  // keep polling while MissionRunWF is working on a card, or a tap has not shown up in its card's state yet
  const [pending, setPending] = useState<Pending>({});
  const polling = feed.status === 'ready' && homePollingEnabled(feed.data.cards, pending, Date.now());
  usePoll(async () => {
    const next = await api.home();
    home.set(next);
    setPending((p) => prunePending(p, next.cards, Date.now()));
  }, polling);

  // a card that halted for credits opens the top-up modal once
  useEffect(() => {
    if (feed.status !== 'ready') return;
    for (const c of feed.data.cards) {
      if (c.state === 'INSUFFICIENT_CREDITS' && !announced.current.has(c.run_id)) {
        announced.current.add(c.run_id);
        openTopUp(`"${c.title}" needs ${creditsLabel(c.credit_cost)}. Top up and it picks up where it stopped.`);
        break;
      }
    }
  }, [feed, openTopUp]);

  const act = async (card: HomeCard, action: CardAction): Promise<void> => {
    if (action !== 'topup' && missionCall(action) === null) return;
    setBusy((b) => ({ ...b, [card.run_id]: action }));
    setErrors((e) => ({ ...e, [card.run_id]: undefined }));
    const out = await cardActionFlow(api, card, action);
    try {
      if (out.kind === 'topup' || out.kind === 'short') {
        openTopUp(out.reason);
        if (out.kind === 'short') home.reload();
      } else if (out.kind === 'done') {
        const was = { state: card.state, at: Date.now() };
        const next = await api.home();
        setPending((p) => prunePending({ ...p, [card.run_id]: was }, next.cards, Date.now()));
        home.set(next);
        reloadCredits();
      } else if (out.kind === 'changed') {
        setErrors((e) => ({ ...e, [card.run_id]: 'This card changed. We refreshed it; review it again.' }));
        home.reload();
      } else if (out.kind === 'error') {
        setErrors((e) => ({ ...e, [card.run_id]: out.message }));
      }
    } catch (err) {
      setErrors((e) => ({ ...e, [card.run_id]: err instanceof ApiError ? err.message : 'That did not go through. Try again.' }));
    } finally {
      setBusy((b) => ({ ...b, [card.run_id]: undefined }));
    }
  };

  return (
    <HomePanel
      feed={feed}
      credits={credits}
      busy={busy}
      errors={errors}
      now={new Date()}
      onAction={(c, a) => void act(c, a)}
      onRetry={home.reload}
      onRetryCredits={reloadCredits}
      onOpenTopUp={() => openTopUp()}
      onGoOnboarding={() => navigate('/onboarding')}
    />
  );
}
