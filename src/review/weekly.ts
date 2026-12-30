import type { Review } from '../types';
import { DAY, dayKey, isManual, manualRule, recallAt } from './scheduler';

const MINUTE = 60000;
const SESSION_GAP = 5 * MINUTE;
const RETRY_WINDOW = 30 * MINUTE;

function midnight(at:number, shift:number) {
  const d = new Date(at);
  return new Date(d.getFullYear(),d.getMonth(),d.getDate()+shift).getTime();
}

// offset 0 is the live view. Past weeks run from Monday to Sunday in local
// time, including when the clock changes. End is exclusive.
export function period(now:number, offset:number) {
  const monday = midnight(now,-((new Date(now).getDay()+6)%7));
  const end = offset ? midnight(monday,7*(1-offset)) : midnight(now,1);
  const start = midnight(end,-7);
  return {start,end,previous:midnight(start,-7),label:dayKey(start)+' – '+dayKey(end-1)};
}

// Reviews arrive in arbitrary sync order. Index without sorting the app's own array.
// A session is inferred from consecutive manual ratings, not device uptime.
export function auditIndex(reviews: Review[]) {
  const ordered = [...reviews].sort((a,b)=>a.at-b.at || (a.id<b.id?-1:a.id>b.id?1:0));
  const observedAt = new Array<number>(ordered.length);
  const nextRating = new Array<number>(ordered.length);
  const next = new Map<string,number>();
  let end = 0, witness=ordered.length;
  for (let i=ordered.length-1;i>=0;i--) {
    const r=ordered[i], following=ordered[i+1];
    nextRating[i]=next.get(r.word_id) ?? Infinity;
    if(isManual(r))next.set(r.word_id,r.at);
    // First observed rating at least 30 minutes later, within the same session.
    // Both pointers only move backwards, including for bursts of ratings.
    if (!following || following.at-r.at>SESSION_GAP || !isManual(following)) end=i;
    while(witness>i && ordered[witness-1].at>=r.at+RETRY_WINDOW)witness--;
    observedAt[i]=witness<=end?ordered[witness].at:Infinity;
  }
  return {ordered,observedAt,nextRating};
}

export function auditWeek(index:ReturnType<typeof auditIndex>, start:number, end:number, now:number) {
  const {ordered,observedAt,nextRating}=index;
  const seen=new Set<string>(), active=new Set<string>();
  const last=new Map<string, Review>(), first=new Map<string, Review>();
  let cards=0, updated=0, misses=0, short=0, cooldown=0, pending=0, eligible=0, retried=0;
  let pairs=0, same=0, run=0, longest=0, longestLetter='';
  let assisted=0, direct=0, checks=0, forgotten=0, early=0, earlyMiss=0;
  let predicted=0, recalled=0, samples=0;
  for(let i=0;i<ordered.length;i++) {
    const r=ordered[i];
    if (r.at>=end || r.at>now) break;
    const id=r.word_id, inWeek=r.at>=start;
    last.set(id,r);
    if(inWeek) {seen.add(id);active.add(dayKey(r.at));}
    if(!isManual(r)) continue;
    const prior=first.get(id);
    const initialToday=!prior || dayKey(prior.at)!==dayKey(r.at);
    if(initialToday)first.set(id,r);
    if(!inWeek)continue;
    cards++;
    if(manualRule(r)===2)updated++;
    if (r.grade==='again') {
      misses++;
      const deadline=r.at+RETRY_WINDOW;
      // Allow a Sunday miss to be followed through Monday 00:30. Never
      // use later grades to compute the Sunday backlog or other measures.
      if(r.after.due>=deadline)cooldown++;
      else if(now<deadline)pending++;
      else if(observedAt[i]>now)short++;
      else {
        eligible++;
        if(nextRating[i]>=r.after.due && nextRating[i]<=deadline)retried++;
      }
    }
    const prev=ordered[i-1], letter=id.slice(5,6).toUpperCase();
    if(prev && prev.at>=start && isManual(prev) && r.at-prev.at<=SESSION_GAP) {
      pairs++;
      if(letter===prev.word_id.slice(5,6).toUpperCase()){same++; run++;}
      else run=1;
    } else run=1;
    if(run>longest){longest=run;longestLetter=letter;}
    if(r.before.state==='mastered') {
      checks++;
      if(r.grade==='again')forgotten++;
      if(r.at<r.before.due){early++; if(r.grade==='again')earlyMiss++;}
    }
    if(!initialToday)continue;
    if(prior?.grade==='hard'){assisted++;if(r.grade==='good')direct++;}
    const estimate=recallAt(r.before,r.at);
    if(estimate!==null) {
      samples++;
      predicted+=estimate;
      if(r.grade!=='again')recalled++;
    }
  }
  const cutoff=Math.min(now,end-1);
  let overdue=0;
  for(const r of last.values())if(cutoff-r.at>=14*DAY && r.after.due<=cutoff)overdue++;
  return {start,end,days:active.size,words:seen.size,studied:last.size,overdue,cards,updated,
    misses,cooldown,pending,short,eligible,retried,pairs,same,longest,longestLetter,
    assisted,direct,checks,forgotten,early,earlyMiss,samples,predicted,recalled};
}

