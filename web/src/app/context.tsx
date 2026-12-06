import { createContext, useContext } from 'react';
import type { Api, CreditBalance, Me, PublicMeta } from '../lib/api';
import type { Remote } from '../lib/remote';

export interface AppCtx {
  api: Api;
  /** The configured brand, from GET /api/public/meta. Null until it loads (or if it cannot be reached). */
  meta: PublicMeta | null;
  me: Me | null;
  credits: Remote<CreditBalance>;
  reloadCredits: () => void;
  /** Opens the credit top-up modal. `reason` is shown above the packs (for example when a card halted for credits). */
  openTopUp: (reason?: string) => void;
  signOut: () => Promise<void>;
}

export const AppContext = createContext<AppCtx | null>(null);

export function useApp(): AppCtx {
  const ctx = useContext(AppContext);
  if (ctx === null) throw new Error('useApp outside <AppContext.Provider>');
  return ctx;
}

export const brandOf = (meta: PublicMeta | null): string => meta?.app_name ?? '';
