export interface CardRound {
  id: string;
  started_at: number;
  updated_at: number;
  change_id: string;
  word_ids: string[];
  cursor: number;
  scores: Record<string, string>;
  status: 'active' | 'finished' | 'ended';
}

const MAX_DATE = 253402300799999;
const uuid = /^[a-f0-9-]{36}$/;
const wordId = /^word_[a-z]+([_'-][a-z]+)*$/;
const reviewId = /^[A-Za-z0-9_-]{1,128}$/;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const date = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= MAX_DATE;
const isRoundWordId = (id: unknown): id is string => typeof id === 'string' && wordId.test(id);

export function parseCardRound(value: unknown): CardRound | null {
  if (!isRecord(value)) return null;
  const { id, started_at, updated_at, change_id, word_ids, cursor, scores, status } = value;
  if (typeof id !== 'string' || !uuid.test(id) || typeof change_id !== 'string' || !uuid.test(change_id)
    || !date(started_at) || !date(updated_at) || updated_at < started_at
    || !Array.isArray(word_ids) || !word_ids.length || word_ids.length > 500
    || !word_ids.every(isRoundWordId) || new Set(word_ids).size !== word_ids.length
    || typeof cursor !== 'number' || !Number.isInteger(cursor) || cursor < 0 || cursor >= word_ids.length
    || !isRecord(scores) || (status !== 'active' && status !== 'finished' && status !== 'ended')) return null;
  const entries = Object.entries(scores);
  const words = new Set(word_ids);
  if (!entries.every(([word, event]) => words.has(word) && typeof event === 'string' && reviewId.test(event))
    || new Set(Object.values(scores)).size !== entries.length
    || (status === 'finished' && entries.length !== word_ids.length)
    || (status === 'active' && entries.length === word_ids.length)) return null;
  return { id, started_at, updated_at, change_id, word_ids, cursor, scores: scores as Record<string, string>, status };
}

export function compareCardRounds(left: CardRound, right: CardRound) {
  return left.started_at - right.started_at || left.id.localeCompare(right.id)
    || Number(left.status !== 'active') - Number(right.status !== 'active')
    || Object.keys(left.scores).length - Object.keys(right.scores).length
    || left.updated_at - right.updated_at || left.change_id.localeCompare(right.change_id);
}

// The custom UUID v8 subtype 8da1 distinguishes daily batches from free practice
// across devices without extending the existing round document.
export const isDailyRound = (round?: CardRound) => round?.id.slice(14, 18) === '8da1';
export function newCardRound(word_ids: string[], previous?: CardRound | null, daily = false): CardRound {
  const now = Math.max(Date.now(), (previous?.started_at ?? 0) + 1);
  const uuid = crypto.randomUUID();
  return { id: daily ? uuid.slice(0, 14) + '8da1' + uuid.slice(18) : uuid, started_at: now, updated_at: now,
    change_id: crypto.randomUUID(), word_ids, cursor: 0, scores: {}, status: 'active' };
}

export function updateCardRound(round: CardRound, patch: Partial<Pick<CardRound, 'cursor' | 'status' | 'scores'>>): CardRound {
  return { ...round, ...patch, updated_at: Math.max(Date.now(), round.updated_at + 1), change_id: crypto.randomUUID() };
}

// An already graded card may be revisited, but resuming always starts at an ungraded card.
export function resumeCursor(round: CardRound) {
  const isUngraded = (id: string) => !Object.hasOwn(round.scores, id);
  const next = round.word_ids.findIndex((id, index) => index >= round.cursor && isUngraded(id));
  return next >= 0 ? next : round.word_ids.findIndex(isUngraded);
}

export function scoreCardRound(round: CardRound, wordId: string, review: string): CardRound {
  const scores = { ...round.scores, [wordId]: review };
  const next = resumeCursor({ ...round, scores });
  return updateCardRound(round, next < 0 ? { scores, status: 'finished' } : { scores, cursor: next });
}
