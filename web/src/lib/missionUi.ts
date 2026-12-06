/**
 * web/src/lib/missionUi.ts — which buttons a Home card shows, from the state MissionRunWF has put it in (Claude.md §5.1), plus the labels.
 *
 *   R1_STAGED               the card is private and waiting: Start (its r2_label) or "Not for me"
 *   COMPILED/R0_READ/GATED  MissionRunWF is working: no buttons
 *   R2_AWAITING             staged for approval, with a payload_hash: Approve (sends that hash) or "Not for me"
 *   R2_APPROVED             the link is being prepared: no buttons
 *   R3_LINK_ISSUED          Open the link (it is a deep link; nothing is booked for you), then "I did it" confirms
 *   INSUFFICIENT_CREDITS    halted for credits: top up, then Retry (the same run restarts as <run_id>~<n>)
 */

import type { HomeCard, MissionAction, MissionState } from './api';

export type CardAction = 'start' | 'approve' | 'decline' | 'open_link' | 'confirm' | 'retry' | 'topup';

/** States in which MissionRunWF is still working and Home should keep polling. */
export const WORKING_STATES: readonly MissionState[] = ['COMPILED', 'R0_READ', 'GATED', 'R2_APPROVED'];

export function cardActions(card: Pick<HomeCard, 'state' | 'payload_hash' | 'link'>): CardAction[] {
  switch (card.state) {
    case 'R1_STAGED':
      return ['start', 'decline'];
    case 'R2_AWAITING':
      return card.payload_hash === null ? [] : ['approve', 'decline'];
    case 'R3_LINK_ISSUED':
      return card.link === null ? ['confirm'] : ['open_link', 'confirm'];
    case 'INSUFFICIENT_CREDITS':
      return ['topup', 'retry'];
    default:
      return [];
  }
}

export const isWorking = (card: Pick<HomeCard, 'state' | 'payload_hash'>): boolean =>
  WORKING_STATES.includes(card.state) || (card.state === 'R2_AWAITING' && card.payload_hash === null);

/** Which API call a button makes. Open link is a plain link, and Top up opens the modal; neither calls a mission endpoint. */
export function missionCall(action: CardAction): MissionAction | null {
  switch (action) {
    case 'start':
    case 'approve':
    case 'decline':
    case 'confirm':
    case 'retry':
      return action;
    default:
      return null;
  }
}

const CATEGORY_BY_TEMPLATE: Readonly<Record<string, string>> = {
  expiring_credit: 'Card perk',
  annual_fee_roi: 'Card fee',
  anniv_dining: 'Dinner',
  subscription_creep: 'Subscription',
  return_deadline: 'Return window',
  warranty_claim: 'Warranty',
  price_drop_claim: 'Price drop',
  delay_claim: 'Travel delay',
  family_event: 'Family',
  drop_alarm: 'Drop alarm',
  flight_watch: 'Flight',
};

export const categoryOf = (template_key: string): string => CATEGORY_BY_TEMPLATE[template_key] ?? 'Savings';

export const BUTTON_LABELS: Readonly<Record<CardAction, string>> = {
  start: 'Start',
  approve: 'Approve',
  decline: 'Not for me',
  open_link: 'Open link',
  confirm: 'I did it',
  retry: 'Retry',
  topup: 'Top up credits',
};

/** The words for a card MissionRunWF is still working on. */
export const workingLabel = (card: Pick<HomeCard, 'state'>): string => (card.state === 'R2_APPROVED' ? 'Preparing your link…' : 'Getting this ready…');
