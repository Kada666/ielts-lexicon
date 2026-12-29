import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { Repository } from '../../src/db/database';
import { DAY, freshProgress, manualId, replayReviews, schedule } from '../../src/review/scheduler';
import { dailyPlan } from '../../src/review/daily';
import { firstRecall, upcoming } from '../../src/components/RecallForecast';
import { parseBackup, parseSyncEvent, parseVocabulary } from '../../src/utils/validation';
import { defaults, type Grade, type Snapshot, type Word } from '../../src/types';
import candidates from '../../data/vocabulary.pending.json';

const words=parseVocabulary(candidates).words;
const w=words[0], minute=60000, now=new Date(2026,11,29,12).getTime();
const missed=schedule(w,freshProgress(w),'again',now,undefined,true);
const after=(minutes:number,grade:Grade)=>schedule(w,missed,grade,now+minutes*minute,undefined,true);
function blank():Snapshot {
  return {words:[],progress:[],reviews:[],overrides:[],settings:{...defaults,daily_limit:50,daily_minutes:90}};
}
function add(s:Snapshot,word:Word,when:number,...grades:Grade[]){
  const result=replayReviews(word,grades.map((grade,i)=>({
    word_id:word.id,at:when-(grades.length-1-i)*DAY,id:manualId(),grade
  })));
  s.words.push(word);
  s.progress.push(result.progress);
  s.reviews.push(...result.reviews);
}

it('uses the actual lag once, including the exact 30m, 6h, 24h and 72h boundaries',()=>{
  for(const [gap,hours] of [[10,3],[29.99,3],[30,6],[359.99,6],[360,12],[1439.99,12],[1440,24],[4319.99,24],[4320,48]]){
    const assisted=after(gap,'hard'), direct=after(gap,'good');
    expect(assisted.interval*24).toBeCloseTo(hours);
    expect(direct.interval*24).toBeCloseTo(2*hours);
    expect(direct.state).not.toBe('mastered');
    expect(schedule(w,assisted,'hard',assisted.due,undefined,true).interval).toBeCloseTo(hours/24*1.35);
  }
  const s=blank();
  add(s,w,now,'again');
  expect(dailyPlan(s,s.words,now+599999).practice().count).toBe(0);
  expect(dailyPlan(s,s.words,now+600000).practice().queue).toEqual([w]);
});

it('backs off repeated failures, limits recovery credit and resets on success',()=>{
  let p=missed;
  for(const minutes of [10,30,60,60]){
    const at=p.due;
    p=schedule(w,p,'again',at,undefined,true);
    expect(p.due-at).toBe(minutes*minute);
  }
  const recovered=schedule(w,p,'good',p.due+4*DAY,undefined,true);
  expect(recovered.interval).toBeCloseTo(1);
  expect(recovered.retry_step).toBeUndefined();
  expect(schedule(w,recovered,'again',recovered.due,undefined,true).interval).toBe(10/1440);
});

it('keeps pre-upgrade schedules and replays new manual IDs after shuffled, duplicate sync and restore',async()=>{
  const pc=new Repository('adaptive-pc'), phone=new Repository('adaptive-phone');
  const legacy=(at:number,grade:Grade)=>({id:'card1_'+crypto.randomUUID(),at,word_id:w.id,grade,initial_level:w.initial_level});
  const miss=legacy(now,'again'),success=legacy(now+2*DAY,'good');
  expect(replayReviews(w,[miss,success]).progress.interval).toBeCloseTo(.25);
  await pc.mergeReviewEvents([miss,success],[w]);
  await pc.grade(w.id,'again',now+3*DAY);
  await pc.grade(w.id,'good',now+5*DAY,undefined,undefined,{study_ms:5000,recall_ms:2500});
  const original=await pc.backup();
  const events=original.reviews.map(r=>parseSyncEvent(r)!).sort((a,b)=>b.at-a.at);
  expect(events[0].id).toMatch(/^card1_[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  expect(events[0].card_timing?.study_ms).toBe(5000);
  expect(original.progress[0].interval).toBeCloseTo(2);
  await phone.mergeReviewEvents([events[0],events[2]],[w]);
  await phone.mergeReviewEvents([...events,...events],[w]);
  expect((await phone.snapshot()).reviews).toEqual(original.reviews);
  await pc.restore(parseBackup(original));
  expect((await pc.snapshot()).progress).toEqual(original.progress);
});

it('increases the retry share under pressure while retaining old, assisted and verification slots',()=>{
  const s=blank();
  for(let i=0;i<300;i++){
    const word=words[i];
    switch(i%6){
      case 0: add(s,word,now-15*minute,'again');break;
      case 1: add(s,word,now-3*DAY,'again');break;
      case 2: add(s,word,now-20*DAY,'good');break;
      case 3: add(s,word,now-5*DAY,'hard','hard','hard');break;
      case 4: add(s,word,now-4*DAY,'good');break;
      default: add(s,word,now-23*DAY,...Array<Grade>(8).fill('good'));break;
    }
  }
  const plan=dailyPlan(s,s.words,now);
  const {queue}=plan.practice();
  const counts=Array.from({length:6},(_,i)=>queue.filter(w=>words.indexOf(w)%6===i).length);
  expect(counts[0]).toBeGreaterThan(15);
  expect(Math.min(...counts)).toBeGreaterThan(0);
  expect(plan.focus.size).toBe(50);
  expect(plan.pendingChecks).toBe(50);
  expect(new Set(queue).size).toBe(50);
  expect(dailyPlan({...s,reviews:s.reviews.slice().reverse()},s.words.slice().reverse(),now).practice().queue).toEqual(queue);
});

it('allows only near-due checks within the daily budget and never in free practice',()=>{
  const s=blank();
  for(const word of words.slice(0,45))add(s,word,now-4*DAY,'good');
  for(const word of words.slice(45,64))add(s,word,now-minute,'good');
  const candidate=words[64];
  add(s,candidate,now-15*DAY,'good');
  const p=s.progress.at(-1)!;
  Object.assign(p,{state:'mastered',interval:16,due:now+DAY});
  expect(dailyPlan(s,s.words,now-1).dailyQueue).not.toContain(candidate);
  expect(dailyPlan(s,s.words,now).dailyQueue).toContain(candidate);
  expect(dailyPlan(s,s.words,now).practice().queue).not.toContain(candidate);
  s.reviews.at(-2)!.before={...p};
  expect(dailyPlan(s,s.words,now).dailyQueue).not.toContain(candidate);
});

it('uses local calendar days, unique first manual ratings and separates future arrivals from backlog',()=>{
  const s=blank();
  add(s,w,now-8*DAY,'hard');
  add(s,words[1],now-21*DAY,'again');
  add(s,words[2],now-minute,'hard','good','hard');
  expect(dailyPlan(s,s.words,now).focus.has(words[2].id)).toBe(true);
  for(const [days,count] of [[7,3],[14,4],[30,5]])
    expect(firstRecall(s.reviews,now,days).reduce((n,d)=>n+d.total,0)).toBe(count);
  const next=new Date(now);next.setHours(24,0,0,0);
  s.progress[2].due=next.getTime();
  expect(upcoming(s.progress,now).map(d=>d.count)).toEqual([1,0,0,0,0,0,0]);
});
