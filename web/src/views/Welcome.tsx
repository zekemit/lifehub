import { useState } from 'react';
import { Card, cx } from '../components/ui';
import { loginUrl, type PublicMeta } from '../lib/api';

const TRUST = [
  { title: 'Redacted before any AI', body: 'SSNs and card numbers are masked, and one-time codes are dropped, before a model ever sees your words.' },
  { title: 'Encrypted vault', body: 'Your documents are encrypted with a key only your household uses.' },
  { title: 'You approve every step', body: 'Nothing is booked, paid or sent until you tap. The last step is always a link you open yourself.' },
] as const;

/** A made-up receipt, labelled as such. It shows the shape of the Sunday email, not anyone's data. */
export function SampleReceipt() {
  return (
    <Card className="flex flex-col gap-3" >
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Sample Sunday receipt</p>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">Not your data</span>
      </div>
      <p className="text-3xl font-extrabold text-teal-700 dark:text-teal-400">$312 found while you slept</p>
      <ul className="flex flex-col gap-2 text-sm">
        <li className="flex justify-between gap-3"><span>Dining credit that resets Dec 31, $0 used</span><strong>$100</strong></li>
        <li className="flex justify-between gap-3"><span>Price dropped on a recent purchase</span><strong>$45</strong></li>
        <li className="flex justify-between gap-3"><span>Return window closing Friday on a $167 item</span><strong>$167</strong></li>
      </ul>
      <p className="text-xs text-slate-500">Every line links to the exact words in your own receipts that it came from.</p>
    </Card>
  );
}

export function WelcomeView({ meta, initiallyAdult = false }: { meta: PublicMeta | null; initiallyAdult?: boolean }) {
  const [adult, setAdult] = useState(initiallyAdult);
  const brand = meta?.app_name ?? '';
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col gap-6 px-4 pb-12 pt-8">
      <header className="flex items-center gap-2">
        <span aria-hidden="true" className="grid size-9 place-items-center rounded-xl bg-teal-700 text-lg font-extrabold text-white">{brand.slice(0, 1).toUpperCase() || '·'}</span>
        <p className="text-lg font-bold" data-testid="brand">{brand}</p>
      </header>
      <section className="flex flex-col gap-3">
        <h1 className="text-3xl font-extrabold leading-tight tracking-tight">Recover $300+ a year in expiring card perks, price-drop refunds, and closing return windows—while you sleep.</h1>
        <p className="text-slate-600 dark:text-slate-400">Your life admin, done while you sleep. Nothing gets booked or paid without your tap.</p>
      </section>
      <section aria-label="Sign in" className="flex flex-col gap-3">
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" className="size-5 accent-teal-700" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
          <span>I am 18 or older</span>
        </label>
        <a
          href={adult ? loginUrl(true) : undefined}
          aria-disabled={!adult}
          role={adult ? undefined : 'link'}
          className={cx('inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-5 text-base font-semibold', adult ? 'bg-teal-700 text-white hover:bg-teal-800' : 'cursor-not-allowed bg-slate-200 text-slate-500 dark:bg-slate-800')}
        >
          Continue with Google
        </a>
        {!adult ? <p className="text-xs text-slate-500">Confirm you are 18 or older to continue.</p> : null}
      </section>
      <SampleReceipt />
      <section aria-label="How your data is protected">
        <ul className="grid gap-3">
          {TRUST.map((t) => (
            <li key={t.title}>
              <Card>
                <p className="font-semibold">{t.title}</p>
                <p className="text-sm text-slate-600 dark:text-slate-400">{t.body}</p>
              </Card>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
