import { useLayoutEffect, useRef } from 'react';
import type { CardTiming } from '../types';

type Reading = { elapsed: number; first?: number };
const storageKey = 'lexicon-card-clock-v1';

// Only a first reveal measures recall. A separate foreground duration budgets
// the whole study session, including reading the answer, excluding edits.
export function useCardTiming(roundId: string | undefined, wordId: string | undefined, editing: boolean) {
  const readings = useRef(new Map<string, Reading>());
  const lastRound = useRef<string | undefined>(undefined);
  const running = useRef<number | null>(null);
  const current = useRef<Reading | null>(null);
  const sample = () => Math.round((current.current?.elapsed ?? 0)
    + (running.current === null ? 0 : Math.max(0,performance.now()-running.current)));

  useLayoutEffect(() => {
    if (!roundId || !wordId) return;
    if (lastRound.current !== roundId) {
      lastRound.current = roundId;
      readings.current.clear();
      try {
        const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null');
        if (saved?.round === roundId) for (const [id,t] of saved.readings) {
          if (Number.isFinite(t.elapsed) && t.elapsed >= 0 && (t.first === undefined ||
            (Number.isFinite(t.first) && t.first >= 0 && t.first <= t.elapsed))) readings.current.set(id,t);
        }
      } catch { /* Private browsing may disable session storage. */ }
    }
    const reading = readings.current.get(wordId) ?? {elapsed:0};
    readings.current.set(wordId, reading);
    current.current = reading;
    function pause() {
      reading.elapsed = sample();
      running.current = null;
      persist();
    }
    function resume() {
      if (!document.hidden && !editing && running.current === null) running.current = performance.now();
    }
    function visibility() { if (document.hidden) pause(); else resume(); }
    resume();
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('blur',pause);
    window.addEventListener('focus',resume);
    window.addEventListener('pagehide',pause);
    window.addEventListener('pageshow',resume);
    return () => {
      pause();
      current.current = null;
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('blur',pause);
      window.removeEventListener('focus',resume);
      window.removeEventListener('pagehide',pause);
      window.removeEventListener('pageshow',resume);
    };
  },[roundId,wordId,editing]);

  function persist() {
    try { sessionStorage.setItem(storageKey, JSON.stringify({round:lastRound.current, readings:[...readings.current]})); }
    catch { /* Timing is optional and must never block a grade. */ }
  }
  function reveal() {
    if (current.current && current.current.first === undefined) {
      current.current.first = sample();
      current.current.elapsed = current.current.first;
      if (running.current !== null) running.current = performance.now();
      persist();
    }
  }
  function timing(): CardTiming | undefined {
    const first = current.current?.first;
    if (first !== undefined) return {recall_ms:first,study_ms:Math.max(first,sample())};
  }
  return {reveal, timing};
}
