import { useCallback, useEffect, useMemo, useState } from 'react';
import { TopUpModal } from '../components/TopUp';
import { Alert, Skeleton, cx } from '../components/ui';
import { ApiError, createApi, type CreditBalance, type Me, type PublicMeta } from '../lib/api';
import { failed, loading, ready, type Remote } from '../lib/remote';
import { PUBLIC_ROUTES, navigate, parseRoute, usePath, type RoutePath } from '../lib/router';
import { GoalsView } from '../views/Goals';
import { HomeView } from '../views/Home';
import { OnboardingView } from '../views/Onboarding';
import { ReceiptView } from '../views/Receipt';
import { SettingsView } from '../views/Settings';
import { WelcomeView } from '../views/Welcome';
import { AppContext, brandOf, type AppCtx } from './context';

const TABS: ReadonlyArray<{ path: RoutePath; label: string }> = [
  { path: '/', label: 'Home' },
  { path: '/goals', label: 'Goals' },
  { path: '/receipt', label: 'Receipt' },
  { path: '/settings', label: 'Settings' },
];

/** What the browser was sent back with: from Stripe (?checkout=) or from Google sign-in (?signed_in=1). Read once, then removed from the address bar. */
function takeReturnParams(): { checkout: 'success' | 'canceled' | null; signedIn: boolean; calendarReconnect: boolean } {
  const q = new URLSearchParams(window.location.search);
  const checkout = q.get('checkout') === 'success' ? 'success' : q.get('checkout') === 'canceled' ? 'canceled' : null;
  const out = { checkout, signedIn: q.get('signed_in') === '1', calendarReconnect: q.get('calendar') === 'reconnect' } as const;
  if (checkout !== null || out.signedIn || out.calendarReconnect || q.has('gmail')) window.history.replaceState(null, '', window.location.pathname);
  return out;
}

