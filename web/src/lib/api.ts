/**
 * web/src/lib/api.ts — the one place the PWA talks to the Worker. Every call is same-origin, sends the session cookie (`credentials: 'include'`),
 * and every POST/PUT/DELETE also carries `X-Requested-With: XMLHttpRequest`. The Worker's CSRF rule (src/workers/auth.ts `passesCsrf`) is that an
 * unsafe, cookie-authenticated request's Origin header must equal its own origin; a browser sets Origin on every same-origin write by itself, so the
 * extra header is belt and braces, never a replacement for that rule.
 *
 * The interfaces below mirror the Worker's responses key for key. test/milestone8.test.ts checks that at compile time (each one is mutually
 * assignable with the backend type it mirrors) and at run time (the real handlers' bodies carry exactly the keys listed in the *_KEYS arrays).
 * No DOM-only global is used, so the same module runs under the test harness: `globalThis.fetch` is `window.fetch` in a browser.
 */

// ─── shared ─────────────────────────────────────────────────────────────────

export type MissionState =
  | 'COMPILED' | 'R0_READ' | 'R1_STAGED' | 'GATED' | 'R2_AWAITING' | 'R2_APPROVED' | 'R3_LINK_ISSUED' | 'CONFIRMED'
  | 'EXPIRED' | 'DECLINED' | 'FAILED_GATE' | 'CANCELED' | 'INSUFFICIENT_CREDITS';

export type GoalTier = 'research_plan' | 'micro_app';
export type GoalStatus = 'PLANNING' | 'EXECUTING' | 'VERIFYING' | 'AWAITING_APPROVAL' | 'COMPLETED' | 'DECLINED' | 'FAILED' | 'INSUFFICIENT_CREDITS';
export type TaskKind = 'decompose' | 'context_gather' | 'schema_gen' | 'code_gen' | 'verify_bundle' | 'smoke_test' | 'package_install';

export interface ApiErrorBody {
  error: string;
  message: string;
  [extra: string]: unknown;
}

// ─── /api/public/meta, /api/auth/me ─────────────────────────────────────────

export interface PublicMeta {
  app_name: string;
  inbound_domain: string;
  gmail_oauth_enabled: boolean;
  vapid_public_key: string | null;
}

export interface Me {
  member_id: string;
  household_id: string;
  email: string;
  display_name: string | null;
  role: 'owner' | 'adult';
  plan: string;
  timezone: string;
  alias_local: string;
  calendar_connected: boolean;
}

// ─── /api/home ──────────────────────────────────────────────────────────────

export interface EvidenceChip {
  claim_id: string;
  claim: string;
  fact_id: string;
  predicate: string;
  quote: string;
  source: string;
  episode_id: string;
  char_start: number;
  char_end: number;
}

export interface HomeLink {
  url: string;
  merchant_domain: string;
  affiliate_program: string | null;
  issued_at: string;
}

export interface HomeCard {
  run_id: string;
  state: MissionState;
  payload_hash: string | null;
  script: string | null;
  link: HomeLink | null;
  top_up: { endpoint: string; auto_recharge: string | null } | null;
  trigger_key: string;
  template_key: string;
  credit_cost: number;
  title: string;
  why: string;
  r2_label: string;
  recoverable_cents: number;
  urgency: number;
  confidence: number;
  score: number;
  unconfirmed: boolean;
  expires_at: string | null;
  evidence: EvidenceChip[];
}

export interface HomeFeed {
  header: { found_cents: number; filed_count: number; waiting_count: number };
  cards: HomeCard[];
  app_name: string;
  inbound_domain: string;
}

// ─── /api/inbox/*, /api/ingest/file, /api/calendar/sync ─────────────────────

export interface InboxSetup {
  app_name: string;
  inbound_domain: string;
  gmail_oauth_enabled: boolean;
  forwarding_address: string;
  gmail_filter_query: string;
  forwarding_confirm_code: string | null;
  forwarding_confirm_url: string | null;
  forwarding_verified_at: string | null;
  gmail_connected: boolean;
  triage_dropped_bulk_count: number;
}

export interface SyncSummary {
  mode: 'incremental' | 'initial' | 'resync';
  seen: number;
  ingested: number;
  duplicates: number;
  dropped_bulk: number;
  skipped: number;
  has_more: boolean;
  truncated: boolean;
  history_id: string | null;
}

export interface IngestAccepted {
  status: 'accepted' | 'duplicate';
  instance_id: string;
  sha256: string;
  kind?: 'csv' | 'pdf_text';
}

