import type { Grade, Progress, Word } from '../types';
import { schedule } from '../review/scheduler';

function intervalLabel(days: number) {
  if (days * 1440 < 59.5) return Math.round(days * 1440) + ' 分钟后';
  if (days * 24 < 23.5) return Math.round(days * 24) + ' 小时后';
  return Math.round(days * 10) / 10 + ' 天后';
}

export default function GradeButtons({word,progress,disabled,onGrade}:{
  word: Word; progress: Progress; disabled: boolean; onGrade:(grade: Grade)=>void;
}) {
  const now = Date.now();
  return <div className="rating-buttons">
    {([['again','想不起来'],['hard','联想想起'],['good','直接想起']] as const).map(([grade,label],i)=>
      <button key={grade} disabled={disabled} className={grade} onClick={()=>onGrade(grade)}>
        <span><b>{i+1}</b> {label}</span>
        <small>{intervalLabel(schedule(word,progress,grade,now,undefined,true).interval)}</small>
      </button>)}
  </div>;
}
