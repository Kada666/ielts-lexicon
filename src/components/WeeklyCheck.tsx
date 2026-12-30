import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, ClipboardCheck, Download } from 'lucide-react';
import type { Review } from '../types';
import { auditIndex, weeklyReport } from '../review/weekly';
import { dayKey } from '../review/scheduler';
import { download } from '../utils/export';

export default function WeeklyCheck({reviews,total,now}:{reviews:Review[];total:number;now:number}) {
  const index=useMemo(()=>auditIndex(reviews),[reviews]);
  const [offset,select]=useState<number>();
  const [open,toggle]=useState(false);
  const date=new Date(now);
  date.setHours(0,0,0,0);
  date.setDate(date.getDate()-(date.getDay()+6)%7);
  const first=index.ordered[0]?.at ?? now;
  const selected=first>=date.getTime()?0:offset??1;
  const report=useMemo(()=>weeklyReport(index,total,now,selected),[index,total,now,selected]);
  const {range,summary,note,rows,alerts}=report;
  const title=selected===0?'近 7 天':selected===1?'上周':'历史周报';
  function save(){
    download('lexicon-week-'+dayKey(range.start)+'-'+dayKey(range.end-1)+'.md',report.markdown,'text/markdown;charset=utf-8');
  }
  return <section className="panel weekly" aria-labelledby="weekly-title">
    <header>
      <h2 id="weekly-title"><ClipboardCheck size={23}/>每周复习检查</h2>
      <div className="week-nav">
        <button aria-label="查看更早一周" disabled={selected===0?first>=date.getTime():first>=range.start} onClick={()=>select(selected+1)}><ChevronLeft size={19}/></button>
        <span>{title}</span>
        <button aria-label="查看更新一周" disabled={!selected} onClick={()=>select(selected-1)}><ChevronRight size={19}/></button>
      </div>
    </header>
    <div aria-live="polite">
      <p className="week-range">{range.label}<br/>{summary}</p>
      <div className={'week-note'+(alerts.length?' attention':'')}>
        <strong>{alerts.length?alerts.length+' 项值得关注':'本期小结'}</strong>
        <p>{note}</p>
      </div>
    </div>
    <div className="week-actions">
      <button aria-expanded={open} aria-controls="weekly-results" onClick={()=>toggle(!open)}>{open?'收起检查':'查看 7 项指标'}<ChevronRight size={17}/></button>
      <button onClick={save}><Download size={16}/>导出周报</button>
    </div>
    <div hidden={!open} id="weekly-results">
      <p>对照期 {report.comparison}</p>
      <div key={range.label}>{rows.map(row=><details key={row.name}>
        <summary>
          <span>{row.name}{row.flag&&<small>关注</small>}</span>
          <strong>{row.value}</strong>
          <span className="week-delta">{row.delta==='暂无对照'?row.delta:'较前期 '+row.delta}</span>
        </summary>
        <p>{row.detail}</p>{row.flag&&<p>{row.advice}</p>}
      </details>)}</div>
      <p className="week-method">{report.method}</p>
    </div>
    <p className="week-footer">每周一更新上周报告，离线期间的报告在下次打开时补算。仅在本机计算。</p>
  </section>;
}