export interface CalendarSyncResult {
  status: 'accepted' | 'already_running';
  instance_id: string;
}

// ─── /api/cards ─────────────────────────────────────────────────────────────

export interface CardBenefit {
  benefit_key: string;
  label: string;
  amount_cents: number;
  cadence: string;
}

export interface CardCatalogEntry {
  card_product: string;
  name: string;
  saved: boolean;
  benefit_count: number;
  benefits: CardBenefit[];
}

export interface CardCatalog {
  cards: CardCatalogEntry[];
  coming_soon: string[];
}

export interface SaveCardsResult {
  saved: string[];
  already_saved: string[];
  sweep: 'started' | 'already_running';
}

// ─── /api/missions/:id/* ────────────────────────────────────────────────────

export type MissionAction = 'start' | 'retry' | 'approve' | 'decline' | 'confirm';

export interface MissionAck {
  status: string;
  run_id: string;
  state?: MissionState;
}

export interface InsufficientCredits {
  error: 'insufficient_credits';
  message: string;
  balance: number;
  needed: number;
  top_up: string;
}

// ─── /api/credits/* ─────────────────────────────────────────────────────────

export interface Pack {
  sku: 'pack_10' | 'pack_25' | 'pack_60';
  credits: number;
  price_cents: number;
}

export interface AutoRecharge {
  enabled: boolean;
  pack_sku: Pack['sku'];
  monthly_cap_cents: number;
  spent_this_month_cents: number;
  has_payment_method: boolean;
}

export interface CreditBalance {
  balance: number;
  subscription_credits: number;
  purchased_credits: number;
  plan: string | null;
  packs: Pack[];
  auto_recharge: AutoRecharge | null;
}

export interface CheckoutSession {
  checkout_url: string;
  session_id: string;
}

// ─── /api/goals/* ───────────────────────────────────────────────────────────

export interface InstallArtifact {
  version: 1;
  app_url: string;
  embed_snippet: { iframe: string; web_component: string };
  cloudflare_pages_patch: { subdomain: string; redirects_file: { path: string; content: string }; dns: { type: 'CNAME'; name: string; target: string } };
  github_pr_bundle: { branch: string; commit_message: string; title: string; files: Array<{ path: string; content: string }> };
}

export interface GoalSummary {
  title?: string;
  slug?: string;
  app_id?: string;
  bundle_sha256?: string;
  version?: number;
  sections?: Array<{ heading: string; body: string }>;
  summary?: string;
  next_steps?: string[];
}

export interface Goal {
  goal_id: string;
  tier: GoalTier;
  status: GoalStatus;
  prompt_text: string;
  credits_reserved: number;
  max_cost_usd: number;
  cost_usd: number;
  approval_hash: string | null;
  preview_url: string | null;
  prod_url: string | null;
  install_artifact: InstallArtifact | null;
  result_summary: GoalSummary | null;
  error_code: string | null;
  created_at: string;
  updated_at: string;
}

export interface GoalTask {
  seq_no: number;
  kind: TaskKind;
  status: 'PENDING' | 'RUNNING' | 'PASSED' | 'FAILED';
  retries: number;
  error_text: string | null;
}

export interface GoalDetail extends Goal {
  tasks: GoalTask[];
}

export interface GoalPreview {
  tier: GoalTier;
  credits: number;
  max_cost_usd: number;
}

export interface GoalCreated extends GoalPreview {
  status: 'accepted';
  goal_id: string;
}

export interface GoalAck {
  status: string;
  goal_id: string;
  state?: GoalStatus;
  instance_id?: string;
}

// ─── /api/receipt/* ─────────────────────────────────────────────────────────

export interface ReceiptLine {
  text: string;
  cents: number | null;
  claim_id: string;
}

export interface ProofQuote {
  quote: string;
  source: string;
  episode_id: string;
  char_start: number;
  char_end: number;
}

export interface ReceiptPayload {
  version: 1;
  receipt_id: string;
  household_id: string;
  week_start: string;
  as_of: string;
  found: { total_cents: number; lines: ReceiptLine[] };
  done: { lines: ReceiptLine[]; counts: { documents_filed: number; facts_updated: number; habits_decayed: number; missions_completed: number } };
  waiting: Array<{ run_id: string; title: string; why: string; state: string; claim_id: string | null }>;
  next_week: ReceiptLine[];
  proof: Array<{ claim_id: string; text: string; facts: Array<{ fact_id: string; predicate: string; quotes: ProofQuote[] }> }>;
  dropped: Array<{ gate: 'G1' | 'G7'; claim_id: string | null }>;
}

