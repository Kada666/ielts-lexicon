import { dayKey } from '../review/scheduler';
import type { ReviewEvent } from '../types';

export interface ReviewReceiptTime {
  seconds: number;
  nanoseconds: number;
}

export interface CloudReviewRow {
  event: ReviewEvent;
  received?: ReviewReceiptTime;
}

export interface ReviewHistoryCursor {
  received?: ReviewReceiptTime;
  timingChecked?: boolean;
}

export const REVIEW_HISTORY_PREFIX = 'review-cloud-event:';
export const REVIEW_HISTORY_EPOCH = 'review-cloud-epoch';
export const REVIEW_HISTORY_CURSOR = 'review-cloud-cursor';

export function laterReceipt(left: ReviewReceiptTime | undefined, right: ReviewReceiptTime | undefined) {
  if (!left || !right) return left ?? right;
  return right.seconds > left.seconds || (right.seconds === left.seconds && right.nanoseconds > left.nanoseconds)
    ? right : left;
}

export function addsTiming(previous: ReviewEvent, incoming: ReviewEvent) {
  return !previous.card_timing && !!incoming.card_timing && previous.id === incoming.id
    && previous.at === incoming.at && previous.word_id === incoming.word_id && previous.grade === incoming.grade
    && !previous.attempt && (!previous.initial_level || previous.initial_level === incoming.initial_level);
}

export function reviewUploads(local: ReviewEvent[], remote: ReviewEvent[], timing: boolean, now: number) {
  const known = new Map(remote.map(event => [event.id,event]));
  const today = dayKey(now);
  const pending: ReviewEvent[] = [];
  const upgrades: ReviewEvent[] = [];
  for (const event of local) {
    const prior = known.get(event.id);
    if (!prior) {
      const {card_timing, ...legacy} = event;
      pending.push(timing ? event : legacy);
    } else if (timing && addsTiming(prior,event) && dayKey(event.at) === today) {
      upgrades.push(event);
    }
  }
  return pending.concat(upgrades);
}
