import type { Review, Snapshot, Word } from '../types';
import { dayKey } from './scheduler';
import { mixRound, rankWords } from './queue';

export const DAILY_NEW_LIMIT = 5;
const MINUTE = 60_000;

// Re-plan at short batch boundaries, never changing the IDs of a round in progress.
export function dailyPlan(snapshot: Snapshot, words: Word[], now: number) {
  const progress = new Map(snapshot.progress.map(p => [p.word_id, p]));
  const today = dayKey(now);
  const reviews = snapshot.reviews.filter(r => dayKey(r.at) === today);
  const newToday = new Set(reviews.filter(r => !r.before.reviews).map(r => r.word_id)).size;
  const newSlots = Math.max(0, DAILY_NEW_LIMIT - newToday);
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
  const ranked = rankWords(words,progress,recent,now);
  const due = [...ranked.urgent,...ranked.retry,...ranked.old,...ranked.verify,...ranked.assisted,...ranked.regular].map(c=>c.word);
  const newWords = ranked.fresh.map(c=>c.word);
  const latest = reviews.reduce<Review|undefined>((a,b)=>!a || b.at>a.at || (b.at===a.at && b.id>a.id) ? b : a,undefined);
  const previous = latest && now-latest.at < 300000 ? latest.word_id.slice('word_'.length,'word_'.length+1) : '';
  const spare = Math.max(0,batch-due.length);
  const newCount = due.length * pace >= remaining && due.length ? 0 : Math.max(spare,Math.floor(batch*.2));
  // At most one near-due check after 19 regular answers. Never start an
  // otherwise empty batch for one, or use it during the final ten minutes.
  const early = reviews.filter(r=>r.before.state==='mastered' && r.before.due>r.at).length;
  const finishing = remaining > 0 && remaining <= 10*MINUTE;
  const check = ranked.checks.length>0 && remaining>10*MINUTE && batch>=5 && due.length>=batch
    && reviews.length+1 >= 20*(early+1) && !ranked.urgent.length;
  const dailyQueue = mixRound(ranked,batch,Math.min(newSlots,newCount),undefined,previous,finishing,check);
  function practice(list?: number) {
    const matches = (w: Word)=>list===undefined || w.list_ids.includes(list);
    const dueCount = due.filter(matches).length;
    const limit = snapshot.settings.daily_limit;
    return {
      count: dueCount + newWords.filter(matches).length,
      queue: mixRound(ranked,limit,Math.max(0,limit-dueCount),list,previous,finishing),
    };
  }
  const nextRetry = snapshot.progress.filter(p => p.due > now && recent.get(p.word_id)?.[0].grade === 'again')
    .sort((a,b) => a.due-b.due)[0]?.due;
  return { dailyQueue, practice, reviews, due, newWords, newSlots, spent, recallMs, minutes, remaining, nextRetry,
    focus:ranked.focus, pendingChecks:ranked.verify.length, readyRetries:ranked.urgent.length };
}

export function formatStudyTime(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}