export interface ReceiptResponse {
  receipt: ReceiptPayload;
}

export interface PushSubscribed {
  status: 'subscribed';
}

// ─── the exact key sets (a `Record<keyof T, true>` fails to compile if one is missing or extra) ──

const keysOf = <T>(shape: Record<keyof T, true>): Array<keyof T & string> => Object.keys(shape) as Array<keyof T & string>;

export const PUBLIC_META_KEYS = keysOf<PublicMeta>({ app_name: true, inbound_domain: true, gmail_oauth_enabled: true, vapid_public_key: true });
export const HOME_FEED_KEYS = keysOf<HomeFeed>({ header: true, cards: true, app_name: true, inbound_domain: true });
export const HOME_CARD_KEYS = keysOf<HomeCard>({
  run_id: true, state: true, payload_hash: true, script: true, link: true, top_up: true, trigger_key: true, template_key: true, credit_cost: true, title: true,
  why: true, r2_label: true, recoverable_cents: true, urgency: true, confidence: true, score: true, unconfirmed: true, expires_at: true, evidence: true,
});
export const INBOX_SETUP_KEYS = keysOf<InboxSetup>({
  app_name: true, inbound_domain: true, gmail_oauth_enabled: true, forwarding_address: true, gmail_filter_query: true, forwarding_confirm_code: true,
  forwarding_confirm_url: true, forwarding_verified_at: true, gmail_connected: true, triage_dropped_bulk_count: true,
});
export const CREDIT_BALANCE_KEYS = keysOf<CreditBalance>({ balance: true, subscription_credits: true, purchased_credits: true, plan: true, packs: true, auto_recharge: true });
export const GOAL_KEYS = keysOf<Goal>({
  goal_id: true, tier: true, status: true, prompt_text: true, credits_reserved: true, max_cost_usd: true, cost_usd: true, approval_hash: true, preview_url: true,
  prod_url: true, install_artifact: true, result_summary: true, error_code: true, created_at: true, updated_at: true,
});
export const GOAL_DETAIL_KEYS = keysOf<GoalDetail>({ ...(Object.fromEntries(GOAL_KEYS.map((k) => [k, true])) as Record<keyof Goal, true>), tasks: true });
export const CARD_CATALOG_KEYS = keysOf<CardCatalog>({ cards: true, coming_soon: true });
export const ME_KEYS = keysOf<Me>({ member_id: true, household_id: true, email: true, display_name: true, role: true, plan: true, timezone: true, alias_local: true, calendar_connected: true });

// ─── the client ─────────────────────────────────────────────────────────────

export class ApiError extends Error {
  override readonly name = 'ApiError';
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly body: Record<string, unknown>,
  ) {
    super(message);
  }
  /** The 402 a mission start or retry answers when the credits do not cover it. */
  get insufficientCredits(): InsufficientCredits | null {
    return this.status === 402 && this.code === 'insufficient_credits' ? (this.body as unknown as InsufficientCredits) : null;
  }
}

export const UNSAFE_METHODS: readonly string[] = ['POST', 'PUT', 'PATCH', 'DELETE'];
export const CSRF_HEADER = 'X-Requested-With';
export const CSRF_VALUE = 'XMLHttpRequest';

/** The slice of `fetch` the client uses. `credentials` is a browser option the Workers type definitions do not know, so the client declares its own. */
export interface FetchInit {
  method?: string;
  headers?: Record<string, string>;
  credentials?: 'include' | 'same-origin' | 'omit';
  body?: string | FormData;
}
export type FetchLike = (input: string, init?: FetchInit) => Promise<Response>;

export interface ApiOptions {
  fetch?: FetchLike;
  /** Called on every 401, so the app can send the member back to /welcome. */
  onUnauthorized?: () => void;
}

