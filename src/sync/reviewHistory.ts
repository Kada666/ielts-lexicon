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
}

export const REVIEW_HISTORY_PREFIX = 'review-cloud-event:';
export const REVIEW_HISTORY_EPOCH = 'review-cloud-epoch';
export const REVIEW_HISTORY_CURSOR = 'review-cloud-cursor';

export function laterReceipt(left: ReviewReceiptTime | undefined, right: ReviewReceiptTime | undefined) {
  if (!left || !right) return left ?? right;
  return right.seconds > left.seconds || (right.seconds === left.seconds && right.nanoseconds > left.nanoseconds)
    ? right : left;
}
