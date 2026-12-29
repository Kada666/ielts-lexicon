import type { Grade, Progress, Review, ReviewEvent, TimedAttempt, Word } from '../types';
import { FAST_MS } from './timed';
export const DAY = 86400000;
export const RECALL_TARGET = .85;
export const ALGORITHM = 'recall-v2' as const;
const intervalFactor = -Math.log2(RECALL_TARGET);
const lapseInterval = 10 / 1440;
const minInterval = 30 / 1440;
const maxInterval = 180;
const maxStability = maxInterval / intervalFactor;
type ReviewWord = Pick<Word, 'id' | 'initial_level'>;

export function freshProgress(w: Pick<Word, 'id' | 'initial_level'>): Progress {
  return { word_id: w.id, state: 'new', due: 0, interval: 0, streak: 0, lapses: 0, reviews: 0, last_review: null, algorithm: ALGORITHM, stability_days: 0 };
}

export function upgradeProgress(progress: Progress): Progress {
  if (progress.algorithm === ALGORITHM) return progress;
  const stability_days = progress.reviews ? Math.min(maxStability, Math.max(lapseInterval, progress.interval) / intervalFactor) : 0;
  return { ...progress, algorithm: ALGORITHM, stability_days };
}

export function recallAt(progress: Progress, at: number): number | null {
  if (progress.last_review === null || !progress.reviews) return null;
  const stability = upgradeProgress(progress).stability_days!;
  return 2 ** (-Math.max(0, at - progress.last_review) / DAY / stability);
}

// Namespace new manual events so the same version survives the existing immutable
// Firestore event format. Old UUIDs and timed attempts retain their original semantics.
// The timing wire format requires card1_ and a v4-shaped ID. Reserve the last
// 48 bits as a rule tag, leaving 74 random bits. No server fields or clock cutoff.
const ruleTag = '-ca12da7e0002';
export const manualId = () => 'card1_' + crypto.randomUUID().slice(0,23) + ruleTag;
export const isManual = (e: Pick<ReviewEvent,'attempt'|'id'>) =>
  !e.attempt && /^card1_[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(e.id);

export const manualRule = (event: Pick<ReviewEvent,'attempt'|'id'>) =>
  !isManual(event) ? undefined : event.id.endsWith(ruleTag) ? 2 as const : 1 as const;

function delayedRecovery(gapMinutes: number, repeated: boolean) {
  const hours = gapMinutes >= 4320 ? 48 : gapMinutes >= 1440 ? 24 :
    gapMinutes >= 360 ? 12 : gapMinutes >= 30 ? 6 : 3;
  return (repeated ? Math.min(12, hours) : hours) / 24;
}

export function schedule(word: ReviewWord, current: Progress, grade: Grade, now: number, attempt?: TimedAttempt, manual = false, rule: 1|2 = 2): Progress {
  const prior = upgradeProgress(current).stability_days!;
  const streak = grade === 'good' ? current.streak + 1 : 0;
  const initial = word.initial_level === 'unknown' ? 1 : 2;
  const { recovery_days, retry_step, ...base } = current;
  const gapMinutes = Math.max(0, now - (current.last_review ?? now)) / 60000;
  const missed = current.interval === lapseInterval || !!retry_step;
  const adaptive = manual && !attempt && rule === 2;
  const step = adaptive && grade === 'again' && missed && gapMinutes < 1440
    ? (retry_step === 2 ? 3 : retry_step ? 4 : 2) : undefined;
  let stability: number;
  if (grade === 'again') {
    stability = Math.min(.18, Math.max(.035, prior * .35));
  } else if (adaptive && missed) {
    const recovery = Math.max(delayedRecovery(gapMinutes, !!retry_step), (recovery_days ?? 0) / 2);
    stability = recovery * (grade === 'good' ? 2 : 1) / intervalFactor;
  } else if (manual && grade === 'hard') {
    // Correct after reconstructing the meaning. Never turn repeated successes into shorter intervals.
    const gap = Math.max(0, now - (current.last_review ?? now)) / DAY;
    const strength = !prior ? initial * .5 : current.interval === lapseInterval
      ? Math.max(.125, (recovery_days ?? 0) * .5)
      : current.interval * (1 + .35 * Math.min(1, gap / Math.max(minInterval, current.interval)));
    stability = strength / intervalFactor;
  } else if (!prior) {
    const firstInterval = grade === 'good' ? initial : attempt ? .5 + (initial - 1) * .25 : initial * .25;
    stability = firstInterval / intervalFactor;
  } else {
    // Correct recall after a meaningful gap is stronger evidence than immediate repetition.
    const challenge = Math.min(1, (1 - (recallAt(current, now) ?? 1)) / (1 - RECALL_TARGET));
    if (grade === 'good') {
      const gain = attempt ? .7 + .3 * (1 - attempt.elapsed_ms / FAST_MS) : 1.2;
      const recovery = current.interval === lapseInterval ? Math.max(.25, manual ? recovery_days ?? 0 : 0) / intervalFactor : 0;
      stability = Math.max(recovery, prior * (1 + gain * challenge));
    } else {
      // A slower correct choice confirms recognition, while a fuzzy flashcard rating gives weaker evidence.
      stability = attempt ? prior * (.8 + .35 * challenge) : prior * .55;
    }
  }
  const stability_days = Math.min(maxStability, Math.max(minInterval / intervalFactor, stability));
  const retry = step === 4 ? 60/1440 : step === 3 ? 30/1440 : lapseInterval;
  const interval = grade === 'again' ? retry : Math.min(maxInterval, stability_days * intervalFactor);
  const state = grade === 'again' || (grade === 'hard' && !attempt && !manual) ? 'learning' :
    streak >= 3 && interval >= 7 ? 'mastered' : 'review';
  // Keep limited credit for a mature card only if its short retest succeeds.
  const carry = manual && grade === 'again' && current.interval >= 7
    ? { recovery_days: Math.min(3, current.interval * .2) } : {};
  return { ...base, ...carry, ...(step ? {retry_step:step} : {}), algorithm: ALGORITHM, stability_days, interval, streak, due: now + Math.round(interval * DAY),
    reviews: current.reviews + 1, lapses: current.lapses + Number(grade === 'again'), last_review: now, state };
}

export function replayReviews(word: ReviewWord, history: ReviewEvent[]) {
  let progress = freshProgress(word);
  const reviews = [...history].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map(event => {
    const before = progress;
    const rule = manualRule(event);
    progress = schedule({ ...word, initial_level: event.initial_level ?? word.initial_level }, before, event.grade, event.at, event.attempt, !!rule, rule);
    return { ...event, before, after: progress, ...(rule ? {card_rule: rule} : {}) } satisfies Review;
  });
  return { progress, reviews };
}
export function dayKey(time: number) { const d = new Date(time); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
