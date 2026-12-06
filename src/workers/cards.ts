/**
 * src/workers/cards.ts — onboarding step 1: which cards the member carries (Claude.md §7, "Cards" screen).
 *
 *   GET  /api/cards/catalog   the card products benefit_catalog can track, with their credits, which of them this household has saved,
 *                             and the names of cards that are NOT tracked yet (so the picker never offers a card that would do nothing)
 *   POST /api/cards           {"card_products": ["amex_platinum", ...]} saves each as a card_account with a grounded card_product fact,
 *                             computes its credit periods (a card with no history yet is 'unconfirmed', never 'unused'), and starts the sweep
 *
 * No card number is ever taken: the only input is a product key from the catalogue. The fact's source is a server-built user_input episode.
 */

import { recomputeCreditPeriods } from '../ingest/spend';
import { writeFact } from '../graph/writeFact';
import { sha256Hex } from '../crypto/vault';
import type { Env } from '../types';
import type { Auth } from './auth';
import { error, isAlreadyExists, json } from './http';

/** Display names for the products in benefit_catalog. A product without an entry is shown by its key, title-cased. */
export const CARD_NAMES: Readonly<Record<string, string>> = {
  amex_platinum: 'Amex Platinum',
  chase_sapphire_reserve: 'Chase Sapphire Reserve',
  capital_one_venture_x: 'Capital One Venture X',
};

/** Cards members ask for that benefit_catalog does not hold yet. Adding one means adding verified catalog rows, never a guess. */
export const COMING_SOON: readonly string[] = ['Amex Gold', 'Chase Sapphire Preferred', 'Capital One Venture'];

export const MAX_CARDS_PER_REQUEST = 10;

const nameOf = (product: string): string => CARD_NAMES[product] ?? product.split('_').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

interface CatalogRow {
  benefit_key: string;
  card_product: string;
  label: string;
  amount_cents: number;
  cadence: string;
}

async function catalogRows(db: D1Database): Promise<CatalogRow[]> {
  return (await db.prepare('SELECT benefit_key, card_product, label, amount_cents, cadence FROM benefit_catalog ORDER BY card_product, benefit_key').all<CatalogRow>()).results;
}

const savedProducts = async (db: D1Database, household_id: string): Promise<Set<string>> =>
  new Set((await db.prepare(`SELECT DISTINCT value_text FROM facts_current WHERE household_id = ? AND predicate = 'card_product'`).bind(household_id).all<{ value_text: string | null }>()).results.map((r) => r.value_text ?? ''));

export async function handleCardCatalog(env: Pick<Env, 'DB'>, auth: Auth): Promise<Response> {
  const [rows, saved] = await Promise.all([catalogRows(env.DB), savedProducts(env.DB, auth.household_id)]);
  const products = [...new Set(rows.map((r) => r.card_product))];
  return json(200, {
    cards: products.map((product) => {
      const benefits = rows.filter((r) => r.card_product === product);
      return {
        card_product: product,
        name: nameOf(product),
        saved: saved.has(product),
        benefit_count: benefits.length,
        benefits: benefits.map((b) => ({ benefit_key: b.benefit_key, label: b.label, amount_cents: b.amount_cents, cadence: b.cadence })),
      };
    }),
    coming_soon: COMING_SOON,
  });
}

export async function handleSaveCards(request: Request, env: Pick<Env, 'DB' | 'NIGHTLY_SWEEP_WF'>, auth: Auth, now: Date): Promise<Response> {
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const raw = body !== null && typeof body === 'object' ? (body as Record<string, unknown>)['card_products'] : undefined;
  if (!Array.isArray(raw) || raw.length === 0 || !raw.every((x) => typeof x === 'string')) return error(400, 'bad_request', 'Send {"card_products": ["amex_platinum", ...]}.');
  if (raw.length > MAX_CARDS_PER_REQUEST) return error(400, 'too_many_cards', `At most ${MAX_CARDS_PER_REQUEST} cards at a time.`);
  const wanted = [...new Set(raw as string[])];
  const known = new Set((await catalogRows(env.DB)).map((r) => r.card_product));
  const unknown = wanted.filter((p) => !known.has(p));
  if (unknown.length > 0) return json(400, { error: 'unknown_card_product', message: 'Choose cards from the catalogue. No card numbers, ever.', unknown });

  const have = await savedProducts(env.DB, auth.household_id);
  const saved: string[] = [];
  const at = now.toISOString();
  for (const product of wanted) {
    if (have.has(product)) continue;
    const name = nameOf(product);
    const text = `I carry the ${name}.`;
    const episode_id = `ep_card_${(await sha256Hex(`${auth.household_id}:card:${product}`)).slice(0, 24)}`;
    await env.DB
      .prepare(`INSERT OR IGNORE INTO episodes (episode_id, household_id, source, redacted_text, sha256, occurred_at, received_at, redaction_status) VALUES (?, ?, 'user_input', ?, ?, ?, ?, 'clean')`)
      .bind(episode_id, auth.household_id, text, await sha256Hex(`${auth.household_id}:${text}`), at, at)
      .run();
    const start = text.indexOf(name);
    const res = await writeFact(env.DB, { household_id: auth.household_id, source_episode_id: episode_id, subject: { type: 'card_account', name }, predicate: 'card_product', value_text: product, confidence: 1, quotes: [{ quote: name, char_start: start, char_end: start + name.length }] });
    if (res.status !== 'written' && res.status !== 'reaffirmed') return error(500, 'card_not_saved', 'That card could not be saved.');
    saved.push(product);
  }
  if (saved.length > 0) {
    const today = at.slice(0, 10);
    await recomputeCreditPeriods(env.DB, auth.household_id, { from: today, to: today }, now);
  }
  // the sweep stages the first cards right away; one instance per household per minute, so a double tap starts it once
  const stamp = at.slice(0, 16).replace(/\D/g, '');
  let sweep: 'started' | 'already_running' = 'started';
  try {
    await env.NIGHTLY_SWEEP_WF.create({ id: `cards_${auth.household_id}_${stamp}`, params: { household_id: auth.household_id } });
  } catch (err) {
    if (!isAlreadyExists(err)) throw err;
    sweep = 'already_running';
  }
  return json(200, { saved, already_saved: wanted.filter((p) => have.has(p)), sweep });
}