type Week = ReturnType<typeof auditWeek>;
const share=(n:number,d:number)=>d?100*n/d:null;
const pct=(n:number,d:number)=>d?(100*n/d).toFixed(1)+'%':'—';
const signed=(n:number)=> (n>0?'+':'')+n.toFixed(1);
export function weeklyReport(index:ReturnType<typeof auditIndex>, total:number, now:number, offset:number) {
  const range=period(now,offset);
  const w=auditWeek(index,range.start,range.end,now);
  const prev=auditWeek(index,range.previous,range.start,now);
  const previous=prev.studied>0;
  const bias=(week:Week)=>share(week.recalled-week.predicted,week.samples);
  const change=(a:number|null,b:number|null,unit=' 个百分点')=>
    !previous || a===null || b===null?'暂无对照':Math.abs(a-b)<.05?'持平':
      (unit===' 个百分点'?signed(a-b):(a>b?'+':'')+(a-b))+unit;
  const coverage=share(w.words,total), conversion=share(w.direct,w.assisted);
  const priorConversion=share(prev.direct,prev.assisted);
  const rows=[
    {name:'久未复习的到期词', value:w.studied?w.overdue+' 词':'—',
      delta:change(w.overdue,prev.overdue,' 词'), flag:w.overdue>=10 && w.overdue>=w.studied*.1,
      detail:'期末已学 '+w.studied+' 词中，至少 14 天未见且已到期的词。达到 10 词且占已学词至少 10% 时提醒。',
      advice:'有 '+w.overdue+' 个旧词已到期且两周未见。下次练习可选「所有 List」，穿插复习旧词。'},
    {name:'30 分钟内重练率',value:pct(w.retried,w.eligible),
      delta:change(share(w.retried,w.eligible),share(prev.retried,prev.eligible)),
      flag:w.eligible>=10 && w.retried/w.eligible<.8,
      detail:'共 '+w.misses+' 次遗忘，'+w.eligible+' 次符合条件，'+w.retried+' 次在到期后、遗忘起 30 分钟内再次评分。排除重练间隔至少 30 分钟的 '+w.cooldown+' 次、未持续练满半小时的 '+w.short+' 次、观察中的 '+w.pending+' 次。至少 10 次样本且低于 80% 时提醒。',
      advice:'有重练时间的错词中，'+(w.eligible-w.retried)+' 次没能及时返回。试试分轮更短的每日背诵。'},
    {name:'词库覆盖率',value:pct(w.words,total),delta:change(coverage,share(prev.words,total)),
      flag:prev.days>=3 && w.days>=3 && total>0 && (prev.words-w.words)/total>=.1,
      detail:'本期评过 '+w.words+' 个不同单词，含快测。各期统一除以当前词库的 '+total+' 词。两期都练满 3 天且下降至少 10 个百分点时提醒。',
      advice:'本期覆盖的不同单词减少了 '+(prev.words-w.words)+' 个。检查是否反复练习同一组词。'},
    {name:'同首字母相邻',value:w.pairs?w.same+' 次':'—',
      delta:change(w.pairs?w.same:null,prev.pairs?prev.same:null,' 次'),flag:w.longest>=4,
      detail:'连续练习的 '+w.pairs+' 对相邻评分中，'+w.same+' 对首字母相同。'+(w.longest>=2?'最长为 '+w.longestLetter+' 连续 '+w.longest+' 词。':'')+'连续至少 4 词时提醒。',
      advice:'首字母 '+w.longestLetter+' 最长连续出现 '+w.longest+' 次。可扩大 List 范围，看是否仍有扎堆。'},
    {name:'联想转直接回忆率',value:pct(w.direct,w.assisted),delta:change(conversion,priorConversion),
      flag:w.assisted>=10 && prev.assisted>=10 && conversion!==null && priorConversion!==null && priorConversion-conversion>=10,
      detail:'同词相邻两个练习日的首次评分中，上次靠联想的 '+w.assisted+' 次里，这次直接想起 '+w.direct+' 次。两期各满 10 次且下降至少 10 个百分点时提醒。',
      advice:'从联想转为直接想起的比例下降了。下次先尝试直接回忆，再拆词核对。'},
    {name:'掌握词复核遗忘率',value:pct(w.forgotten,w.checks),
      delta:change(share(w.forgotten,w.checks),share(prev.forgotten,prev.checks)),flag:w.checks>=10 && w.forgotten/w.checks>=.2,
      detail:'评分前已掌握的 '+w.checks+' 次复核中有 '+w.forgotten+' 次遗忘。含提前抽查 '+w.early+' 次，抽查遗忘 '+w.earlyMiss+' 次。总复核至少 10 次且遗忘率达到 20% 时提醒。',
      advice:'已掌握词复核时遗忘较多。关注待复核词，想不起来就按实际情况评分。'},
    {name:'实测与预测差值',value:w.samples?signed(bias(w)!)+' 个百分点':'—',
      delta:change(bias(w),bias(prev)),flag:w.samples>=30 && Math.abs(bias(w)!)>=15,
      detail:'已学词每天首次普通评分共 '+w.samples+' 次。实测想起率 '+pct(w.recalled,w.samples)+'（含联想），评分前平均预测 '+pct(w.predicted,w.samples)+'。实测减预测，至少 30 次且相差 15 个百分点时提醒。',
      advice:'模型可能'+(w.recalled>w.predicted?'低估':'高估')+'了你对本期复习词的回忆能力。先看真实评分趋势。'}
  ];
  const alerts=rows.filter(row=>row.flag);
  const note=!w.days?'这段时间没有评分。可切换到其他周期。':alerts.length?alerts[0].advice:'目前未触发提醒。样本不足的项目会继续观察。';
  const version=!w.cards?'':!w.updated?' · 全部为旧规则':w.updated===w.cards?' · 全部为新版':' · 新版 '+w.updated+' 次';
  const summary=w.days+' 天练习 · '+w.cards+' 次普通评分'+version;
  const method='按设备本地日期统计。除覆盖率和到期积压外，只看普通闪卡。连续练习按相邻评分间隔不超过 5 分钟估算。阈值仅用于提醒，不会自动修改排期。';
  const comparison=dayKey(range.previous)+' – '+dayKey(range.start-1);
  const markdown=['# 每周复习检查',range.label+'  ·  '+summary,'对照期 '+comparison,note,
    ...rows.map(r=>'## '+r.name+'  '+r.value+(r.flag?'（关注）':'')+'\n\n'+(r.delta==='暂无对照'?'':'较前期 ')+r.delta+'\n\n'+r.detail+(r.flag?'\n\n'+r.advice:'')),method].join('\n\n');
  return {range,comparison,summary,note,rows,alerts,method,markdown};
}
