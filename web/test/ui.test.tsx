/**
 * The PWA's screens rendered to markup in every state the brief names (loading, empty, error, partial, full). The presentational panels take their
 * data as props, so each state is rendered directly; the markup is checked for the words, numbers, buttons and links a member actually sees.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppContext, type AppCtx } from '../src/app/context';
import { TopUpPanel } from '../src/components/TopUp';
import { RemoteView } from '../src/components/ui';
import { createApi, type CardCatalog, type CreditBalance, type GoalDetail, type HomeCard, type HomeFeed, type InboxSetup, type Me, type PublicMeta, type ReceiptPayload } from '../src/lib/api';
import { failed, loading, ready, type Remote } from '../src/lib/remote';
import { ApprovalDrawer, GoalComposer, GoalTracker, LiveApps, PastGoals } from '../src/views/Goals';
import { CreditPill, EvidenceChips, HomePanel, MissionCard, ValueHeader } from '../src/views/Home';
import { CardsStep, InboxStep, StepFrame, UploadStep } from '../src/views/Onboarding';
import { ReceiptPanel } from '../src/views/Receipt';
import { GUARANTEES, SettingsPanel } from '../src/views/Settings';
import { SampleReceipt, WelcomeView } from '../src/views/Welcome';

const META: PublicMeta = { app_name: 'Configured Brand', inbound_domain: 'in.configured.test', gmail_oauth_enabled: false, vapid_public_key: null };
const noop = (): void => undefined;
const CTX: AppCtx = {
  api: createApi({ fetch: async () => new Response('{}') }),
  meta: META,
  me: null,
  credits: loading(),
  reloadCredits: noop,
  openTopUp: noop,
  signOut: async () => undefined,
};
const render = (el: ReactElement): string => renderToStaticMarkup(<AppContext.Provider value={CTX}>{el}</AppContext.Provider>);
/** The words on screen: tags removed, entities decoded, whitespace collapsed. */
const words = (el: ReactElement): string =>
  render(el)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
