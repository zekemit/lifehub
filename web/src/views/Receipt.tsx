import { useState, type ReactNode } from 'react';
import { useApp } from '../app/context';
import { Alert, Badge, Button, Card, EmptyState, RemoteView } from '../components/ui';
import type { ReceiptLine, ReceiptResponse } from '../lib/api';
import { formatCents, weekLabel } from '../lib/format';
import { useRemote } from '../lib/hooks';
import { navigate } from '../lib/router';
import type { Remote } from '../lib/remote';
import { ShareCard } from './ShareCard';

function Lines({ lines, empty }: { lines: ReceiptLine[]; empty: string }) {
  if (lines.length === 0) return <p className="text-sm text-slate-500">{empty}</p>;
  return (
    <ul className="flex flex-col gap-2">
      {lines.map((l) => (
        <li key={l.claim_id} className="flex justify-between gap-3 text-sm">
          <span>{l.text}</span>
          {l.cents !== null && l.cents > 0 ? <strong className="shrink-0">{formatCents(l.cents)}</strong> : null}
        </li>
      ))}
    </ul>
  );
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <Card className="flex flex-col gap-2">
    <h2 className="text-base font-bold">{title}</h2>
    {children}
  </Card>
);

export interface ReceiptPanelProps {
  receipt: Remote<ReceiptResponse>;
  generating: boolean;
  error: string | null;
  onGenerate: () => void;
  onRetry: () => void;
  onGoHome: () => void;
}

export function ReceiptPanel({ receipt, generating, error, onGenerate, onRetry, onGoHome }: ReceiptPanelProps) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-extrabold tracking-tight">While you slept</h1>
        <Button variant="secondary" busy={generating} onClick={onGenerate}>Generate Fresh Receipt</Button>
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <RemoteView
        state={receipt}
        onRetry={onRetry}
        loadingLines={6}
        isEmpty={(r) => r.receipt.found.lines.length === 0 && r.receipt.done.lines.length === 0 && r.receipt.waiting.length === 0 && r.receipt.next_week.length === 0}
        empty={
          <EmptyState title="Your first receipt is on its way" action={<Button variant="secondary" onClick={onGoHome}>See what is staged</Button>}>
            Once you add a card or forward a few receipts, this fills in with what we found, what is done, and what is waiting on one tap.
          </EmptyState>
        }
      >
        {({ receipt: r }) => (
          <>
            <p className="text-sm text-slate-500">{weekLabel(r.week_start)}</p>
            <Section title="Found">
              <p className="text-3xl font-extrabold text-teal-700 dark:text-teal-400" data-testid="receipt-found">{formatCents(r.found.total_cents)}</p>
              <Lines lines={r.found.lines} empty="Nothing new found this week." />
            </Section>
            <Section title="Done">
              <Lines lines={r.done.lines} empty="Nothing finished this week yet." />
              <p className="text-xs text-slate-500">{r.done.counts.documents_filed} documents filed · {r.done.counts.missions_completed} actions completed · {r.done.counts.facts_updated} facts updated</p>
            </Section>
            <Section title="Waiting on one tap">
              {r.waiting.length === 0 ? (
                <p className="text-sm text-slate-500">Nothing is waiting on you.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {r.waiting.map((w) => (
                    <li key={w.run_id} className="flex flex-col gap-1 text-sm">
                      <span className="font-semibold">{w.title}</span>
                      <span className="text-slate-600 dark:text-slate-400">{w.why}</span>
                    </li>
                  ))}
                </ul>
              )}
              {r.waiting.length > 0 ? <Button variant="secondary" onClick={onGoHome}>Open Home</Button> : null}
            </Section>
            <Section title="Next week">
              <Lines lines={r.next_week} empty="Nothing is coming up that we know of." />
            </Section>
            <Section title="Proof">
              {r.proof.length === 0 ? (
                <p className="text-sm text-slate-500">Proof appears with each line above.</p>
              ) : (
                <ul className="flex flex-col gap-2" aria-label="Proof">
                  {r.proof.map((p) => (
                    <li key={p.claim_id}>
                      <details className="rounded-xl bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200 dark:bg-slate-800 dark:ring-slate-700">
                        <summary className="min-h-8 cursor-pointer font-medium">{p.text}</summary>
                        {p.facts.flatMap((f) => f.quotes).map((q) => (
                          <blockquote key={`${q.episode_id}-${q.char_start}`} className="mt-2 border-l-4 border-teal-600 pl-3 italic">“{q.quote}” <Badge>{q.source.replace(/_/g, ' ')}</Badge></blockquote>
                        ))}
                      </details>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
            <ShareCard />
          </>
        )}
      </RemoteView>
    </div>
  );
}

export function ReceiptView() {
  const { api } = useApp();
  const receipt = useRemote(() => api.receiptLatest());
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <ReceiptPanel
      receipt={receipt.state}
      generating={generating}
      error={error}
      onRetry={receipt.reload}
      onGoHome={() => navigate('/')}
      onGenerate={() => {
        setGenerating(true);
        setError(null);
        api.generateReceipt().then(
          (r) => {
            setGenerating(false);
            receipt.set(r);
          },
          () => {
            setGenerating(false);
            setError('The receipt could not be generated. Try again in a moment.');
          },
        );
      }}
    />
  );
}

