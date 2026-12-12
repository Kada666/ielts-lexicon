import type { Review, Snapshot, Word } from '../types';
import { dayKey, freshProgress, isManual, recallAt } from './scheduler';

export const DAILY_NEW_LIMIT = 5;
const MINUTE = 60_000;

// Re-plan at short batch boundaries, never changing the IDs of a round in progress.
export function dailyPlan(snapshot: Snapshot, words: Word[], now: number) {
  const progress = new Map(snapshot.progress.map(p => [p.word_id, p]));
  const get = (w: Word) => progress.get(w.id) ?? freshProgress(w);
  const today = dayKey(now);
  const reviews = snapshot.reviews.filter(r => dayKey(r.at) === today);
  const newToday = new Set(reviews.filter(r => !r.before.reviews).map(r => r.word_id)).size;
  const newSlots = Math.max(0, DAILY_NEW_LIMIT - newToday);
  const newWords = words.filter(w => !get(w).reviews)
    .sort((a,b) => Number(b.initial_level==='unknown') - Number(a.initial_level==='unknown') || a.word.localeCompare(b.word));
  const due = words.filter(w => get(w).reviews && get(w).due <= now)
    .sort((a,b) => (recallAt(get(a),now) ?? 0) - (recallAt(get(b),now) ?? 0)
      || get(a).due - get(b).due || a.word.localeCompare(b.word));
  const minutes = snapshot.settings.daily_minutes ?? 30;
  const spent = reviews.reduce((sum,r) => sum + (r.card_timing?.study_ms ?? 0), 0);
  const recallMs = reviews.reduce((sum,r) => sum + (r.card_timing?.recall_ms ?? 0), 0);
  const remaining = Math.max(0, minutes * MINUTE - spent);
  const samples = snapshot.reviews.filter(r => r.card_timing && r.card_timing.study_ms >= 500)
    .sort((a,b) => b.at - a.at).slice(0, 60).map(r => r.card_timing!.study_ms).sort((a,b) => a-b);
  const pace = Math.max(3000, Math.min(60000, samples[Math.floor(samples.length / 2)] ?? 9000));
  const batch = Math.max(1, Math.min(snapshot.settings.daily_limit, Math.floor(Math.min(3 * MINUTE, remaining || 3 * MINUTE) / pace)));
  const recent = new Map<string,Review[]>();
  for (const r of snapshot.reviews) {
    const last = recent.get(r.word_id) ?? [];
    last.push(r);
    last.sort((a,b) => b.at - a.at || (a.id > b.id ? -1 : a.id < b.id ? 1 : 0));
    if (last.length > 5) last.pop();
    recent.set(r.word_id, last);
  }
  const retries: Word[] = [], tough: Word[] = [], normal: Word[] = [];
  for (const word of due) {
    const last = recent.get(word.id) ?? [];
    if (last[0]?.grade === 'again') retries.push(word);
    else if (last.filter(r => r.grade === 'again' || (isManual(r) && r.grade === 'hard')).length >= 2) tough.push(word);
    else normal.push(word);
  }
  // Soft allocations: let due retries take first priority. Reduce new work if behind.
  const fresh = newWords.slice(0,newSlots);
  const newCount = due.length * pace >= remaining && due.length ? 0 : Math.floor(batch * .2);
  const toughCount = Math.ceil(batch * .2);
  const queue = [...retries, ...tough.slice(0,toughCount),
    ...normal.slice(0, Math.max(0,batch - retries.length - Math.min(toughCount,tough.length) - newCount)),
    ...fresh.slice(0,newCount)];
  const dailyQueue = [...new Set([...queue, ...due, ...fresh])].slice(0,batch);
  const nextRetry = snapshot.progress.filter(p => p.due > now && recent.get(p.word_id)?.[0].grade === 'again')
    .sort((a,b) => a.due-b.due)[0]?.due;
  return { dailyQueue, reviews, due, newWords, newSlots, spent, recallMs, minutes, remaining, nextRetry };
}

export function formatStudyTime(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}
