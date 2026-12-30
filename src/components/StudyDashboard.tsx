import { ArrowRight, BookOpen, CheckCheck, Layers3 } from 'lucide-react';
import type { Progress, Review } from '../types';
import RecallForecast from './RecallForecast';
import WeeklyCheck from './WeeklyCheck';
import { formatStudyTime } from '../review/daily';

interface DashboardProps {
  now: number;
  progress: Progress[];
  reviews: Review[];
  minutes: number;
  spent: number;
  recallMs: number;
  due: number;
  dueNow: number;
  done: number;
  mastered: number;
  pendingChecks: number;
  focus: number;
  readyRetries: number;
  newWords: number;
  newToday: number;
  total: number;
  canStart: boolean;
  onStart: () => void;
  onImport: () => void;
}

export default function StudyDashboard(props: DashboardProps) {
  const { spent, minutes, reviews, now, progress, due, dueNow, done, mastered, newWords, newToday, total, canStart, onStart, onImport } = props;
  return <div className="study-dashboard">
    <section className="panel daily-panel" aria-labelledby="daily-study-title">
      <div className="daily-heading">
        <div>
          <h1 id="daily-study-title">艾宾浩斯每日背诵</h1>
          <p>{total ? '错词和久未复习的旧词穿插练，按你的速度分轮。' : '导入你的词库，开始建立每日复习计划。'}</p>
        </div>
        <button className="primary" onClick={total ? onStart : onImport} disabled={!!total && !canStart}>
          {total ? '开始今日背诵' : '核对并导入初始词库'} <ArrowRight size={20}/>
        </button>
      </div>
      <div className="daily-metrics">
        <div className="metric metric-accent"><div className="metric-label">今日待复习 <Layers3 size={18}/></div><strong>{due}<small>词</small></strong><p>{dueNow} 词可练</p></div>
        <div className="metric"><div className="metric-label">今日已复习 <CheckCheck size={18}/></div><strong>{done}<small>词</small></strong><p>同词只计一次</p></div>
        <div className="metric"><div className="metric-label">稳定掌握 <BookOpen size={18}/></div><strong>{mastered}<small>词</small></strong><p>{props.pendingChecks} 词待复核</p></div>
      </div>
      {!!total && <div className="time-target">
        <div className="daily-session-bar"><span>今日闪卡</span>
          <progress aria-label="今日闪卡时长" max={minutes*60000} value={spent}/>
          <span>{formatStudyTime(spent)} / {minutes} 分钟</span>
        </div>
        <p>{spent>=minutes*60000?'已达标 · ':''}其中回忆 {formatStudyTime(props.recallMs)} · 新词 {newWords} 个 · 今日剩余额度 {newToday} 个</p>
      </div>}
      {!!total && !canStart && <p className="daily-complete">当前没有到期词，下一批到期后会自动出现。</p>}
    </section>
    <RecallForecast reviews={reviews} progress={progress} now={now} focus={props.focus} readyRetries={props.readyRetries}/>
    {!!total && <WeeklyCheck reviews={reviews} total={total} now={now}/>}
  </div>;
}
