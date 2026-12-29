import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Progress, Review } from '../types';
import { DAY, dayKey, isManual, recallAt } from '../review/scheduler';

export function firstRecall(reviews: Review[], now: number, span=7) {
  const days = Array.from({length:span},(_,i)=>{
    const date = new Date(now);
    date.setDate(date.getDate() + i + 1 - span);
    return {key:dayKey(date.getTime()),label:i===span-1?'今天':(date.getMonth()+1)+'/'+date.getDate(),
      counts:{good:0,hard:0,again:0},total:0};
  });
  const first = new Map<string,Review>();
  for (const r of reviews) {
    if (r.at>now || !isManual(r)) continue;
    const key = dayKey(r.at);
    if (key < days[0].key || key > days[span-1].key) continue;
    const id = key + '/' + r.word_id;
    const prior = first.get(id);
    if (!prior || r.at < prior.at || (r.at===prior.at && r.id<prior.id)) first.set(id,r);
  }
  for (const r of first.values()) {
    const day = days.find(d=>d.key===dayKey(r.at));
    if(day){day.counts[r.grade]++;day.total++;}
  }
  return days;
}

function Observed({reviews,now,span}:{reviews:Review[];now:number;span:number}){
  const days = useMemo(()=>firstRecall(reviews,now,span),[reviews,now,span]);
  const [selected,select] = useState<string>();
  const strip=useRef<HTMLDivElement>(null);
  const lastActive=days.filter(d=>d.total).at(-1);
  const active=days.find(d=>d.key===selected) ?? lastActive;
  useLayoutEffect(()=>{
    const node=strip.current;
    if(!node)return;
    const reveal=()=>{
      const day=node.querySelector<HTMLElement>('[aria-pressed="true"]');
      if(day)node.scrollLeft=day.offsetLeft+(day.offsetWidth-node.clientWidth)/2;
    };
    reveal();
    const observer=new ResizeObserver(reveal);
    observer.observe(node);
    return ()=>observer.disconnect();
  },[span,active?.key]);
  const legends = {good:'直接想起',hard:'联想想起',again:'想不起来'} as const;
  const grades = Object.keys(legends) as Array<keyof typeof legends>;
  const sum = days.reduce((n,d)=>n+d.total,0);
  if(!active)return <p className="forecast-empty">近 {span} 天没有普通闪卡评分。完成一次翻卡评分后即可查看。</p>;
  return <>
    <div className="recall-totals">
      {grades.map(g=><span key={g}><i className={g}/>{legends[g]}
        <strong>{Math.round(100*days.reduce((n,d)=>n+d.counts[g],0)/sum)}%</strong></span>)}
    </div>
    <div ref={strip} className="observed-chart" style={{gridTemplateColumns:'repeat('+span+',minmax(32px,1fr))'}}>
      {days.map(d=><button key={d.key} aria-pressed={active.key===d.key} onClick={()=>select(d.key)}
        aria-label={d.label+'，'+d.total+' 词，直接想起 '+d.counts.good+' 词'}>
        <strong>{d.total?Math.round(100*d.counts.good/d.total)+'%':'—'}</strong>
        <span className="stack">{d.total>0&&grades.map(g=>
          <i key={g} className={g} style={{height:(100*d.counts[g]/d.total)+'%'}}/>)}</span>
        <span>{d.label}</span>
      </button>)}
    </div>
    <div className="observed-summary" aria-live="polite">
      <strong>{active.label} · {active.total} 词</strong>
      {grades.map(g=><span key={g}><i className={g}/>{legends[g]} {active.counts[g]}</span>)}
    </div>
    <p className="chart-note">近 {span} 天共 {sum} 次首评，每词每天只计第一次普通闪卡评分。柱顶为直接想起占比。{span>7?'可横滑查看更多日期。':'点日期看明细。'}</p>
  </>;
}

export function upcoming(progress: Progress[], now: number) {
  const days=Array.from({length:7},(_,i)=>{
    const date=new Date(now);
    date.setDate(date.getDate()+1+i);
    return {key:dayKey(date.getTime()),label:i===0?'明天':(date.getMonth()+1)+'/'+date.getDate(),count:0};
  });
  const slots=new Map(days.map(d=>[d.key,d]));
  for(const p of progress) {
    if(!p.reviews)continue;
    const day=slots.get(dayKey(p.due));
    if(day)day.count++;
  }
  return days;
}

function Forecast({progress,now}:{progress:Progress[];now:number}){
  const studied = progress.filter(p=>p.reviews && p.last_review!==null);
  if(!studied.length)return <p className="forecast-empty">完成第一次练习后，这里会显示到期安排。</p>;
  const values = Array.from({length:57},(_,i)=>100*studied.reduce((sum,p)=>sum+(recallAt(p,now+i*DAY/8)??0),0)/studied.length);
  const days=upcoming(studied,now);
  const peak=Math.max(1,...days.map(d=>d.count));
  const waiting=studied.filter(p=>p.due<=now && now-p.last_review!>=14*DAY).length;
  const path=values.map((v,i)=>i*10+','+(100-v)).join(' ');
  return <>
    <p>已练过的 {studied.length} 个词中，{waiting} 个已到期且至少两周未见。</p>
    <div className="observed-chart due-bars">
      {days.map(d=><div key={d.key}><strong>{d.count}</strong>
        <span className="stack"><i className="good" style={{height:100*d.count/peak+'%'}}/></span>
        <span>{d.label}</span></div>)}
    </div>
    <p className="chart-note">未来 7 天新增到期 {days.reduce((n,d)=>n+d.count,0)} 词。仅按当前计划计数，不含今日及更早到期的词，评分后会更新。</p>
    <details className="risk-trend"><summary>如果暂停复习，记忆会怎样变化？</summary>
    <div className="forecast-chart" aria-hidden="true">
      <div className="forecast-axis"><span>较强</span><span>较弱</span></div>
      <div className="curve-plot">
        <svg viewBox="0 0 560 100" preserveAspectRatio="none">
          {[0,50,100].map(y=><line key={y} x1="0" x2="560" y1={y} y2={y} vectorEffect="non-scaling-stroke"/>)}
          <polygon points={'0,100 '+path+' 560,100'}/>
          <polyline points={path} vectorEffect="non-scaling-stroke"/>
        </svg>
      </div>
    </div>
    <div className="risk-axis"><span>现在</span><span>7 天后</span></div>
    <p>这条线按现有间隔估算整体记忆趋势。实际回忆表现以普通闪卡首评为准。</p>
    </details>
  </>;
}

export default function RecallForecast({progress,reviews,now,focus,readyRetries}:{
  progress:Progress[];reviews:Review[];now:number;focus:number;readyRetries:number;
}){
  const [span,setSpan]=useState(7);
  return <section className="panel forecast-panel" aria-labelledby="recall-forecast">
    <div className="curve-heading"><h2 id="recall-forecast">回忆与复习</h2>
      <div className="curve-switch">
        {[7,14,30,0].map(n=><button key={n} aria-pressed={span===n} onClick={()=>setSpan(n)}
          aria-label={n?'近 '+n+' 天实测':'未来 7 天到期'}>{n?n+' 天':'到期安排'}</button>)}
      </div>
    </div>
    {span?<Observed key={span} reviews={reviews} now={now} span={span}/>:<Forecast progress={progress} now={now}/>}
    {!!(focus||readyRetries)&&<p className="focus-note">依赖联想 {focus} 词 · 近期错词可重练 {readyRetries} 词</p>}
  </section>;
}
