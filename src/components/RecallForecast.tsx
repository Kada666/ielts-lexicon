import { useMemo, useState } from 'react';
import type { Progress, Review } from '../types';
import { DAY, dayKey, isManual, recallAt } from '../review/scheduler';

export function firstRecall(reviews: Review[], now: number) {
  const days = Array.from({length:7},(_,i)=>{
    const date = new Date(now);
    date.setDate(date.getDate() + i - 6);
    return {key:dayKey(date.getTime()),label:i===6?'今天':(date.getMonth()+1)+'/'+date.getDate(),
      counts:{good:0,hard:0,again:0},total:0};
  });
  const first = new Map<string,Review>();
  for (const r of reviews) {
    if (!isManual(r)) continue;
    const key = dayKey(r.at);
    if (key < days[0].key || key > days[6].key) continue;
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

function Observed({reviews,now}:{reviews:Review[];now:number}){
  const days = useMemo(()=>firstRecall(reviews,now),[reviews,now]);
  const [selected,select] = useState<number>();
  const active = selected ?? Math.max(0, ...days.map((d,i)=>d.total?i:0));
  const {counts,total,label} = days[active];
  const legends = {good:'直接想起',hard:'联想想起',again:'想不起来'} as const;
  const grades = Object.keys(legends) as Array<keyof typeof legends>;
  if(!days.some(d=>d.total))return <p className="forecast-empty">用新版普通闪卡评分后，这里会显示近 7 天的实际回忆情况。旧评分保持原意。</p>;
  return <>
    <p>近 7 天，每个词每天只看第一次普通闪卡评分。点日期查看明细。</p>
    <div className="observed-chart">
      {days.map((d,i)=><button key={d.key} aria-pressed={active===i} onClick={()=>select(i)}>
        <strong>{d.total?Math.round(100*d.counts.good/d.total)+'%':'—'}</strong>
        <span className="stack">{d.total>0&&grades.map(g=>
          <i key={g} className={g} style={{height:(100*d.counts[g]/d.total)+'%'}}/>)}</span>
        <span>{d.label}</span>
      </button>)}
    </div>
    <div className="observed-summary" aria-live="polite">
      <strong>{label} · {total} 词</strong>
      {grades.map(g=><span key={g}><i className={g}/>{legends[g]} {counts[g]}</span>)}
    </div>
    <p className="chart-note">柱顶数字为直接想起占比，横线表示当天没有新版闪卡评分。</p>
  </>;
}

function Forecast({progress,now}:{progress:Progress[];now:number}){
  const [active,select]=useState(7);
  const studied = progress.filter(p=>p.reviews && p.last_review!==null);
  if(!studied.length)return <p className="forecast-empty">完成第一次练习后，这里会显示你的预计回忆率。</p>;
  const values = Array.from({length:57},(_,i)=>100*studied.reduce((sum,p)=>sum+(recallAt(p,now+i*DAY/8)??0),0)/studied.length);
  const percent=(d:number)=>Math.round(values[8*d]);
  const path=values.map((v,i)=>i*10+','+(100-v)).join(' ');
  const dayLabel=(d:number)=>d?d+' 天后':'现在';
  return <>
    <p>已练过的 {studied.length} 个词，假设接下来 7 天不复习，预计平均回忆率如下。</p>
    <div className="forecast-reading">
      <span>现在 <strong>{percent(0)}%</strong></span>
      <span aria-hidden="true">→</span>
      <span>{dayLabel(active)} <strong>{percent(active)}%</strong></span>
      <small>下降 {percent(0)-percent(active)} 个百分点</small>
    </div>
    <div className="forecast-chart" aria-hidden="true">
      <div className="forecast-axis"><span>100%</span><span>50%</span><span>0%</span></div>
      <div className="curve-plot">
        <svg viewBox="0 0 560 100" preserveAspectRatio="none">
          {[0,50,100].map(y=><line key={y} x1="0" x2="560" y1={y} y2={y} vectorEffect="non-scaling-stroke"/>)}
          <polygon points={'0,100 '+path+' 560,100'}/>
          <polyline points={path} vectorEffect="non-scaling-stroke"/>
        </svg>
        {[0,1,3,7].map(d=><i key={d} className={d===active?'chosen':''}
          style={{left:100*d/7+'%',top:100-values[8*d]+'%'}}/>)}
      </div>
    </div>
    <div className="forecast-values" aria-label="选择预测日期">
      {[1,3,7].map(d=><button key={d} aria-pressed={active===d} onClick={()=>select(d)}>
        {dayLabel(d)} <strong>{percent(d)}%</strong>
      </button>)}
    </div>
    <p className="chart-note">曲线根据每个词的间隔和评分估算。实际表现请看「近 7 天实测」。</p>
  </>;
}

export default function RecallForecast({progress,reviews,now}:{progress:Progress[];reviews:Review[];now:number}){
  const [actual,setActual]=useState(false);
  return <section className="panel forecast-panel" aria-labelledby="recall-forecast">
    <div className="curve-heading"><h2 id="recall-forecast">我的遗忘曲线</h2>
      <div className="curve-switch">
        <button aria-pressed={!actual} onClick={()=>setActual(false)}>未来 7 天预测</button>
        <button aria-pressed={actual} onClick={()=>setActual(true)}>近 7 天实测</button>
      </div>
    </div>
    {actual?<Observed reviews={reviews} now={now}/>:<Forecast progress={progress} now={now}/>}
  </section>;
}
