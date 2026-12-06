import { useEffect, useRef, useState } from 'react';
import { useApp } from '../app/context';
import { Alert, Badge, Button, Card, CopyButton, EmptyState, ProgressDot, RemoteView, cx } from '../components/ui';
import { ApiError, type Goal, type GoalDetail, type GoalPreview } from '../lib/api';
import { creditsLabel, formatUsd, safeHttpUrl } from '../lib/format';
import { QUICK_STARTS, STATUS_LABELS, TASK_LABELS, currentTask, failureText, isTerminalGoal, selfCorrections } from '../lib/goalUi';
import { useRemote, usePoll } from '../lib/hooks';
import { PREVIEW_DEBOUNCE_MS, goalPollingEnabled } from '../lib/flows';
import type { Remote } from '../lib/remote';

// ─── composer ───────────────────────────────────────────────────────────────

export interface ComposerProps {
  prompt: string;
  preview: Remote<GoalPreview> | null;
  submitting: boolean;
  error: string | null;
  onPrompt: (value: string) => void;
  onSubmit: () => void;
}

export function GoalComposer({ prompt, preview, submitting, error, onPrompt, onSubmit }: ComposerProps) {
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="text-base font-bold">What should we take care of?</h2>
      <div className="flex flex-wrap gap-2" aria-label="Quick starts">
        {QUICK_STARTS.map((q) => (
          <button key={q.id} type="button" onClick={() => onPrompt(q.prompt)} className="min-h-11 rounded-full bg-slate-100 px-3 py-2 text-left text-xs font-medium hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700">
            {q.label}
          </button>
        ))}
      </div>
      <label className="flex flex-col gap-1 text-sm">
        <span className="sr-only">Describe your goal</span>
        <textarea
          value={prompt}
          onChange={(e) => onPrompt(e.target.value)}
          rows={4}
          maxLength={2000}
          placeholder="Describe what you want built or worked out. Leave out card numbers and passwords."
          className="w-full rounded-xl bg-white p-3 ring-1 ring-slate-300 focus:outline-2 focus:outline-teal-700 dark:bg-slate-800 dark:ring-slate-600"
        />
      </label>
      <div className="min-h-6 text-sm" aria-live="polite" data-testid="cost">
        {prompt.trim() === '' ? (
          <span className="text-slate-500">The exact cost shows here before you start.</span>
        ) : preview === null || preview.status === 'loading' ? (
          <span className="text-slate-500">Checking the cost…</span>
        ) : preview.status === 'error' ? (
          <span className="text-red-700 dark:text-red-300">{preview.message}</span>
        ) : (
          <span>
            <strong>{creditsLabel(preview.data.credits)}</strong>, spending capped at <strong>{formatUsd(preview.data.max_cost_usd)}</strong>. If it cannot finish, you get every credit back.
          </span>
        )}
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <Button busy={submitting} disabled={prompt.trim() === '' || preview?.status !== 'ready'} onClick={onSubmit}>
        {preview?.status === 'ready' ? `Start for ${creditsLabel(preview.data.credits)}` : 'Start'}
      </Button>
    </Card>
  );
}

// ─── task DAG tracker ───────────────────────────────────────────────────────

