import { reviewUploads } from '../../src/sync/reviewHistory';
import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { Repository, connect } from '../../src/db/database';
import { parseBackup, parseSyncEvent, parseVocabulary } from '../../src/utils/validation';
import { DAY, freshProgress, manualId, replayReviews, schedule } from '../../src/review/scheduler';
import { isDailyRound, newCardRound, parseCardRound } from '../../src/review/cardRound';
import { dailyPlan } from '../../src/review/daily';
import { firstRecall } from '../../src/components/RecallForecast';
import candidates from '../../data/vocabulary.pending.json';

const words = parseVocabulary(candidates).words.slice(0,50);
const word = words.find(w=>w.initial_level==='unknown')!;
const now = new Date(2026,11,11,12).getTime();
const legacy = {id:crypto.randomUUID(),grade:'hard' as const,word_id:word.id,initial_level:word.initial_level,at:now};
const manual = {...legacy,id:manualId(),at:now+DAY};
const timing = {recall_ms:3600,study_ms:7000};

it('distinguishes pre-upgrade fuzzy ratings from correct assisted recall, independent of event order',()=>{
  const old = replayReviews(word,[legacy]).progress;
  expect(old.interval).toBe(.25);
  const both = replayReviews(word,[manual,legacy]);
  expect(both.reviews[0].after).toEqual(old);
  expect(both.progress.interval).toBeCloseTo(.25*1.35);
  expect(both.progress.state).toBe('review');
  expect(replayReviews(word,[legacy,manual])).toEqual(both);
  let p=freshProgress(word);
  for(let i=0;i<10;i++){
    const assisted=schedule(word,p,'hard',p.due,undefined,true);
    expect(assisted.interval).toBeGreaterThan(p.interval);
    expect(assisted.interval).toBeLessThan(schedule(word,p,'good',p.due,undefined,true).interval);
    expect(assisted.state).not.toBe('mastered');
    p=assisted;
  }
});
it('retests after ten minutes, preserves some mature memory once, and clears it on another failure',()=>{
  let p=freshProgress(word);
  for(let i=0;i<7;i++)p=schedule(word,p,'good',p.due,undefined,true);
  const miss=schedule(word,p,'again',now,undefined,true);
  expect(miss.due).toBe(now+600000);
  expect(miss.state).toBe('learning');
  expect(schedule(word,miss,'good',miss.due,undefined,true).interval).toBeCloseTo(3);
  expect(schedule(word,miss,'hard',miss.due,undefined,true).interval).toBeCloseTo(1.5);
  const twice=schedule(word,miss,'again',miss.due,undefined,true);
  expect(schedule(word,twice,'good',twice.due,undefined,true).interval).toBe(.25);
});
it('syncs a mixed history through the existing event schema, preserves valid manual timing and repairs stale clients',async()=>{
  const pc=new Repository('manual-pc'), mobile=new Repository('manual-phone');
  await pc.mergeReviewEvents([legacy],words);
  await pc.grade(word.id,'hard',manual.at,undefined,undefined,timing);
  const original=await pc.backup();
  const wire=original.reviews.map(r=>parseSyncEvent(r)!);
  const newer=wire.find(e=>e.at===manual.at)!;
  expect(Object.keys(newer).sort()).toEqual(['at','card_timing','grade','id','initial_level','word_id']);
  expect(newer.id).toMatch(/^[A-Za-z0-9_-]{1,128}$/);
  await mobile.mergeReviewEvents([...wire,...wire],words);
  expect((await mobile.snapshot()).progress).toEqual(original.progress);
  const db=await connect(mobile.name);
  const stale=(await db.get('reviews',newer.id))!;
  delete stale.card_rule;
  await db.put('reviews',stale);
  await db.put('progress',stale.before);
  db.close();
  expect((await mobile.snapshot()).progress).toEqual(original.progress);
  await pc.mergeReviewEvents([{...legacy,id:crypto.randomUUID(),at:now-1}],words);
  expect((await pc.snapshot()).reviews.find(r=>r.id===newer.id)?.card_timing).toEqual(timing);
  await pc.restore(original);
  expect((await pc.snapshot()).reviews).toEqual(original.reviews);
  const bad=structuredClone(original);
  bad.reviews.find(r=>r.id===newer.id)!.card_timing!.study_ms=1;
  expect(()=>parseBackup(bad)).toThrow();
});
it('daily batches adapt to foreground pace and prioritize a due retry without adding duplicates',async()=>{
  const repo=new Repository('daily-queue');
  await repo.importWords(words);
  const start=await repo.snapshot();
  expect(dailyPlan(start,words,now).dailyQueue).toHaveLength(5);
  for(const w of words.slice(0,32))await repo.grade(w.id,'good',now-4*DAY,undefined,undefined,{recall_ms:3000,study_ms:15000});
  await repo.grade(word.id,'again',now,undefined,undefined,{recall_ms:5000,study_ms:12000});
  const data=await repo.snapshot();
  expect(dailyPlan(data,words,now+599999).dailyQueue).not.toContain(word);
  const plan=dailyPlan(data,words,now+600000);
  expect(plan.dailyQueue[0].id).toBe(word.id);
  expect(plan.remaining).toBe(30*60000-12000);
  expect(new Set(plan.dailyQueue.map(w=>w.id)).size).toBe(12);
  const round=newCardRound(plan.dailyQueue.map(w=>w.id),undefined,true);
  expect(isDailyRound(parseCardRound(round)!)).toBe(true);
  expect(isDailyRound(newCardRound([word.id]))).toBe(false);
});
it('counts only the first new manual grade per day, excluding legacy and timed grades',()=>{
  const missed={...manual,grade:'again' as const};
  const next={...manual,id:manualId(),grade:'good' as const,at:manual.at+600000};
  const quiz={...legacy,id:crypto.randomUUID(),attempt:{version:'timed-v1' as const,result:'correct' as const,elapsed_ms:8000}};
  const {reviews}=replayReviews(word,[legacy,missed,next,quiz]);
  const days=firstRecall(reviews.reverse(),manual.at+700000);
  expect(days[5].total).toBe(0);
  expect(days[6].counts).toEqual({good:0,hard:0,again:1});
});

