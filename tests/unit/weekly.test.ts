import { expect, it } from 'vitest';
import type { Grade, Review } from '../../src/types';
import { auditIndex, auditWeek, period, weeklyReport } from '../../src/review/weekly';
import { DAY, freshProgress, manualId, schedule } from '../../src/review/scheduler';

const mon=new Date(2026,11,28).getTime(), minute=60000;
function card(name:string,at:number,grade:Grade='good',prior?:Review): Review {
  const word={id:'word_'+name,initial_level:'unknown' as const};
  const before=prior?.after??freshProgress(word);
  return {id:manualId(),word_id:word.id,at,grade,before,after:schedule(word,before,grade,at,undefined,true)};
}
const week=(rows:Review[],now=mon+DAY)=>auditWeek(auditIndex(rows),mon-7*DAY,mon,now);

it('uses complete local weeks across the new year and compares non-overlapping live days',()=>{
  const next=new Date(2027,0,4,0,1).getTime();
  expect(period(next,1).label).toBe('2026-12-28 – 2027-01-03');
  expect(period(next,1).previous).toBe(period(next,2).start);
  expect(period(next,0).label).toBe('2026-12-29 – 2027-01-04');
  expect(period(next,0).previous).toBe(new Date(2026,11,22).getTime());
});

it('reconstructs the end of the week without peeking at later reviews or counting non-due words',()=>{
  const old=card('ash',mon-15*DAY);
  const future=card('bee',mon-20*DAY);
  future.after.due=mon;
  const rows=[card('ash',mon,'good',old),card('oak',mon-14*DAY),old,future];
  const copy=structuredClone(rows);
  expect(week(rows)).toMatchObject({overdue:1,days:0,studied:3});
  expect(rows).toEqual(copy);
  expect(week(rows.reverse())).toEqual(week(copy));
});

it('follows an eligible miss across midnight and excludes long cooldowns, pauses and unfinished windows',()=>{
  const t=mon-15*minute;
  const missed=card('one',t,'again');
  const flow=[5,10,15,20,25,30].map(n=>card('next',t+n*minute));
  const retry=card('one',t+30*minute,'hard',missed);
  const rows=[missed,...flow,retry];
  expect(week(rows)).toMatchObject({misses:1,eligible:1,retried:1,cards:3});
  expect(week(rows,mon+minute)).toMatchObject({pending:1,eligible:0});
  expect(week([missed,...flow])).toMatchObject({eligible:1,retried:0});
  expect(week([missed,...flow.slice(1),retry])).toMatchObject({eligible:0,short:1});
  expect(week([missed,...flow,card('one',t+9*minute,'hard',missed)])).toMatchObject({eligible:1,retried:0});
  missed.after.due=t+30*minute;
  expect(week(rows)).toMatchObject({eligible:0,cooldown:1});
});

it('keeps a daily first grade across weeks, excludes quizzes and late retries from conversion and bias',()=>{
  const hard=card('bee',mon-9*DAY,'hard');
  const same=card('bee',hard.at+minute,'good',hard);
  const next=card('bee',mon-DAY,'good',same);
  const quiz={...card('cat',mon-minute,'good'),id:crypto.randomUUID(),
    attempt:{version:'timed-v1' as const,result:'correct' as const,elapsed_ms:1400}};
  const rows=[next,hard,same,quiz,card('bee',next.at+minute,'again',next)];
  expect(week(rows)).toMatchObject({assisted:1,direct:1,words:2,cards:2,samples:1,recalled:1});
  expect(week(rows).predicted).toBeLessThan(1);
});

it('counts runs inside a session, independent of import order, and distinguishes early mastery checks',()=>{
  const rows=['see','sight','six','sound','sure'].map((x,i)=>card(x,mon-DAY+i*minute+(i===4?6*minute:0)));
  for(const r of rows.slice(0,2))r.before.state='mastered';
  rows[0].before.due=mon;
  rows[0].grade='again';
  expect(week(rows.reverse())).toMatchObject({checks:2,early:1,earlyMiss:1,forgotten:1,longest:4,longestLetter:'S',pairs:3,same:3});
  const report=weeklyReport(auditIndex(rows),50,mon,1);
  expect(report.alerts.map(a=>a.name)).toEqual(['同首字母相邻']);
  expect(report.markdown).not.toContain('word_');
  expect(report.rows[2].value).toBe('10.0%');
});

it('handles missing samples, includes the correct rule version, and can backfill skipped weeks',()=>{
  const empty=weeklyReport(auditIndex([]),0,mon,1);
  expect(empty.rows).toHaveLength(7);
  expect(empty.markdown).not.toMatch(/NaN|Infinity/);
  expect(empty.alerts).toHaveLength(0);
  const old={...card('bee',mon-22*DAY),id:'card1_'+crypto.randomUUID()};
  const report=weeklyReport(auditIndex([old]),1,mon,4);
  expect(report.summary).toContain('全部为旧规则');
  expect(report.rows[1].value).toBe('—');
  expect(report.rows[2].value).toBe('100.0%');
});

it('flags a drop only with adequate observations, without changing any stored rating',()=>{
  const rows:Review[]=[];
  for(let i=0;i<30;i++){
    const name=String.fromCharCode(97+i%26)+'word'+(i>=26?'s':'');
    const assisted=card(name,mon-18*DAY,'hard');
    const first=card(name,mon-12*DAY,'good',assisted);
    const second=card(name,mon-9*DAY,'hard',first);
    rows.push(assisted,first,second,card(name,mon-DAY,'hard',second));
  }
  const copy=structuredClone(rows);
  const report=weeklyReport(auditIndex(rows),30,mon,1);
  expect(report.rows[4]).toMatchObject({flag:true,value:'0.0%',delta:'-100.0 个百分点'});
  expect(report.rows[6].flag).toBe(true);
  expect(weeklyReport(auditIndex(rows.slice(0,36)),30,mon,1).rows[4].flag).toBe(false);
  expect(rows).toEqual(copy);
});