export function GoalTracker({ goal }: { goal: GoalDetail }) {
  const now = currentTask(goal.tasks);
  const fixes = selfCorrections(goal.tasks);
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold">{STATUS_LABELS[goal.status]}</h3>
        <Badge tone={goal.status === 'COMPLETED' ? 'good' : goal.status === 'FAILED' || goal.status === 'DECLINED' ? 'warn' : 'info'}>{creditsLabel(goal.credits_reserved)} · up to {formatUsd(goal.max_cost_usd)}</Badge>
      </div>
      <p className="text-sm text-slate-600 dark:text-slate-400">{goal.prompt_text}</p>
      {goal.tasks.length === 0 ? (
        <p className="text-sm text-slate-500">Planning the steps…</p>
      ) : (
        <ol className="flex flex-col gap-2" aria-label="Progress">
          {goal.tasks.map((t) => (
            <li key={t.seq_no} className="flex items-center gap-3 text-sm" aria-current={now?.seq_no === t.seq_no ? 'step' : undefined}>
              <ProgressDot status={t.status} />
              <span className={cx(t.status === 'PENDING' && 'text-slate-500')}>{TASK_LABELS[t.kind]}</span>
              {t.retries > 0 ? <Badge tone="warn">fixed {t.retries}×</Badge> : null}
            </li>
          ))}
        </ol>
      )}
      {fixes > 0 ? <p className="text-xs text-slate-500" data-testid="self-correction">It caught and corrected its own work {fixes} time{fixes === 1 ? '' : 's'}.</p> : null}
      {goal.status === 'FAILED' || goal.status === 'DECLINED' ? <Alert tone="warn">{goal.status === 'FAILED' ? failureText(goal.error_code) : 'You declined this one.'} Your {creditsLabel(goal.credits_reserved)} went back to your balance.</Alert> : null}
    </Card>
  );
}

// ─── preview + install drawer ───────────────────────────────────────────────

export interface DrawerProps {
  goal: GoalDetail;
  busy: 'approve' | 'decline' | null;
  error: string | null;
  onApprove: () => void;
  onDecline: () => void;
}

export function ApprovalDrawer({ goal, busy, error, onApprove, onDecline }: DrawerProps) {
  const preview = safeHttpUrl(goal.preview_url);
  const art = goal.install_artifact;
  return (
    <Card className="flex flex-col gap-4 ring-2 ring-teal-600">
      <h3 className="text-base font-bold">Review before it goes live</h3>
      {goal.tier === 'micro_app' ? (
        preview !== null ? (
          <iframe title="Live preview" src={preview} sandbox="allow-scripts allow-same-origin allow-forms" allow="camera" className="h-[28rem] w-full rounded-xl ring-1 ring-slate-300 dark:ring-slate-700" />
        ) : (
          <Alert tone="warn">The preview is not available yet.</Alert>
        )
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm font-semibold">{goal.result_summary?.title}</p>
          <p className="text-sm text-slate-600 dark:text-slate-400">{goal.result_summary?.summary}</p>
          {(goal.result_summary?.sections ?? []).map((s) => (
            <div key={s.heading}>
              <p className="font-semibold">{s.heading}</p>
              <p className="text-sm">{s.body}</p>
            </div>
          ))}
        </div>
      )}
      {art !== null ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm font-semibold">Put it on your website</p>
          <Snippet label="Embed on your homepage (iframe)" text={art.embed_snippet.iframe} />
          <Snippet label="Or as a small script" text={art.embed_snippet.web_component} />
          <Snippet label={`Route patch (${art.cloudflare_pages_patch.redirects_file.path})`} text={art.cloudflare_pages_patch.redirects_file.content} />
          <p className="text-xs text-slate-500">
            DNS: add a {art.cloudflare_pages_patch.dns.type} record for <strong>{art.cloudflare_pages_patch.dns.name}</strong> pointing to <strong>{art.cloudflare_pages_patch.dns.target}</strong>. Nothing is installed for you; you paste these where you want them.
          </p>
        </div>
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="flex flex-wrap gap-2">
        <Button className="flex-1" busy={busy === 'approve'} disabled={busy !== null || goal.approval_hash === null} onClick={onApprove}>Approve &amp; Publish Live</Button>
        <Button variant="danger" busy={busy === 'decline'} disabled={busy !== null} onClick={onDecline}>Decline &amp; Refund</Button>
      </div>
      <p className="text-xs text-slate-500">Publishing makes it live at its own link. Declining returns your {creditsLabel(goal.credits_reserved)}.</p>
    </Card>
  );
}

function Snippet({ label, text }: { label: string; text: string }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs font-semibold text-slate-500">{label}</p>
      <div className="flex items-start gap-2">
        <pre className="max-h-32 min-w-0 flex-1 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-slate-100 p-2 text-xs dark:bg-slate-800">{text}</pre>
        <CopyButton text={text} />
      </div>
    </div>
  );
}