export function createApi(options: ApiOptions = {}) {
  const doFetch: FetchLike = options.fetch ?? ((input, init) => globalThis.fetch(input, init as never));

  async function request<T>(method: string, path: string, body?: unknown, extra: { form?: FormData } = {}): Promise<T> {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (UNSAFE_METHODS.includes(method)) headers[CSRF_HEADER] = CSRF_VALUE;
    let payload: string | FormData | undefined;
    if (extra.form !== undefined) payload = extra.form;
    else if (body !== undefined) {
      headers['content-type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await doFetch(path, { method, headers, credentials: 'include', ...(payload === undefined ? {} : { body: payload }) });
    let parsed: unknown = null;
    const text = await res.text();
    if (text !== '') {
      try {
        parsed = JSON.parse(text) as unknown;
      } catch {
        parsed = null;
      }
    }
    if (!res.ok) {
      const b = (parsed !== null && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>;
      if (res.status === 401) options.onUnauthorized?.();
      throw new ApiError(res.status, typeof b['error'] === 'string' ? b['error'] : 'http_error', typeof b['message'] === 'string' ? b['message'] : `Request failed (${res.status}).`, b);
    }
    return parsed as T;
  }

  const get = <T>(path: string) => request<T>('GET', path);
  const post = <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {});

  return {
    request,
    meta: () => get<PublicMeta>('/api/public/meta'),
    me: () => get<Me>('/api/auth/me'),
    logout: () => post<{ status: 'signed_out' }>('/api/auth/logout'),
    home: () => get<HomeFeed>('/api/home'),
    balance: () => get<CreditBalance>('/api/credits/balance'),
    checkout: (pack_sku: Pack['sku']) => post<CheckoutSession>('/api/credits/checkout', { pack_sku }),
    autoRecharge: (settings: { enabled: boolean; pack_sku?: Pack['sku']; monthly_cap_cents?: number }) => post<{ auto_recharge: AutoRecharge | null }>('/api/credits/auto-recharge', settings),
    inboxSetup: () => get<InboxSetup>('/api/inbox/setup'),
    inboxSync: () => post<SyncSummary>('/api/inbox/sync'),
    uploadStatement: (file: File | Blob, name: string) => {
      const form = new FormData();
      form.set('file', file, name);
      form.set('kind', /\.csv$/i.test(name) ? 'csv' : 'pdf_text');
      return request<IngestAccepted>('POST', '/api/ingest/file', undefined, { form });
    },
    calendarSync: () => post<CalendarSyncResult>('/api/calendar/sync'),
    cardCatalog: () => get<CardCatalog>('/api/cards/catalog'),
    saveCards: (card_products: string[]) => post<SaveCardsResult>('/api/cards', { card_products }),
    mission: (run_id: string, action: MissionAction, body?: { payload_hash: string }) => post<MissionAck>(`/api/missions/${encodeURIComponent(run_id)}/${action}`, body),
    goals: () => get<{ goals: Goal[] }>('/api/goals'),
    goal: (goal_id: string) => get<GoalDetail>(`/api/goals/${encodeURIComponent(goal_id)}`),
    goalPreview: (prompt_text: string) => post<GoalPreview>('/api/goals/preview', { prompt_text }),
    createGoal: (prompt_text: string) => post<GoalCreated>('/api/goals', { prompt_text }),
    approveGoal: (goal_id: string, approval_hash: string) => post<GoalAck>(`/api/goals/${encodeURIComponent(goal_id)}/approve`, { approval_hash }),
    declineGoal: (goal_id: string) => post<GoalAck>(`/api/goals/${encodeURIComponent(goal_id)}/decline`),
    retryGoal: (goal_id: string) => post<GoalAck>(`/api/goals/${encodeURIComponent(goal_id)}/retry`),
    receiptLatest: () => get<ReceiptResponse>('/api/receipt/latest'),
    generateReceipt: () => post<ReceiptResponse>('/api/receipt/generate'),
    /** The achievement card as SVG text (the page shows it with an <img>; sharing and download draw this text onto a canvas). */
    shareCardSvg: async (): Promise<string> => {
      const res = await doFetch(SHARE_CARD_URL, { method: 'GET', credentials: 'include' });
      if (res.status === 401) options.onUnauthorized?.();
      if (!res.ok) throw new ApiError(res.status, 'http_error', 'The card is not available right now.', {});
      return res.text();
    },
    pushSubscribe: (endpoint: string) => post<PushSubscribed>('/api/push/subscribe', { endpoint }),
  };
}

export type Api = ReturnType<typeof createApi>;

/** Where the signed-out member goes to sign in. The attestation is required by the Worker for a new account, so the Welcome page sets it itself. */
export const LOGIN_URL = '/api/auth/google/login';
export const loginUrl = (attest18: boolean): string => (attest18 ? `${LOGIN_URL}?attest_18=1` : LOGIN_URL);
export const SHARE_CARD_URL = '/api/receipt/share-card.svg';