const count = (haystack: string, needle: RegExp): number => haystack.match(needle)?.length ?? 0;
/** True when the button whose text contains `label` carries the HTML `disabled` attribute (not just a `disabled:` Tailwind class). */
function isDisabled(markup: string, label: string): boolean {
  const buttons = [...markup.matchAll(/<button([^>]*)>((?:(?!<\/button>)[\s\S])*)<\/button>/g)];
  const hit = buttons.find((b) => b[2]!.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').includes(label));
  assert.ok(hit !== undefined, `a button labelled "${label}"`);
  return /\sdisabled=""/.test(hit[1]!);
}

// ─── fixtures ───────────────────────────────────────────────────────────────

const chip = (over: Partial<HomeCard['evidence'][number]> = {}): HomeCard['evidence'][number] => ({
  claim_id: 'c1', claim: 'Your Resy credit resets Dec 31', fact_id: 'f1', predicate: 'card_product', quote: 'Amex Platinum', source: 'user_input', episode_id: 'e1', char_start: 0, char_end: 13, ...over,
});
const card = (over: Partial<HomeCard> = {}): HomeCard => ({
  run_id: 'run_1', state: 'R1_STAGED', payload_hash: null, script: null, link: null, top_up: null, trigger_key: 'T_EXPIRING_CREDIT', template_key: 'expiring_credit', credit_cost: 1,
  title: 'Use your $100 Resy credit before Dec 31', why: '$0 used this quarter.', r2_label: 'Stage the booking', recoverable_cents: 10_000, urgency: 0.8, confidence: 1, score: 8_000, unconfirmed: false,
  expires_at: null, evidence: [chip()], ...over,
});
const feed = (cards: HomeCard[], header: Partial<HomeFeed['header']> = {}): HomeFeed => ({ header: { found_cents: 29_900, filed_count: 2, waiting_count: cards.length, ...header }, cards, app_name: 'Configured Brand', inbound_domain: 'in.configured.test' });
const balance = (over: Partial<CreditBalance> = {}): CreditBalance => ({
  balance: 7, subscription_credits: 4, purchased_credits: 3, plan: 'monthly',
  packs: [{ sku: 'pack_10', credits: 10, price_cents: 999 }, { sku: 'pack_25', credits: 25, price_cents: 1999 }, { sku: 'pack_60', credits: 60, price_cents: 3999 }],
  auto_recharge: { enabled: false, pack_sku: 'pack_10', monthly_cap_cents: 2000, spent_this_month_cents: 0, has_payment_method: false }, ...over,
});
const setup = (over: Partial<InboxSetup> = {}): InboxSetup => ({
  app_name: 'Configured Brand', inbound_domain: 'in.configured.test', gmail_oauth_enabled: false, forwarding_address: 'h_ab12cd34ef@in.configured.test', gmail_filter_query: 'subject:(receipt OR order)',
  forwarding_confirm_code: null, forwarding_confirm_url: null, forwarding_verified_at: null, gmail_connected: false, triage_dropped_bulk_count: 0, ...over,
});
const catalog = (over: Partial<CardCatalog> = {}): CardCatalog => ({
  cards: [
    { card_product: 'amex_platinum', name: 'Amex Platinum', saved: false, benefit_count: 9, benefits: [{ benefit_key: 'a', label: 'Resy', amount_cents: 10_000, cadence: 'quarterly' }, { benefit_key: 'b', label: 'Uber', amount_cents: 1_500, cadence: 'monthly' }] },
    { card_product: 'chase_sapphire_reserve', name: 'Chase Sapphire Reserve', saved: true, benefit_count: 4, benefits: [{ benefit_key: 'c', label: 'Travel', amount_cents: 30_000, cadence: 'annual' }] },
  ],
  coming_soon: ['Amex Gold'], ...over,
});
const goal = (over: Partial<GoalDetail> = {}): GoalDetail => ({
  goal_id: 'goal_1', tier: 'micro_app', status: 'EXECUTING', prompt_text: "Build a recipe app for my partner's website", credits_reserved: 5, max_cost_usd: 1.25, cost_usd: 0.04, approval_hash: null, preview_url: null,
  prod_url: null, install_artifact: null, result_summary: null, error_code: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
  tasks: [
    { seq_no: 0, kind: 'decompose', status: 'PASSED', retries: 0, error_text: null }, { seq_no: 1, kind: 'context_gather', status: 'PASSED', retries: 0, error_text: null },
    { seq_no: 2, kind: 'schema_gen', status: 'PASSED', retries: 0, error_text: null }, { seq_no: 3, kind: 'code_gen', status: 'RUNNING', retries: 0, error_text: null },
    { seq_no: 4, kind: 'verify_bundle', status: 'PENDING', retries: 0, error_text: null }, { seq_no: 5, kind: 'smoke_test', status: 'PENDING', retries: 0, error_text: null },
    { seq_no: 6, kind: 'package_install', status: 'PENDING', retries: 0, error_text: null },
  ], ...over,
});
const ART = {
  version: 1 as const, app_url: 'https://app.test/apps/hh_1/recipes',
  embed_snippet: { iframe: '<iframe src="https://app.test/apps/hh_1/recipes?t=tok"></iframe>', web_component: '<hosted-app src="https://app.test/x"></hosted-app>' },
  cloudflare_pages_patch: { subdomain: 'recipes.site.example', redirects_file: { path: '_redirects', content: '/recipes  https://app.test/apps/hh_1/recipes  302\n' }, dns: { type: 'CNAME' as const, name: 'recipes.site.example', target: 'app.test' } },
  github_pr_bundle: { branch: 'add-recipes', commit_message: 'Add', title: 'Add', files: [{ path: 'recipes/index.html', content: '<html></html>' }] },
};
const receipt = (over: Partial<ReceiptPayload> = {}): ReceiptPayload => ({
  version: 1, receipt_id: 'rcpt_1', household_id: 'hh_1', week_start: '2026-11-23', as_of: '2026-11-29T08:00:00Z',
  found: { total_cents: 30_000, lines: [{ text: 'Resy credit unused', cents: 10_000, claim_id: 'k1' }, { text: 'Subscription price rise noticed', cents: null, claim_id: 'k2' }] },
  done: { lines: [{ text: 'Filed 3 receipts', cents: null, claim_id: 'k3' }], counts: { documents_filed: 3, facts_updated: 7, habits_decayed: 0, missions_completed: 1 } },
  waiting: [{ run_id: 'run_1', title: 'Call about the annual fee', why: 'The fee posts Dec 20.', state: 'R1_STAGED', claim_id: 'k4' }],
  next_week: [{ text: 'Anniversary dinner on Saturday', cents: null, claim_id: 'k5' }],
  proof: [{ claim_id: 'k1', text: 'Resy credit unused', facts: [{ fact_id: 'f1', predicate: 'x', quotes: [{ quote: 'Amex Platinum', source: 'user_input', episode_id: 'e1', char_start: 0, char_end: 13 }] }] }],
  dropped: [], ...over,
});

// ─── /welcome ───────────────────────────────────────────────────────────────

test('WELCOME: the cash-recovery headline, the configured brand, a sample receipt, three trust badges, an 18+ gate and a single Google button', () => {
  const t = words(<WelcomeView meta={META} />);
  assert.ok(t.includes('Recover $300+ a year in expiring card perks, price-drop refunds, and closing return windows—while you sleep'));
  assert.ok(t.includes('Configured Brand'));
  assert.ok(t.includes('Continue with Google'));
  assert.ok(t.includes('Sample Sunday receipt') && t.includes('Not your data'));
  for (const badge of ['Redacted before any AI', 'Encrypted vault', 'You approve every step']) assert.ok(t.includes(badge), badge);
  assert.ok(t.includes('I am 18 or older'));
  const markup = render(<WelcomeView meta={META} />);
  assert.equal(count(markup, /Continue with Google/g), 1);
  assert.ok(!markup.includes('href="/api/auth/google/login'), 'with the 18+ box unticked the button is not a link');
  assert.match(markup, /aria-disabled="true"/);
  assert.ok(markup.includes('type="checkbox"'));
  assert.ok(!new RegExp('ha' + 'yes|ask' + 'ha' + 'yes', 'i').test(markup));
});

test('WELCOME: with the 18+ box ticked the button becomes the Google link carrying the attestation the Worker requires', () => {
  const on = render(<WelcomeView meta={META} initiallyAdult />);
  assert.match(on, /<a href="\/api\/auth\/google\/login\?attest_18=1"[^>]*aria-disabled="false"/);
  assert.ok(!words(<WelcomeView meta={META} initiallyAdult />).includes('Confirm you are 18 or older to continue'));
  assert.match(on, /type="checkbox"[^>]*checked=""/);
});

test('WELCOME: with no meta yet the brand slot is empty (never a hardcoded name), and the sample receipt is labelled as a sample', () => {
  const t = words(<WelcomeView meta={null} />);
  assert.ok(!t.includes('Configured Brand'));
  assert.match(render(<WelcomeView meta={null} />), /data-testid="brand"[^>]*><\/p>/);
  assert.ok(words(<SampleReceipt />).includes('$312 found while you slept'));
});

// ─── /onboarding ────────────────────────────────────────────────────────────

test('ONBOARDING step frame: done shows a check, upcoming dims, open shows its body', () => {
  const open = render(<StepFrame n={1} title="T1" subtitle="S1" state="current" open onOpen={noop}><p>OPENBODY</p></StepFrame>);
  assert.ok(open.includes('OPENBODY') && open.includes('aria-expanded="true"') && open.includes('S1'));
  const done = render(<StepFrame n={2} title="T2" subtitle="S2" state="done" open={false} onOpen={noop}><p>CLOSEDBODY</p></StepFrame>);
  assert.ok(!done.includes('CLOSEDBODY') && done.includes('✓') && done.includes('Done') && done.includes('aria-expanded="false"'));
  assert.ok(!done.includes('S2'), 'a finished step shows "Done" instead of its subtitle');
});

test('ONBOARDING step 1 (cards): loading, error, empty, full (selected, saved, coming soon) and the save button', () => {
  const base = { selected: new Set<string>(), saving: false, error: null, saved: false, onRetry: noop, onToggle: noop, onSave: noop, onSkip: noop };
  assert.ok(render(<CardsStep {...base} catalog={loading()} />).includes('data-testid="skeleton"'));
  const err = words(<CardsStep {...base} catalog={failed(new Error('Catalog is down'))} />);
  assert.ok(err.includes('Catalog is down') && err.includes('Try again'));
  assert.ok(words(<CardsStep {...base} catalog={ready(catalog({ cards: [] }))} />).includes('No cards to pick yet'));

  const full = render(<CardsStep {...base} selected={new Set(['amex_platinum'])} catalog={ready(catalog())} />);
  const t = words(<CardsStep {...base} selected={new Set(['amex_platinum'])} catalog={ready(catalog())} />);
  assert.ok(t.includes('No card numbers, ever'));
  assert.ok(t.includes('Amex Platinum') && t.includes('Chase Sapphire Reserve') && t.includes('Amex Gold') && t.includes('Coming soon'));
  assert.ok(t.includes('9 credits tracked · up to $580/yr'), t);
  assert.equal(count(full, /aria-pressed="true"/g), 1, 'one card is selected');
  assert.equal(count(full, /aria-pressed="false"/g), 1);
  assert.equal(count(full, /aria-disabled="true"/g), 1, 'a coming-soon card cannot be picked');
  assert.ok(t.includes('Find my savings') && t.includes('Skip for now'));
  assert.equal(isDisabled(render(<CardsStep {...base} catalog={ready(catalog())} />), 'Find my savings'), true, 'nothing selected: save is disabled');
  assert.equal(isDisabled(full, 'Find my savings'), false, 'a card is selected: save is enabled');
  assert.ok(words(<CardsStep {...base} saved selected={new Set(['amex_platinum'])} catalog={ready(catalog())} />).includes('Update my cards'));
  assert.ok(words(<CardsStep {...base} error="Your cards could not be saved." selected={new Set(['amex_platinum'])} catalog={ready(catalog())} />).includes('Your cards could not be saved.'));
});

test('ONBOARDING step 2 (inbox): address and filter with copy buttons, waiting, Gmail\'s code and Verify Forwarding, verified, the OAuth badge', () => {
  const waiting = words(<InboxStep setup={ready(setup())} onRetry={noop} />);
  assert.ok(waiting.includes('h_ab12cd34ef@in.configured.test') && waiting.includes('subject:(receipt OR order)'));
  assert.equal(count(render(<InboxStep setup={ready(setup())} onRetry={noop} />), /Copy<\/button>/g), 2);
  const wrap = render(<InboxStep setup={ready(setup())} onRetry={noop} />);
  assert.ok(!wrap.includes('truncate') && /data-testid="forwarding-address"/.test(wrap) && /break-all[^>]*data-testid="forwarding-address"/.test(wrap), 'the address the member must copy is never cut off');
  assert.ok(waiting.includes("Waiting for Gmail's confirmation email"));
  assert.ok(waiting.includes('Native Gmail OAuth — Coming after Google CASA audit'));
  assert.ok(!waiting.includes('Verify Forwarding'));

  const caught = setup({ forwarding_confirm_code: '482913', forwarding_confirm_url: 'https://mail-settings.google.com/mail/vf-abc' });
  const m = render(<InboxStep setup={ready(caught)} onRetry={noop} />);
  assert.ok(m.includes('482913') && m.includes('Verify Forwarding'));
  assert.match(m, /<a href="https:\/\/mail-settings\.google\.com\/mail\/vf-abc" target="_blank" rel="noopener noreferrer"/);
  assert.ok(!m.includes("Waiting for Gmail's confirmation email"));

  const unsafe = render(<InboxStep setup={ready(setup({ forwarding_confirm_code: '1', forwarding_confirm_url: 'javascript:alert(1)' }))} onRetry={noop} />);
  assert.ok(!unsafe.includes('javascript:') && !unsafe.includes('Verify Forwarding'), 'an unsafe link is never rendered');

  const verified = words(<InboxStep setup={ready(setup({ forwarding_verified_at: '2026-12-01T00:00:00Z' }))} onRetry={noop} />);
  assert.ok(verified.includes('Forwarding is verified') && !verified.includes("Waiting for Gmail's"));
  const on = render(<InboxStep setup={ready(setup({ gmail_oauth_enabled: true }))} onRetry={noop} />);
  assert.ok(on.includes('href="/api/auth/google/gmail-connect"') && !on.includes('Coming after Google CASA audit'));
  assert.ok(!render(<InboxStep setup={ready(setup())} onRetry={noop} />).includes('gmail-connect'), 'no Gmail connect link while the flag is off');
  assert.ok(render(<InboxStep setup={loading()} onRetry={noop} />).includes('data-testid="skeleton"'));
  assert.ok(words(<InboxStep setup={failed(new Error('nope'))} onRetry={noop} />).includes('nope'));
});

test('ONBOARDING step 3 (statement and alerts): the drop zone, upload results and errors, push states, and the finish button', () => {
  const base = { uploading: false, uploaded: null, uploadError: null, onFile: noop, pushState: 'idle' as const, pushMessage: null, pushAvailable: true, onEnablePush: noop, onFinish: noop };
  const idle = words(<UploadStep {...base} />);
  for (const s of ['Drag a CSV or .txt statement here', 'Choose a file', 'Enable Real-Time Alerts', 'See My Staged Savings →', 'Alerts say only that something is waiting']) assert.ok(idle.includes(s), s);
  assert.match(render(<UploadStep {...base} />), /accept="\.csv,\.txt,text\/csv,text\/plain"/);
  assert.ok(words(<UploadStep {...base} uploading />).includes('Uploading…'));
  assert.ok(words(<UploadStep {...base} uploaded="accepted" />).includes('We are reading it now'));
  assert.ok(words(<UploadStep {...base} uploaded="duplicate" />).includes('We already have that file'));
  assert.ok(words(<UploadStep {...base} uploadError="That is a PDF." />).includes('That is a PDF.'));
  assert.ok(words(<UploadStep {...base} pushState="on" pushMessage="Done." />).includes('Real-time alerts are on'));
  assert.equal(isDisabled(render(<UploadStep {...base} pushAvailable={false} />), 'Enable Real-Time Alerts'), true);
  assert.equal(isDisabled(render(<UploadStep {...base} />), 'Enable Real-Time Alerts'), false);
  assert.equal(isDisabled(render(<UploadStep {...base} pushState="on" />), 'Real-time alerts are on'), true);
  assert.ok(words(<UploadStep {...base} pushState="error" pushMessage="Alerts are blocked." />).includes('Alerts are blocked.'));
});

// ─── / (home) ───────────────────────────────────────────────────────────────

const homeProps = { credits: ready(balance()), busy: {}, errors: {}, now: new Date('2026-12-01T12:00:00Z'), onAction: noop, onRetry: noop, onRetryCredits: noop, onOpenTopUp: noop, onGoOnboarding: noop };

test('HOME: loading, error with retry, empty with a way forward, and the full feed', () => {
  const loadingMarkup = render(<HomePanel {...homeProps} feed={loading()} />);
  assert.ok(loadingMarkup.includes('data-testid="skeleton"'));
  assert.equal(count(loadingMarkup, /h-4 rounded bg-slate-200/g), 6, 'the loading placeholder has six lines');
  const err = words(<HomePanel {...homeProps} feed={failed(new Error('The feed is down'))} />);
  assert.ok(err.includes('The feed is down') && err.includes('Try again'));
  const empty = words(<HomePanel {...homeProps} feed={ready(feed([], { found_cents: 0, filed_count: 0, waiting_count: 0 }))} />);
  assert.ok(empty.includes('Nothing is waiting on you') && empty.includes('Add a card or forward a receipt') && empty.includes('$0'));
  const full = words(<HomePanel {...homeProps} feed={ready(feed([card(), card({ run_id: 'run_2', title: 'Second card' })]))} />);
  assert.ok(full.includes('Found while you slept') && full.includes('$299') && full.includes('2 filed') && full.includes('2 waiting on you'));
  assert.ok(full.includes('Use your $100 Resy credit before Dec 31') && full.includes('Second card'));
  assert.equal(count(render(<HomePanel {...homeProps} feed={ready(feed([card(), card({ run_id: 'run_2' })]))} />), /aria-label="Evidence"/g), 2);
});

test('HOME partial state: cards load but the credit balance does not (a warning and a retry), or credits still load', () => {
  const partial = render(<HomePanel {...homeProps} credits={failed(new Error('x'))} feed={ready(feed([card()]))} />);
  assert.ok(partial.includes('Credits unavailable · Retry'));
  assert.ok(words(<HomePanel {...homeProps} credits={failed(new Error('x'))} feed={ready(feed([card()]))} />).includes('Your cards loaded, but your credit balance did not'));
  assert.ok(partial.includes('Use your $100 Resy credit'), 'the cards are still shown');
  const waiting = render(<HomePanel {...homeProps} credits={loading()} feed={ready(feed([card()]))} />);
  assert.ok(waiting.includes('aria-label="Loading credits"') && waiting.includes('Use your $100 Resy credit'));
});

test('HOME credit pill and header: the two buckets by name, found/filed/waiting', () => {
  const pill = words(<CreditPill credits={ready(balance({ subscription_credits: 12, purchased_credits: 30 }))} onOpen={noop} onRetry={noop} />);
  assert.ok(pill.includes('12 monthly') && pill.includes('30 purchased'));
  assert.match(render(<CreditPill credits={ready(balance())} onOpen={noop} onRetry={noop} />), /aria-label="Credits: 4 monthly and 3 purchased\. Open top-up\."/);
  assert.match(render(<ValueHeader header={{ found_cents: 123_456, filed_count: 4, waiting_count: 1 }} />), /data-testid="found">\$1,234\.56</);
  assert.ok(words(<ValueHeader header={{ found_cents: 0, filed_count: 0, waiting_count: 0 }} />).includes('$0'));
  const hero = render(<ValueHeader header={{ found_cents: 1, filed_count: 0, waiting_count: 0 }} />);
  assert.ok(hero.includes('bg-teal-700') && hero.includes('text-white') && !hero.includes('bg-white'), 'white text must never sit on the white card background (seen in a real browser)');
});

test('HOME mission card: category, recoverable dollars, credit cost, evidence you can open, and the buttons for each state', () => {
  const props = { busy: null, error: null, now: new Date('2026-12-01T12:00:00Z'), onAction: noop };
  const staged = words(<MissionCard {...props} card={card({ expires_at: '2026-12-04T12:00:00Z' })} />);
  for (const s of ['Card perk', '$100 to recover', '1 credit', 'Stage the booking', 'Not for me', 'Offer ends in 3 days']) assert.ok(staged.includes(s), s);
  const claim = words(<MissionCard {...props} card={card({ template_key: 'warranty_claim', credit_cost: 3, recoverable_cents: 0 })} />);
  assert.ok(claim.includes('Warranty') && claim.includes('3 credits') && !claim.includes('to recover'));
  const awaiting = words(<MissionCard {...props} card={card({ state: 'R2_AWAITING', payload_hash: 'h', script: 'Hello, I am calling about my annual fee.' })} />);
  assert.ok(awaiting.includes('Approve') && awaiting.includes('Not for me') && awaiting.includes('Hello, I am calling about my annual fee.'));
  assert.ok(words(<MissionCard {...props} card={card({ state: 'R2_AWAITING', payload_hash: null })} />).includes('Getting this ready…'));
  assert.ok(words(<MissionCard {...props} card={card({ state: 'R2_APPROVED' })} />).includes('Preparing your link…'));
  const linked = render(<MissionCard {...props} card={card({ state: 'R3_LINK_ISSUED', link: { url: 'https://resy.example/book', merchant_domain: 'resy.example', affiliate_program: null, issued_at: '' } })} />);
  assert.match(linked, /<a href="https:\/\/resy\.example\/book" target="_blank" rel="noopener noreferrer"[^>]*>Open link<\/a>/);
  assert.ok(linked.includes('I did it'));
  assert.ok(!render(<MissionCard {...props} card={card({ state: 'R3_LINK_ISSUED', link: { url: 'javascript:alert(1)', merchant_domain: 'x', affiliate_program: null, issued_at: '' } })} />).includes('javascript:'));
  const halted = words(<MissionCard {...props} card={card({ state: 'INSUFFICIENT_CREDITS', top_up: { endpoint: '/api/credits/checkout', auto_recharge: 'cap_reached' } })} />);
  assert.ok(halted.includes('Out of credits') && halted.includes('cap reached') && halted.includes('Top up credits') && halted.includes('Retry'));
  assert.ok(words(<MissionCard {...props} card={card({ unconfirmed: true })} />).includes('Needs your history to confirm'));
  assert.ok(words(<MissionCard {...props} card={card()} error="That did not go through." />).includes('That did not go through.'));
  const busy = render(<MissionCard {...props} busy="start" card={card()} />);
  assert.match(busy, /aria-busy="true"/);
  assert.equal(isDisabled(busy, 'Stage the booking'), true, 'the button that is working is disabled');
  assert.equal(isDisabled(busy, 'Not for me'), true, 'and so is the other one while it runs');
  assert.equal(isDisabled(render(<MissionCard {...props} busy={null} card={card()} />), 'Not for me'), false);
  assert.ok(words(<MissionCard {...props} card={card({ state: 'CONFIRMED' })} />).includes('Nothing to do on this card yet.'));
});

test('HOME evidence chips: verbatim quotes in expandable chips, none when there is no evidence', () => {
  const m = render(<EvidenceChips chips={[chip(), chip({ claim_id: 'c2', fact_id: 'f2', claim: 'The fee posts Dec 20', quote: 'annual fee $895 posts 2026-12-20' })]} />);
  assert.equal(count(m, /<details/g), 2);
  assert.ok(m.includes('“Amex Platinum”') && m.includes('“annual fee $895 posts 2026-12-20”') && m.includes('From your user input'));
  assert.equal(render(<EvidenceChips chips={[]} />), '');
});

// ─── top-up modal ───────────────────────────────────────────────────────────

test('TOP-UP: the three non-expiring packs with prices, the two buckets, the reason, auto-recharge on and off, Stripe return messages and errors', () => {
  const base = { balance: balance(), buying: null, error: null, autoRechargeBusy: false, onBuy: noop, onAutoRecharge: noop };
  const m = render(<TopUpPanel {...base} />);
  assert.equal(count(m, /aria-label="Buy \d+ credits for/g), 3);
  const t = words(<TopUpPanel {...base} />);
  for (const s of ['10 credits', '25 credits', '60 credits', '$9.99', '$19.99', '$39.99', 'never expire', '4 monthly', '3 purchased', 'Monthly credits are used first', 'Auto-recharge', 'Off']) assert.ok(t.includes(s), s);
  assert.ok(t.includes('Buy a pack first so Stripe can save your card'));
  assert.equal(count(m, /· never expire/g), 3, 'each pack says its credits never expire');
  assert.ok(words(<TopUpPanel {...base} reason={'"Annual fee" needs 1 credit.'} />).includes('"Annual fee" needs 1 credit.'));
  assert.ok(words(<TopUpPanel {...base} returned="success" />).includes('Your credits land in a few seconds'));
  assert.ok(words(<TopUpPanel {...base} returned="canceled" />).includes('Nothing was charged'));
  assert.ok(words(<TopUpPanel {...base} error="Checkout could not start." />).includes('Checkout could not start.'));
  const on = words(<TopUpPanel {...base} balance={balance({ auto_recharge: { enabled: true, pack_sku: 'pack_25', monthly_cap_cents: 5000, spent_this_month_cents: 1999, has_payment_method: true } })} />);
  assert.ok(on.includes('On · $19.99 of $50 used this month') && on.includes('Turn off') && !on.includes('Buy a pack first so Stripe'));
  assert.ok(words(<TopUpPanel {...base} balance={balance({ auto_recharge: null })} />).includes('Not available'));
  assert.match(render(<TopUpPanel {...base} buying="pack_25" />), /aria-busy="true"/);
  const caps = render(<TopUpPanel {...base} />);
  for (const cap of ['$20', '$50', '$100', '$200']) assert.ok(caps.includes(`>${cap}<`), cap);
  const big = render(<TopUpPanel {...base} balance={balance({ auto_recharge: { enabled: false, pack_sku: 'pack_60', monthly_cap_cents: 5000, spent_this_month_cents: 0, has_payment_method: true } })} />);
  assert.ok(!big.includes('>$20<') && big.includes('>$50<'), 'the $39.99 pack cannot be given a $20 monthly limit');
});

// ─── /goals ─────────────────────────────────────────────────────────────────

test('GOALS composer: quick starts, the exact cost and cap before submit (or why not), and a disabled start until the cost is known', () => {
  const base = { prompt: '', preview: null, submitting: false, error: null, onPrompt: noop, onSubmit: noop };
  const idle = words(<GoalComposer {...base} />);
  assert.ok(idle.includes("Build a photo-parsing recipe app for my partner's website") && idle.includes('Compare 3 contractor quotes & draft negotiation reply'));
  assert.ok(idle.includes('The exact cost shows here before you start'));
  assert.equal(isDisabled(render(<GoalComposer {...base} />), 'Start'), true);
  assert.equal(isDisabled(render(<GoalComposer {...base} prompt="Build an app" preview={loading()} />), 'Start'), true, 'no cost yet: no start');
  assert.ok(words(<GoalComposer {...base} prompt="Build an app" preview={loading()} />).includes('Checking the cost…'));
  assert.ok(words(<GoalComposer {...base} prompt="Build an app" preview={failed(new Error('Cost unavailable'))} />).includes('Cost unavailable'));
  const ready5 = words(<GoalComposer {...base} prompt="Build an app" preview={ready({ tier: 'micro_app', credits: 5, max_cost_usd: 1.25 })} />);
  assert.ok(ready5.includes('5 credits') && ready5.includes('$1.25') && ready5.includes('Start for 5 credits') && ready5.includes('every credit back'));
  const ready3 = words(<GoalComposer {...base} prompt="Compare quotes" preview={ready({ tier: 'research_plan', credits: 3, max_cost_usd: 0.75 })} />);
  assert.ok(ready3.includes('3 credits') && ready3.includes('$0.75') && ready3.includes('Start for 3 credits'));
  assert.equal(isDisabled(render(<GoalComposer {...base} prompt="Compare quotes" preview={ready({ tier: 'research_plan', credits: 3, max_cost_usd: 0.75 })} />), 'Start for 3 credits'), false);
  assert.ok(words(<GoalComposer {...base} prompt="x" error="That did not go through." preview={null} />).includes('That did not go through.'));
  assert.match(render(<GoalComposer {...base} prompt="Build an app" submitting preview={ready({ tier: 'micro_app', credits: 5, max_cost_usd: 1.25 })} />), /aria-busy="true"/);
});

test('GOALS tracker: the DAG step by step, the current step, self-corrections, failures and declines with the refund', () => {
  const m = render(<GoalTracker goal={goal()} />);
  const t = words(<GoalTracker goal={goal()} />);
  for (const s of ['Building', '5 credits · up to $1.25', 'Plan the work', 'Gather what we know', 'Design the data', 'Write it', 'Safety check', 'Test run', 'Prepare the install kit']) assert.ok(t.includes(s), s);
  assert.equal(count(m, /aria-current="step"/g), 1, 'the running step is marked');
  assert.ok(!t.includes('corrected its own work'));
  const fixed = goal({ tasks: goal().tasks.map((x) => (x.kind === 'code_gen' ? { ...x, retries: 2, status: 'PASSED' as const } : x)) });
  assert.ok(words(<GoalTracker goal={fixed} />).includes('fixed 2×') && words(<GoalTracker goal={fixed} />).includes('corrected its own work 2 times'));
  assert.ok(words(<GoalTracker goal={goal({ tasks: [] })} />).includes('Planning the steps…'));
  const failedGoal = words(<GoalTracker goal={goal({ status: 'FAILED', error_code: 'REPAIR_EXHAUSTED' })} />);
  assert.ok(failedGoal.includes('Could not finish (credits refunded)') && failedGoal.includes('safety checks after two corrections') && failedGoal.includes('went back to your balance'));
  assert.ok(words(<GoalTracker goal={goal({ status: 'DECLINED' })} />).includes('You declined this one.'));
  assert.ok(words(<GoalTracker goal={goal({ status: 'COMPLETED' })} />).includes('Done'));
});

test('GOALS approval drawer: the sandboxed live preview, copyable embed code and route patch, Approve & Publish Live and Decline & Refund', () => {
  const props = { busy: null, error: null, onApprove: noop, onDecline: noop };
  const g = goal({ status: 'AWAITING_APPROVAL', approval_hash: 'hash', preview_url: 'https://app.test/apps/hh_1/recipes/preview', install_artifact: ART });
  const m = render(<ApprovalDrawer {...props} goal={g} />);
  const t = words(<ApprovalDrawer {...props} goal={g} />);
  assert.match(m, /<iframe title="Live preview" src="https:\/\/app\.test\/apps\/hh_1\/recipes\/preview" sandbox="allow-scripts allow-same-origin allow-forms" allow="camera"/);
  for (const s of ['Review before it goes live', 'Put it on your website', '&lt;iframe src=', 'hosted-app', '_redirects', '/recipes https://app.test/apps/hh_1/recipes 302', 'recipes.site.example', 'app.test', 'Approve & Publish Live', 'Decline & Refund', 'Nothing is installed for you']) assert.ok(t.includes(s.replace('&lt;', '<')), s);
  assert.equal(count(m, /Copy<\/button>/g), 3);
  assert.equal(isDisabled(m, 'Approve & Publish Live'), false, 'approve is enabled when the hash is there');
  assert.equal(isDisabled(m, 'Decline & Refund'), false);
  assert.equal(isDisabled(render(<ApprovalDrawer {...props} goal={{ ...g, approval_hash: null }} />), 'Approve & Publish Live'), true, 'no hash, no approve');
  assert.equal(isDisabled(render(<ApprovalDrawer {...props} goal={g} busy="approve" />), 'Decline & Refund'), true, 'while one is in flight the other waits');
  assert.ok(words(<ApprovalDrawer {...props} goal={{ ...g, preview_url: 'javascript:alert(1)' }} />).includes('The preview is not available yet.'));
  assert.ok(!render(<ApprovalDrawer {...props} goal={{ ...g, preview_url: 'javascript:alert(1)' }} />).includes('javascript:'));
  assert.ok(words(<ApprovalDrawer {...props} goal={g} error="The preview changed." />).includes('The preview changed.'));
  assert.match(render(<ApprovalDrawer {...props} goal={g} busy="approve" />), /aria-busy="true"/);
  const plan = words(<ApprovalDrawer {...props} goal={goal({ tier: 'research_plan', status: 'AWAITING_APPROVAL', approval_hash: 'h', credits_reserved: 3, max_cost_usd: 0.75, result_summary: { title: 'Quote comparison', summary: 'Three quotes side by side.', sections: [{ heading: 'Price', body: 'A is cheapest.' }] } })} />);
  assert.ok(plan.includes('Quote comparison') && plan.includes('A is cheapest.') && !render(<ApprovalDrawer {...props} goal={goal({ tier: 'research_plan', status: 'AWAITING_APPROVAL' })} />).includes('<iframe'));
});

test('GOALS lists: live apps with Launch links (only completed goals with a safe address), and past goals with their states', () => {
  const done = goal({ goal_id: 'goal_a', status: 'COMPLETED', prod_url: 'https://app.test/apps/hh_1/recipes', result_summary: { title: 'Jo Recipe Book' } });
  const live = render(<LiveApps goals={[done, goal({ goal_id: 'goal_b', status: 'EXECUTING' }), goal({ goal_id: 'goal_c', status: 'COMPLETED', prod_url: 'javascript:x' }), goal({ goal_id: 'goal_d', status: 'COMPLETED', prod_url: null })]} />);
  assert.equal(count(live, /Launch<\/a>/g), 1);
  assert.match(live, /<a href="https:\/\/app\.test\/apps\/hh_1\/recipes" target="_blank" rel="noopener noreferrer"/);
  assert.ok(live.includes('Jo Recipe Book') && !live.includes('javascript:'));
  assert.ok(!render(<LiveApps goals={[goal({ status: 'EXECUTING', prod_url: 'https://app.test/apps/hh_1/early' })]} />).includes('Launch'), 'only finished goals are live');
  assert.equal(render(<LiveApps goals={[goal()]} />), '');
  const past = render(<PastGoals goals={[done, goal({ goal_id: 'goal_e', status: 'DECLINED' })]} selected="goal_a" onSelect={noop} />);
  assert.ok(past.includes('Done') && past.includes('Declined (credits refunded)') && count(past, /aria-pressed="true"/g) === 1);
  assert.equal(render(<PastGoals goals={[]} selected={null} onSelect={noop} />), '');
});

// ─── /receipt ───────────────────────────────────────────────────────────────

test('RECEIPT: loading, error, empty, and the full five sections with proof quotes and the share card', () => {
  const props = { generating: false, error: null, onGenerate: noop, onRetry: noop, onGoHome: noop };
  assert.ok(render(<ReceiptPanel {...props} receipt={loading()} />).includes('data-testid="skeleton"'));
  assert.ok(words(<ReceiptPanel {...props} receipt={failed(new Error('No receipt yet.'))} />).includes('No receipt yet.'));
  const emptyPayload = receipt({ found: { total_cents: 0, lines: [] }, done: { lines: [], counts: { documents_filed: 0, facts_updated: 0, habits_decayed: 0, missions_completed: 0 } }, waiting: [], next_week: [], proof: [] });
  assert.ok(words(<ReceiptPanel {...props} receipt={ready({ receipt: emptyPayload })} />).includes('Your first receipt is on its way'));

  const m = render(<ReceiptPanel {...props} receipt={ready({ receipt: receipt() })} />);
  const t = words(<ReceiptPanel {...props} receipt={ready({ receipt: receipt() })} />);
  for (const s of ['Week of Nov 23', 'Found', 'Done', 'Waiting on one tap', 'Next week', 'Proof', 'Generate Fresh Receipt', 'Resy credit unused', '$100', 'Filed 3 receipts', '3 documents filed', 'Call about the annual fee', 'Anniversary dinner on Saturday', '“Amex Platinum”', 'Share your win', 'Share', 'Download image']) assert.ok(t.includes(s), s);
  assert.match(m, /data-testid="receipt-found">\$300</);
  assert.match(m, /<img src="\/api\/receipt\/share-card\.svg" alt="Your achievement card/);
  assert.ok(t.includes('No merchants, cards, dates or names'));
  assert.ok(t.includes('Open Home'), 'a waiting card links to Home');
  const zero = render(<ReceiptPanel {...props} receipt={ready({ receipt: receipt({ found: { total_cents: 30_000, lines: [{ text: 'Noticed a price rise', cents: 0, claim_id: 'k9' }] } }) })} />);
  assert.ok(zero.includes('Noticed a price rise') && !zero.includes('shrink-0">$0<'), 'a line worth nothing shows no amount');
  assert.ok(!words(<ReceiptPanel {...props} receipt={ready({ receipt: receipt({ waiting: [] }) })} />).includes('Open Home'));
  const quiet = words(<ReceiptPanel {...props} receipt={ready({ receipt: receipt({ waiting: [], done: { lines: [], counts: { documents_filed: 0, facts_updated: 0, habits_decayed: 0, missions_completed: 0 } } }) })} />);
  assert.ok(quiet.includes('Nothing is waiting on you.') && quiet.includes('Nothing finished this week yet.'), 'partial: some sections empty, the rest full');
  assert.ok(words(<ReceiptPanel {...props} error="The receipt could not be generated." receipt={ready({ receipt: receipt() })} />).includes('The receipt could not be generated.'));
  assert.match(render(<ReceiptPanel {...props} generating receipt={ready({ receipt: receipt() })} />), /aria-busy="true"/);
});

// ─── /settings ──────────────────────────────────────────────────────────────

const ME: Omit<Me, 'calendar_connected'> = { member_id: 'm', household_id: 'h', email: 'member@example.org', display_name: 'Member', role: 'owner', plan: 'monthly', timezone: 'America/New_York', alias_local: 'h_x' };

test('SETTINGS: privacy guarantees, inbox status with manual sync, billing with auto-recharge, sign out; loading, error and partial states', () => {
  const props = { me: ready({ ...ME, calendar_connected: true }), setup: ready(setup()), credits: ready(balance()), syncing: false, syncResult: null, syncMessage: null, onSync: noop, onOpenTopUp: noop, onRetry: noop, onSignOut: noop, signingOut: false };
  const t = words(<SettingsPanel {...props} />);
  for (const g of GUARANTEES) assert.ok(t.includes(g.title), g.title);
  for (const s of ['SSNs, account and card numbers are masked', 'one-time codes', 'You approve every step', 'Encrypted vault']) assert.ok(t.includes(s) || GUARANTEES.some((g) => g.body.includes(s) || g.title.includes(s)), s);
  for (const s of ['h_ab12cd34ef@in.configured.test', 'Forwarding not verified yet', '0 promotional emails skipped so far', 'Native Gmail OAuth — Coming after Google CASA audit', 'Plan: monthly', '7 credits (4 monthly · 3 purchased, never expire)', 'Auto-recharge is off.', 'Top up or change auto-recharge', 'Signed in as member@example.org', 'Sign out']) assert.ok(t.includes(s), s);
  assert.ok(!t.includes('Sync Gmail now'), 'manual sync is offered only with a connected Gmail');
  assert.ok(!/data-testid="auto-recharge"[^>]*hidden/.test(render(<SettingsPanel {...props} />)), 'the auto-recharge line is visible');

  const connected = words(<SettingsPanel {...props} setup={ready(setup({ gmail_connected: true, forwarding_verified_at: '2026-12-01T00:00:00Z' }))} syncResult={{ mode: 'incremental', seen: 5, ingested: 3, duplicates: 1, dropped_bulk: 1, skipped: 0, has_more: true, truncated: false, history_id: '9' }} />);
  assert.ok(connected.includes('Sync Gmail now') && connected.includes('Forwarding verified') && connected.includes('Read 5 messages: 3 new, 1 already had, 1 promotions skipped.') && connected.includes('sync again'));
  assert.ok(words(<SettingsPanel {...props} setup={ready(setup({ gmail_oauth_enabled: true }))} />).includes('Connect Gmail'));
  assert.ok(words(<SettingsPanel {...props} setup={ready(setup({ gmail_connected: true }))} syncMessage="Google no longer allows this connection." />).includes('Google no longer allows this connection.'));
  const auto = words(<SettingsPanel {...props} credits={ready(balance({ auto_recharge: { enabled: true, pack_sku: 'pack_10', monthly_cap_cents: 2000, spent_this_month_cents: 999, has_payment_method: true } }))} />);
  assert.ok(auto.includes('Auto-recharge is on: $9.99 of $20 used this month.'));
  const partial = render(<SettingsPanel {...props} setup={failed(new Error('Inbox is down'))} credits={loading()} />);
  assert.ok(partial.includes('Inbox is down') && partial.includes('data-testid="skeleton"') && partial.includes('Sign out') && partial.includes('Your privacy'), 'what loaded is shown; what did not says so');
  assert.match(render(<SettingsPanel {...props} signingOut />), /aria-busy="true"/);
});

// ─── the generic three-state view ───────────────────────────────────────────

test('RemoteView renders loading, error (with retry only if given), empty and ready', () => {
  const view = (state: Remote<number[]>, extra: { onRetry?: () => void } = {}) => render(<RemoteView state={state} {...extra} isEmpty={(d) => d.length === 0} empty={<p>nothing here</p>}>{(d) => <p>{d.join(',')}</p>}</RemoteView>);
  assert.ok(view(loading()).includes('data-testid="skeleton"'));
  assert.ok(view(failed(new Error('boom')), { onRetry: noop }).includes('Try again'));
  assert.ok(!view(failed(new Error('boom'))).includes('Try again'));
  assert.ok(view(ready([])).includes('nothing here'));
  assert.ok(view(ready([1, 2])).includes('1,2'));
  assert.match(view(failed(new Error('boom'))), /role="alert"/);
});
