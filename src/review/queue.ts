import type { Progress, Review, Word } from '../types';
import { DAY, dayKey, isManual, recallAt } from './scheduler';

// Stable within a local day, independent of the order in IndexedDB or Firestore.
function tieBreak(text: string) {
  let h = 2166136261;
  for (let i=0; i<text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return (h ^ (h >>> 16)) >>> 0;
}

type Candidate = { word: Word; priority: number; tie: number };
function byPriority(a: Candidate, b: Candidate) {
  return b.priority - a.priority || a.tie - b.tie || a.word.id.localeCompare(b.word.id);
}

export function rankWords(words: Word[], progress: Map<string,Progress>, recent: Map<string,Review[]>, now: number) {
  const today = dayKey(now);
  const retry: Candidate[] = [], old: Candidate[] = [], regular: Candidate[] = [], fresh: Candidate[] = [];
  for (const word of words) {
    const p = progress.get(word.id);
    if (p?.reviews && p.due > now) continue;
    const tie = tieBreak(today + word.id);
    if (!p?.reviews || p.last_review === null) {
      fresh.push({word, tie, priority: Number(word.initial_level === 'unknown')});
      continue;
    }
    const history = recent.get(word.id) ?? [];
    const gap = (now - p.last_review) / DAY;
    const risk = 1 - (recallAt(p, now) ?? 1);
    if (history[0]?.grade === 'again') {
      // A first retry precedes a third or fourth attempt on the same day.
      const repeats = history.filter(r=>r.grade==='again' && dayKey(r.at)===today).length;
      retry.push({word,tie,priority: -repeats + Math.min(.99, (now-p.due)/DAY)});
    } else if (gap >= 14) {
      // Oldest first even for previously easy words. Mix within each day of age.
      old.push({word,tie,priority: Math.floor(gap) + Math.floor(risk*10)/20});
    } else {
      const difficult = history.filter(r=>r.grade==='again' || (isManual(r) && r.grade==='hard')).length;
      // Bound the benefit of a very short interval. Include absolute waiting time
      // and give unseen-today cards precedence over another successful rating.
      const priority = .45*risk + .4*gap/14 + .15*difficult/5 - Number(dayKey(p.last_review)===today);
      regular.push({word,tie,priority:Math.floor(priority*40)});
    }
  }
  return {retry:retry.sort(byPriority),old:old.sort(byPriority),regular:regular.sort(byPriority),fresh:fresh.sort(byPriority)};
}

// Choose within the requested List before allocating places. Only new rounds
// use this order. An active round already carries its exact sequence of IDs.
export function mixRound(ranked: ReturnType<typeof rankWords>, limit: number, newSlots: number,
  list?: number, previousInitial = '') {
  const within = (a: Candidate[]) => a.filter(c=>list===undefined || c.word.list_ids.includes(list));
  const lanes = [
    {cards:within(ranked.retry), weight:2, credit:0},
    {cards:within(ranked.old), weight:4, credit:0},
    {cards:within(ranked.regular), weight:4, credit:0},
  ];
  const fresh = within(ranked.fresh).slice(0,newSlots);
  const queue: Word[] = [];
  const initial = (c: Candidate)=>c.word.word[0].toLowerCase();
  while (queue.length < limit) {
    const active = lanes.filter(l=>l.cards.length);
    if (!active.length && !fresh.length) break;
    const total = active.reduce((n,l)=>n+l.weight,0);
    for (const lane of active) lane.credit += lane.weight;
    active.sort((a,b)=>b.credit-a.credit);
    if (!queue.length && lanes[0].cards.length) {
      active.splice(active.indexOf(lanes[0]),1);
      active.unshift(lanes[0]);
    }
    // Insert new words among reviews when a daily plan has room for them.
    const addNew = fresh.length && (!active.length || limit-queue.length <= fresh.length ||
      (queue.length>0 && queue.length%5===4));
    let lane = active[0];
    if (!addNew && queue.length && initial(lane.cards[0])===previousInitial) {
      lane = active.find(l=>l.cards.some(c=>initial(c)!==previousInitial)) ?? lane;
    }
    const cards = addNew ? fresh : lane.cards;
    if (!addNew) lane.credit -= total;
    const i = cards.findIndex(c=>initial(c)!==previousInitial);
    const [pick] = cards.splice(Math.max(0,i),1);
    queue.push(pick.word);
    previousInitial = initial(pick);
  }
  return queue;
}
