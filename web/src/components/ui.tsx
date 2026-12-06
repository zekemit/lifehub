import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { Remote } from '../lib/remote';

export const cx = (...parts: Array<string | false | null | undefined>): string => parts.filter(Boolean).join(' ');

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-teal-700 text-white hover:bg-teal-800 focus-visible:outline-teal-700 disabled:bg-teal-700/50',
  secondary: 'bg-white text-slate-900 ring-1 ring-slate-300 hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-100 dark:ring-slate-600 dark:hover:bg-slate-700',
  ghost: 'text-teal-800 hover:bg-teal-50 dark:text-teal-300 dark:hover:bg-slate-800',
  danger: 'bg-white text-red-700 ring-1 ring-red-300 hover:bg-red-50 dark:bg-slate-800 dark:text-red-300 dark:ring-red-800',
};

export function Button({ variant = 'primary', busy = false, className, children, disabled, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; busy?: boolean }) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled === true || busy}
      aria-busy={busy || undefined}
      className={cx('inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold outline-offset-2 transition focus-visible:outline-2 disabled:cursor-not-allowed disabled:opacity-70', VARIANTS[variant], className)}
    >
      {busy ? <Spinner small /> : null}
      {children}
    </button>
  );
}

export function Spinner({ small = false }: { small?: boolean }) {
  return <span role="status" aria-label="Loading" className={cx('inline-block animate-spin rounded-full border-2 border-current border-t-transparent', small ? 'size-4' : 'size-6')} />;
}

/** `hero` is the solid teal panel (white text); the default is the quiet white card. They never share background classes, so neither can override the other. */
export function Card({ className, hero = false, children }: { className?: string; hero?: boolean; children: ReactNode }) {
  return <section className={cx('rounded-2xl p-4 shadow-sm ring-1', hero ? 'bg-teal-700 text-white ring-teal-700 dark:bg-teal-800' : 'bg-white ring-slate-200 dark:bg-slate-900 dark:ring-slate-800', className)}>{children}</section>;
}

type Tone = 'neutral' | 'good' | 'warn' | 'info';
const TONES: Record<Tone, string> = {
  neutral: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  good: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  warn: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300',
  info: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300',
};
export const Badge = ({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) => (
  <span className={cx('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold', TONES[tone])}>{children}</span>
);

export function Alert({ tone = 'warn', title, children, action }: { tone?: 'warn' | 'error' | 'info'; title?: string; children?: ReactNode; action?: ReactNode }) {
  const color = tone === 'error' ? 'bg-red-50 text-red-900 ring-red-200 dark:bg-red-950 dark:text-red-100 dark:ring-red-900' : tone === 'info' ? 'bg-sky-50 text-sky-900 ring-sky-200 dark:bg-sky-950 dark:text-sky-100 dark:ring-sky-900' : 'bg-amber-50 text-amber-900 ring-amber-200 dark:bg-amber-950 dark:text-amber-100 dark:ring-amber-900';
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={cx('flex flex-col gap-2 rounded-xl p-3 text-sm ring-1', color)}>
      {title ? <p className="font-semibold">{title}</p> : null}
      {children ? <div>{children}</div> : null}
      {action}
    </div>
  );
}

export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div aria-hidden="true" className="flex animate-pulse flex-col gap-3" data-testid="skeleton">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className={cx('h-4 rounded bg-slate-200 dark:bg-slate-800', i === lines - 1 ? 'w-2/3' : 'w-full')} />
      ))}
    </div>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-slate-300 p-6 text-center dark:border-slate-700" data-testid="empty">
      <p className="text-base font-semibold">{title}</p>
      {children ? <div className="max-w-sm text-sm text-slate-600 dark:text-slate-400">{children}</div> : null}
      {action}
    </div>
  );
}

/** Renders a Remote<T> in all three states; `isEmpty` and `empty` add the fourth. */
export function RemoteView<T>({ state, onRetry, loadingLines, isEmpty, empty, children }: { state: Remote<T>; onRetry?: () => void; loadingLines?: number; isEmpty?: (data: T) => boolean; empty?: ReactNode; children: (data: T) => ReactNode }) {
  if (state.status === 'loading') return <Skeleton lines={loadingLines ?? 4} />;
  if (state.status === 'error') {
    return (
      <Alert tone="error" title="We couldn't load this" action={onRetry ? <Button variant="secondary" onClick={onRetry}>Try again</Button> : undefined}>
        {state.message}
      </Alert>
    );
  }
  if (isEmpty?.(state.data) === true && empty !== undefined) return <>{empty}</>;
  return <>{children(state.data)}</>;
}

export function Modal({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    ref.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} onClick={(e) => e.stopPropagation()} className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 shadow-xl outline-none sm:rounded-3xl dark:bg-slate-900">
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 className="text-lg font-bold">{title}</h2>
          <button type="button" aria-label="Close" onClick={onClose} className="-m-2 grid size-11 place-items-center rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function CopyButton({ text, label = 'Copy', copiedLabel = 'Copied' }: { text: string; label?: string; copiedLabel?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return undefined;
    const t = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <Button
      variant="secondary"
      className="min-w-24"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
        } catch {
          // clipboard blocked (insecure context or permissions): select-and-copy by hand is still possible from the visible text
          setCopied(false);
        }
      }}
    >
      {copied ? copiedLabel : label}
    </Button>
  );
}

export const ProgressDot = ({ status }: { status: 'PENDING' | 'RUNNING' | 'PASSED' | 'FAILED' }) => (
  <span
    aria-hidden="true"
    className={cx('grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold', status === 'PASSED' && 'bg-emerald-600 text-white', status === 'RUNNING' && 'animate-pulse bg-teal-600 text-white', status === 'FAILED' && 'bg-red-600 text-white', status === 'PENDING' && 'bg-slate-200 text-slate-500 dark:bg-slate-700')}
  >
    {status === 'PASSED' ? '✓' : status === 'FAILED' ? '!' : ''}
  </span>
);