export function App() {
  const path = usePath();
  const route = parseRoute(path);
  const [meta, setMeta] = useState<PublicMeta | null>(null);
  const [me, setMe] = useState<Remote<Me>>(loading<Me>());
  // a 401 from any call means the session is gone; any other failure of /api/auth/me means the server could not be reached
  const [signedOut, setSignedOut] = useState(false);
  const [credits, setCredits] = useState<Remote<CreditBalance>>(loading<CreditBalance>());
  const [topUp, setTopUp] = useState<{ reason?: string } | null>(null);
  const [returned] = useState(takeReturnParams);
  const [reconnect, setReconnect] = useState(returned.calendarReconnect);
  const [checkout, setCheckout] = useState(returned.checkout);

  const api = useMemo(() => createApi({ onUnauthorized: () => setSignedOut(true) }), []);

  useEffect(() => {
    let alive = true;
    api.meta().then((m) => alive && setMeta(m), () => undefined);
    api.me().then(
      (m) => alive && (setSignedOut(false), setMe(ready(m))),
      (err: unknown) => {
        if (!alive) return;
        if (err instanceof ApiError && err.status === 401) setSignedOut(true);
        else setMe(failed<Me>(err));
      },
    );
    return () => {
      alive = false;
    };
  }, [api]);

  useEffect(() => {
    if (meta?.app_name) document.title = meta.app_name;
  }, [meta]);

  const signedIn = me.status === 'ready' && !signedOut;

  const reloadCredits = useCallback(() => {
    api.balance().then((b) => setCredits(ready(b)), (err: unknown) => setCredits((prev) => (prev.status === 'ready' ? prev : failed<CreditBalance>(err))));
  }, [api]);

  useEffect(() => {
    if (!signedIn) return;
    reloadCredits();
  }, [signedIn, reloadCredits]);

  // back from Stripe: show the confirmation inside the top-up modal, and refresh the balance in a few seconds when the webhook has landed
  useEffect(() => {
    if (!signedIn || checkout === null) return undefined;
    setTopUp({ reason: undefined });
    const t = [setTimeout(reloadCredits, 2500), setTimeout(reloadCredits, 8000)];
    return () => t.forEach(clearTimeout);
  }, [signedIn, checkout, reloadCredits]);

  // after Google sign-in a household with no saved card starts in onboarding
  useEffect(() => {
    if (!signedIn || !returned.signedIn) return;
    api.cardCatalog().then((c) => {
      if (!c.cards.some((x) => x.saved)) navigate('/onboarding', true);
    }, () => undefined);
  }, [signedIn, returned.signedIn, api]);

  // routing guards
  useEffect(() => {
    if (me.status === 'loading' && !signedOut) return;
    if (route === null) navigate(signedIn ? '/' : '/welcome', true);
    else if (!signedIn && !PUBLIC_ROUTES.includes(route)) navigate('/welcome', true);
    else if (signedIn && route === '/welcome') navigate('/', true);
  }, [route, me.status, signedIn, signedOut]);

  const ctx: AppCtx = useMemo(
    () => ({
      api,
      meta,
      me: signedIn && me.status === 'ready' ? me.data : null,
      credits,
      reloadCredits,
      openTopUp: (reason?: string) => setTopUp(reason === undefined ? {} : { reason }),
      signOut: async () => {
        await api.logout().catch(() => undefined);
        setSignedOut(true);
        setCredits(loading<CreditBalance>());
      },
    }),
    [api, meta, me, credits, reloadCredits, signedIn],
  );

  if (me.status === 'loading' && !signedOut) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col gap-4 p-6" aria-busy="true">
        <Skeleton lines={5} />
      </main>
    );
  }
  if (me.status === 'error' && !signedOut) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 p-6">
        <Alert tone="error" title="We couldn't reach the server">{me.message}</Alert>
        <button type="button" className="min-h-11 rounded-xl bg-teal-700 px-4 font-semibold text-white" onClick={() => window.location.reload()}>Reload</button>
      </main>
    );
  }

  if (!signedIn) return <AppContext.Provider value={ctx}><WelcomeView meta={meta} /></AppContext.Provider>;

  const active: RoutePath = route ?? '/';
  const body =
    active === '/onboarding' ? <OnboardingView /> : active === '/goals' ? <GoalsView /> : active === '/receipt' ? <ReceiptView /> : active === '/settings' ? <SettingsView /> : <HomeView />;

  return (
    <AppContext.Provider value={ctx}>
      <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col">
        {active !== '/onboarding' ? (
          <header className="sticky top-0 z-30 flex items-center justify-between gap-2 bg-slate-50/90 px-4 py-3 backdrop-blur dark:bg-slate-950/90">
            <p className="text-base font-extrabold tracking-tight" data-testid="brand">{brandOf(meta)}</p>
          </header>
        ) : null}
        {reconnect ? (
          <div className="px-4">
            <Alert tone="warn" title="Reconnect your calendar" action={<a className="font-semibold underline" href="/api/auth/google/login" onClick={() => setReconnect(false)}>Sign in with Google again</a>}>Google did not give us calendar access this time, so free evenings are not known yet.</Alert>
          </div>
        ) : null}
        <div className="flex-1 px-4 pb-28 pt-2">{body}</div>
        {active !== '/onboarding' ? (
          <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
            <ul className="mx-auto flex max-w-xl">
              {TABS.map((t) => (
                <li key={t.path} className="flex-1">
                  <a
                    href={t.path}
                    aria-current={active === t.path ? 'page' : undefined}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                      e.preventDefault();
                      navigate(t.path);
                    }}
                    className={cx('flex min-h-14 items-center justify-center text-sm font-semibold', active === t.path ? 'text-teal-700 dark:text-teal-300' : 'text-slate-500')}
                  >
                    {t.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
      </div>
      <TopUpModal
        open={topUp !== null}
        onClose={() => {
          setTopUp(null);
          setCheckout(null);
        }}
        balance={credits.status === 'ready' ? credits.data : null}
        reason={topUp?.reason}
        returned={checkout}
        api={api}
        onChanged={reloadCredits}
      />
    </AppContext.Provider>
  );
}

