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

// Use the latest manual evidence. A quiz choice does not demonstrate unaided recall.
export function needsDirectPractice(history: Review[]) {
  const cards = history.filter(isManual);
  if (cards[0]?.grade !== 'hard') return false;
  return cards[1]?.grade === 'good' || cards.filter(r=>r.grade==='hard').length >= 3;
}

export function rankWords(words: Word[], progress: Map<string,Progress>, recent: Map<string,Review[]>, now: number) {
  const today = dayKey(now);
  const retry: Candidate[] = [], old: Candidate[] = [], regular: Candidate[] = [], fresh: Candidate[] = [];
  const urgent: Candidate[] = [], assisted: Candidate[] = [], checks: Candidate[] = [], verify: Candidate[] = [];
  const focus = new Set<string>();
  for (const word of words) {
    const p = progress.get(word.id);
    const tie = tieBreak(today + word.id);
    if (!p?.reviews || p.last_review === null) {
      fresh.push({word, tie, priority: Number(word.initial_level === 'unknown')});
      continue;
    }
    const history = recent.get(word.id) ?? [];
    const gap = (now - p.last_review) / DAY;
    const dependent = p.state==='review' && needsDirectPractice(history);
    if (dependent) focus.add(word.id);
    if (p.due > now) {
      if (p.state==='mastered' && gap >= .9*p.interval && p.due-now <= DAY)
        checks.push({word,tie,priority:-p.due});
      continue;
    }
    const risk = 1 - (recallAt(p, now) ?? 1);
    if (history[0]?.grade === 'again') {
      // Keep active sessions intact over midnight. Cooling off after repeated
      // misses is already encoded in due, so oldest eligible retries go first.
      const lane = gap <= 2/24 || dayKey(p.last_review)===today ? urgent : retry;
      lane.push({word,tie,priority:-p.due});
    } else if (p.state==='mastered') {
      verify.push({word,tie,priority:now-p.due});
    } else if (gap >= 14) {
      // Oldest first even for previously easy words. Mix within each day of age.
      old.push({word,tie,priority: Math.floor(gap) + Math.floor(risk*10)/20});
    } else {
      const difficult = history.filter(r=>r.grade==='again' || (isManual(r) && r.grade==='hard')).length;
      // Bound the benefit of a very short interval. Include absolute waiting time
      // and give unseen-today cards precedence over another successful rating.
      const priority = .45*risk + .4*gap/14 + .15*difficult/5 - Number(dayKey(p.last_review)===today);
      (dependent ? assisted : regular).push({word,tie,priority:Math.floor(priority*40)});
    }
  }
  return {urgent:urgent.sort(byPriority),retry:retry.sort(byPriority),old:old.sort(byPriority),
    regular:regular.sort(byPriority),fresh:fresh.sort(byPriority),assisted:assisted.sort(byPriority),
    verify:verify.sort(byPriority),checks:checks.sort(byPriority),focus};
}

// Choose within the requested List before allocating places. Only new rounds
// use this order. An active round already carries its exact sequence of IDs.
export function mixRound(ranked: ReturnType<typeof rankWords>, limit: number, newSlots: number,
  list?: number, previousInitial = '', finishing = false, spotCheck = false) {
  const within = (a: Candidate[]) => a.filter(c=>list===undefined || c.word.list_ids.includes(list));
  const urgent = within(ranked.urgent), retry = within(ranked.retry);
  const old = within(ranked.old), verify = within(ranked.verify);
  const assisted = within(ranked.assisted), regular = within(ranked.regular);
  const reviewSlots = Math.max(1,limit-newSlots-Number(spotCheck));
  const retryShare = Math.max(20,Math.min(finishing ? 55 : 45,Math.ceil(100*urgent.length/reviewSlots)+(retry.length?5:0)));
  const backlogShare = urgent.length ? (retry.length ? 5 : 0) : retryShare;
  const oldShare = Math.max(30, (100-retryShare)/2);
  const regularShare = 100-retryShare-oldShare;
  const verifyShare = old.length ? (verify.length ? 10 : 0) : oldShare;
  const focusShare = regular.length ? (assisted.length ? Math.min(15,regularShare/2) : 0) : regularShare;
  const lanes = [
    {cards:urgent, weight:retryShare-backlogShare, credit:0},
    {cards:retry, weight:backlogShare, credit:0},
    {cards:old, weight:oldShare-verifyShare, credit:0},
    {cards:verify, weight:verifyShare, credit:0},
    {cards:assisted, weight:focusShare, credit:0},
    {cards:regular, weight:regularShare-focusShare, credit:0},
  ];
  const fresh = within(ranked.fresh).slice(0,newSlots);
  if (spotCheck) fresh.unshift(...within(ranked.checks).slice(0,1));
  const queue: Word[] = [];
  const initial = (c: Candidate)=>c.word.word[0].toLowerCase();
  while (queue.length < limit) {
    const active = lanes.filter(l=>l.cards.length);
    if (!active.length && !fresh.length) break;
    const total = active.reduce((n,l)=>n+l.weight,0);
    for (const lane of active) lane.credit += lane.weight;
    active.sort((a,b)=>b.credit-a.credit);
    const first = urgent.length ? lanes[0] : lanes[1];
    if (!queue.length && first.cards.length) {
      active.splice(active.indexOf(first),1);
      active.unshift(first);
    }
    // Insert new words among reviews when a daily plan has room for them.
    const addNew = fresh.length && (!active.length || limit-queue.length <= fresh.length ||
      (queue.length>0 && queue.length%5===4));
    let lane = active[0];
    if (!addNew && (queue.length || limit>1) && initial(lane.cards[0])===previousInitial) {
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