it('combines PC 20 min + phone 10 min exactly once, even across offline replays and a partial upgrade',async()=>{
  const pc=new Repository('clock-pc'), mobile=new Repository('clock-mobile');
  const a={...manual,at:now,card_timing:{study_ms:1200000,recall_ms:420000}};
  const b={...manual,id:manualId(),at:now+600000,card_timing:{study_ms:600000,recall_ms:300000}};
  const first=reviewUploads([a],[],false,now);
  expect(first[0].card_timing).toBeUndefined();
  await mobile.mergeReviewEvents([...first,b],words);
  const before=await mobile.snapshot();
  expect(dailyPlan(before,words,now).spent).toBe(600000);
  expect(reviewUploads([a],first,true,now)).toEqual([a]);
  expect(reviewUploads([a],first,true,now+DAY)).toEqual([]);
  expect(reviewUploads([a],[],true,now+DAY)).toEqual([a]);
  await pc.mergeReviewEvents([a],words);
  for(const device of [pc,mobile]){
    await device.mergeReviewEvents([b,a,b,...first,a],words);
    const state=await device.snapshot();
    expect(state.reviews).toHaveLength(2);
    expect(state.progress).toEqual(before.progress);
    expect(dailyPlan(state,words,now+600001)).toMatchObject({spent:1800000,recallMs:720000,remaining:0});
    expect(dailyPlan(state,words,now+DAY)).toMatchObject({spent:0,recallMs:0,remaining:1800000});
    expect(reviewUploads(state.reviews,[a,b],true,now)).toEqual([]);
    expect(await device.mergeReviewEvents([a,b],words)).toBe(false);
  }
});
it('strips invalid or unrelated durations, and never resends historical reviews for timing',()=>{
  for(const t of [{...timing,recall_ms:-1},{...timing,study_ms:DAY+1},{...timing,study_ms:1},{...timing,study_ms:1.2}]){
    expect(parseSyncEvent({...manual,card_timing:t})).toEqual(manual);
  }
  expect(parseSyncEvent({...legacy,card_timing:timing})).toEqual(legacy);
  expect(parseSyncEvent({...manual,card_timing:{...timing,private:'x'}})?.card_timing).toEqual(timing);
  const old=Array.from({length:5000},()=>({...manual,id:manualId(),at:now-DAY}));
  expect(reviewUploads(old.map(r=>({...r,card_timing:timing})),old,true,now)).toEqual([]);
});