// ─── list of finished apps ──────────────────────────────────────────────────

export function LiveApps({ goals }: { goals: Goal[] }) {
  const live = goals.filter((g) => g.status === 'COMPLETED' && safeHttpUrl(g.prod_url) !== null);
  if (live.length === 0) return null;
  return (
    <section className="flex flex-col gap-2" aria-label="Live apps">
      <h2 className="text-base font-bold">Live</h2>
      <ul className="flex flex-col gap-2">
        {live.map((g) => (
          <li key={g.goal_id}>
            <Card className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-semibold">{g.result_summary?.title ?? g.prompt_text}</p>
                <p className="truncate text-xs text-slate-500">{g.prod_url}</p>
              </div>
              <a href={safeHttpUrl(g.prod_url) ?? '#'} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 shrink-0 items-center rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white hover:bg-teal-800">Launch</a>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PastGoals({ goals, selected, onSelect }: { goals: Goal[]; selected: string | null; onSelect: (id: string) => void }) {
  if (goals.length === 0) return null;
  return (
    <section className="flex flex-col gap-2" aria-label="Your goals">
      <h2 className="text-base font-bold">Your goals</h2>
      <ul className="flex flex-col gap-2">
        {goals.map((g) => (
          <li key={g.goal_id}>
            <button type="button" onClick={() => onSelect(g.goal_id)} aria-pressed={selected === g.goal_id} className={cx('flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm ring-1', selected === g.goal_id ? 'bg-teal-50 ring-teal-600 dark:bg-teal-950' : 'bg-white ring-slate-200 dark:bg-slate-900 dark:ring-slate-800')}>
              <span className="min-w-0 truncate">{g.prompt_text}</span>
              <Badge tone={g.status === 'COMPLETED' ? 'good' : g.status === 'FAILED' || g.status === 'DECLINED' ? 'warn' : 'info'}>{STATUS_LABELS[g.status]}</Badge>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ─── the page ───────────────────────────────────────────────────────────────

function GoalDetailPanel({ goalId, onChanged }: { goalId: string; onChanged: () => void }) {
  const { api, openTopUp, reloadCredits } = useApp();
  const detail = useRemote(() => api.goal(goalId));
  const [busy, setBusy] = useState<'approve' | 'decline' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deciding, setDeciding] = useState(false);
  const status = detail.state.status === 'ready' ? detail.state.data.status : undefined;
  // poll while the Workflow works, and for a moment after a decision so the new state shows; stop when it waits for the member or is finished
  usePoll(async () => {
    const next = await api.goal(goalId);
    detail.set(next);
    if (next.status !== 'AWAITING_APPROVAL') {
      setDeciding(false);
      onChanged();
      reloadCredits();
    }
  }, goalPollingEnabled(status, deciding));

  return (
    <RemoteView state={detail.state} onRetry={detail.reload} loadingLines={5}>
      {(g) => (
        <div className="flex flex-col gap-3">
          <GoalTracker goal={g} />
          {g.status === 'AWAITING_APPROVAL' ? (
            <ApprovalDrawer
              goal={g}
              busy={busy}
              error={error}
              onApprove={() => {
                if (g.approval_hash === null) return;
                setBusy('approve');
                setError(null);
                api.approveGoal(g.goal_id, g.approval_hash).then(
                  () => {
                    setBusy(null);
                    setDeciding(true);
                  },
                  (err: unknown) => {
                    setBusy(null);
                    setError(err instanceof ApiError ? err.message : 'That did not go through.');
                    if (err instanceof ApiError && err.code === 'approval_changed') detail.reload();
                  },
                );
              }}
              onDecline={() => {
                setBusy('decline');
                setError(null);
                api.declineGoal(g.goal_id).then(
                  () => {
                    setBusy(null);
                    setDeciding(true);
                  },
                  (err: unknown) => {
                    setBusy(null);
                    setError(err instanceof ApiError ? err.message : 'That did not go through.');
                  },
                );
              }}
            />
          ) : null}
          {g.status === 'INSUFFICIENT_CREDITS' ? (
            <Alert tone="warn" title="Waiting for credits" action={<Button onClick={() => api.retryGoal(g.goal_id).then(() => detail.reload(), (err: unknown) => (err instanceof ApiError && err.insufficientCredits !== null ? openTopUp(`This needs ${creditsLabel(err.insufficientCredits.needed)} and you have ${creditsLabel(err.insufficientCredits.balance)}.`) : setError('Retry did not go through.')))}>Retry</Button>}>
              Top up and retry; it starts where it stopped, and you are charged once.
            </Alert>
          ) : null}
          {g.status === 'COMPLETED' && safeHttpUrl(g.prod_url) !== null ? (
            <a href={safeHttpUrl(g.prod_url) ?? '#'} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center justify-center rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white">Open it</a>
          ) : null}
        </div>
      )}
    </RemoteView>
  );
}

export function GoalsView() {
  const { api, openTopUp, reloadCredits } = useApp();
  const goals = useRemote(() => api.goals());
  const [prompt, setPrompt] = useState('');
  const [preview, setPreview] = useState<Remote<GoalPreview> | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const picked = useRef(false);

  // the cost shown is the Worker's own answer, asked 400 ms after typing stops
  useEffect(() => {
    if (prompt.trim() === '') {
      setPreview(null);
      return undefined;
    }
    setPreview({ status: 'loading' });
    let cancelled = false;
    const t = setTimeout(() => {
      api.goalPreview(prompt.trim()).then(
        (p) => !cancelled && setPreview({ status: 'ready', data: p }),
        (err: unknown) => !cancelled && setPreview({ status: 'error', message: err instanceof ApiError ? err.message : 'The cost could not be checked.' }),
      );
    }, PREVIEW_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [prompt, api]);

  // open the newest goal that is still in motion, once
  useEffect(() => {
    if (picked.current || goals.state.status !== 'ready') return;
    const active = goals.state.data.goals.find((g) => !isTerminalGoal(g.status)) ?? goals.state.data.goals[0];
    if (active !== undefined) {
      picked.current = true;
      setSelected(active.goal_id);
    }
  }, [goals.state]);

  const submit = (): void => {
    setSubmitting(true);
    setError(null);
    api.createGoal(prompt.trim()).then(
      (created) => {
        setSubmitting(false);
        setPrompt('');
        setSelected(created.goal_id);
        picked.current = true;
        goals.reload();
        reloadCredits();
      },
      (err: unknown) => {
        setSubmitting(false);
        setError(err instanceof ApiError ? err.message : 'That did not go through. Try again.');
        if (err instanceof ApiError && err.status === 402) openTopUp('You need more credits to start this.');
      },
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-extrabold tracking-tight">Goals</h1>
      <GoalComposer prompt={prompt} preview={preview} submitting={submitting} error={error} onPrompt={setPrompt} onSubmit={submit} />
      {selected !== null ? <GoalDetailPanel key={selected} goalId={selected} onChanged={goals.reload} /> : null}
      <RemoteView state={goals.state} onRetry={goals.reload} loadingLines={3} isEmpty={(g) => g.goals.length === 0} empty={<EmptyState title="No goals yet">Try a quick start above. Anything we build is previewed first and never goes live without your tap.</EmptyState>}>
        {(g) => (
          <>
            <LiveApps goals={g.goals} />
            <PastGoals goals={g.goals} selected={selected} onSelect={setSelected} />
          </>
        )}
      </RemoteView>
    </div>
  );
}
