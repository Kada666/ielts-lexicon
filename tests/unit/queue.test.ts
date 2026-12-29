import {expect, it} from 'vitest';
import {dailyPlan} from '../../src/review/daily';
import {DAY, manualId, replayReviews} from '../../src/review/scheduler';
import {parseBackup, parseVocabulary} from '../../src/utils/validation';
import {defaults, type Grade, type Snapshot, type Word} from '../../src/types';
import candidates from '../../data/vocabulary.pending.json';

const now = new Date(2026,11,29,15).getTime();
const words = parseVocabulary(candidates).words;
function snapshot() : Snapshot {
  return {words:[], reviews:[], progress:[], overrides:[], settings:{...defaults,daily_limit:50,daily_minutes:90}};
}
function add(data: Snapshot, word: Word, age: number, grade: Grade) {
  const {progress,reviews} = replayReviews(word,[{id:manualId(),word_id:word.id,at:now-age*DAY,grade}]);
  data.words.push(word);
  data.progress.push(progress);
  data.reviews.push(...reviews);
}

it('interleaves missed, long-unseen and ordinary due words in both modes, even after a break',()=>{
  const data=snapshot();
  for(let i=0;i<180;i++) {
    const group=i%3;
    add(data,words[i],[2,28,3][group],group===0?'again':group===1?'good':'hard');
  }
  const original=structuredClone(data);
  const plan=dailyPlan(data,data.words,now);
  for (const queue of [plan.dailyQueue,plan.practice().queue]){
    const counts=[0,0,0];
    expect(queue[0].id).toBeDefined();
    expect(words.indexOf(queue[0])%3).toBe(0);
    for(const [i,w] of queue.entries()){
      counts[words.indexOf(w)%3]++;
      if(i) expect(w.word[0]).not.toBe(queue[i-1].word[0]);
    }
    expect(counts).toEqual([.2,.4,.4].map(n=>n*queue.length));
    expect(new Set(queue.map(w=>w.id)).size).toBe(queue.length);
  }
  expect(data).toEqual(original);
  const reversed={...data,reviews:[...data.reviews].reverse(),words:[...data.words].reverse()};
  expect(dailyPlan(reversed,reversed.words,now).practice().queue).toEqual(plan.practice().queue);
});

it('selects within the requested List, still fills sparse groups and excludes not-yet-due cards',()=>{
  const data=snapshot();
  const selected=words.filter(w=>w.list_ids.includes(5));
  for (const w of words.slice(0,49)) add(data,w,30,'good');
  add(data,selected[0],5/1440,'again');
  add(data,selected[1],1/24,'hard');
  add(data,selected[2],29,'good');
  add(data,selected[3],18,'good');
  add(data,selected[4],2,'hard');
  data.words.push(selected[5]);
  const plan=dailyPlan(data,data.words,now);
  const {queue,count}=plan.practice(5);
  expect(count).toBe(4);
  expect(queue[0]).toBe(selected[2]);
  expect(new Set(queue)).toEqual(new Set(selected.slice(2,6)));
  expect(plan.practice(50)).toEqual({count:0,queue:[]});
  expect(plan.nextRetry).toBe(now+5*60000);
});

it('fills a single-initial queue without duplicates and changes tied order by day',()=>{
  const data=snapshot();
  data.words=words.filter(w=>w.word.startsWith('s')).slice(0,20);
  const plan=dailyPlan(data,data.words,now);
  expect(new Set(plan.practice().queue)).toEqual(new Set(data.words));
  expect(plan.dailyQueue).toHaveLength(5);
  expect(plan.practice().queue).not.toEqual(dailyPlan(data,data.words,now+DAY).practice().queue);
});

it('preserves the 90 minute goal through backup validation and excludes invalid goals',()=>{
  const data=snapshot();
  add(data,words[0],1/24,'hard');
  data.reviews[0].card_timing={study_ms:5000,recall_ms:4000};
  const file={...data,format:'ielts-lexicon-backup',schema_version:2,exported_at:new Date(now).toISOString()};
  const backup=parseBackup(file);
  expect(dailyPlan(backup,backup.words,now).remaining).toBe(90*60000-5000);
  expect(()=>parseBackup({...file,settings:{...data.settings,daily_minutes:91}})).toThrow();
});
