import { BookOpen, HardDrive, ShieldCheck, SlidersHorizontal, Timer, Volume2 } from 'lucide-react';
import { DAILY_MINUTES, type Settings } from '../types';
import { DAILY_NEW_LIMIT } from '../review/daily';

interface Props {
  settings: Settings;
  busy: boolean;
  offlineReady: boolean;
  save: (patch: Partial<Settings>) => void;
  persist: () => void;
}

export default function StudySettings({ settings, busy, offlineReady, save, persist }: Props) {
  return <div className="settings-sections">
    <section className="panel settings-panel">
      <h2><Timer/>每日背诵</h2>
      <label className="setting-row">
        <div><strong>每日闪卡目标</strong><p>已评分的闪卡时长可跨设备累计。目标分钟数仅在本机设置。</p></div>
        <select aria-label="每日闪卡目标" value={settings.daily_minutes ?? 30} disabled={busy}
          onChange={e=>save({daily_minutes:+e.target.value})}>
          {DAILY_MINUTES.map(n=><option key={n} value={n}>{n} 分钟</option>)}
        </select>
      </label>
      <label className="setting-row">
        <div><strong>每轮复习上限</strong><p>每日背诵按最近速度分轮，每天最多加 {DAILY_NEW_LIMIT} 个新词。自由练习可限定 List。</p></div>
        <select aria-label="每轮复习上限" value={settings.daily_limit} disabled={busy} onChange={e=>save({daily_limit:+e.target.value})}>
          {[10,20,30,50,100,200,500].map(n=><option key={n} value={n}>{n} 词</option>)}
        </select>
      </label>
      <details><summary>每轮怎么选词</summary>
        <p>每轮优先安排到期错词，再穿插至少两周没见的旧词、待复核词和其他到期词。错词积压或目标剩余不足 10 分钟时，增加重练机会。暂停和换设备不改变本轮顺序。</p>
        <p>最近五次评分中，普通闪卡最近一次靠联想答对，且累计至少三次靠联想或上次曾直接想起，就会安排直接回忆训练。先尝试回忆，再拆词核对。</p>
        <p>连续直接想起至少三次且间隔达到 7 天计入稳定掌握，到期后转为待复核。每日背诵偶尔提前抽查临近到期的掌握词，最多每 20 次评分抽查一个。</p>
      </details>
      <details><summary><BookOpen/>闪卡如何评分</summary>
        <p>想不起来或猜错，10 分钟后可重练，从下一轮选入。短期内连续第三、四次遗忘会分别等 30、60 分钟。隔天再想起会适当延长间隔。</p>
        <p>靠拆词或口诀想对，选「联想想起」。看到就知道，选「直接想起」，下次间隔更长。</p>
        <p>后台只记录首次翻开前的回忆用时，不按秒数评分。学习时长还包括看答案，切到后台或编辑联想时暂停。开启同步后，两项用时随评分合并。回忆耗时已计入学习时长。</p>
      </details>
    </section>
    <section className="panel settings-panel">
      <h2><SlidersHorizontal/>页面与闪卡显示</h2>
      <label className="setting-row"><strong>全局字号</strong>
        <select aria-label="全局字号" value={settings.text_size ?? 'standard'} disabled={busy} onChange={e=>save({text_size:e.target.value as Settings['text_size']})}>
          <option value="standard">标准</option><option value="large">大</option><option value="extra-large">特大</option>
        </select>
      </label>
      {([['phonetic','显示音标'],['mnemonics','默认显示记忆方法']] as const).map(([key,label])=>
        <label className="setting-row" key={key}><strong>{label}</strong>
          <input type="checkbox" checked={settings[key]} disabled={busy} onChange={e=>save({[key]:e.target.checked})}/>
        </label>)}
      <details><summary><Volume2/>单词发音</summary>
        <p>点音标或喇叭听英式发音。离线朗读需在设备上安装 English (UK) 语音。没有本地语音时，仍可断网翻卡和评分。</p>
      </details>
    </section>
    <section className="panel settings-panel storage-panel">
      <h2><HardDrive/>本地与离线</h2>
      <div className="setting-row">
        <div><strong>{offlineReady?'离线缓存已就绪，可断网复习。':'离线缓存尚未就绪，请联网打开并等待。'}</strong>
          <p>清除站点数据可能丢失本机记录，建议定期导出完整 JSON 备份。</p></div>
        <button className="secondary" disabled={busy} onClick={persist}><ShieldCheck size={16}/> 请求持久存储</button>
      </div>
      <details><summary>安装到设备</summary><p>首次打开需要联网。桌面端使用 HTTPS 或 localhost，iPad 可用 Safari 访问 HTTPS 看板后选择「添加到主屏幕」。</p></details>
    </section>
  </div>;
}
