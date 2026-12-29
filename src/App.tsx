import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowDownToLine, ArrowLeft, ArrowRight, BookOpen, Check, CheckCheck, ChevronDown, ChevronRight, Database, Download, FileCheck2, FlipHorizontal2, Layers3, LayoutDashboard, LoaderCircle, Pencil, Plus, Search, Settings2, ShieldCheck, Upload, WifiOff, X } from 'lucide-react';
import type { Backup, Grade, Mnemonic, MnemonicType, Override, Progress, Settings, Snapshot, TimedAttempt, VocabularyFile, Word } from './types';
import { defaults, initialMark, mnemonicLabels } from './types';
import { effectiveWords, Repository } from './db/database';
import { dayKey, freshProgress } from './review/scheduler';
import { makeQuestions, type Question } from './review/timed';
import { notebookChanges, parseBackup, parseVocabulary } from './utils/validation';
import { csv, download } from './utils/export';
import { pendingFile, pendingLists, reviewedFile, content } from './content';
import ListDial from './components/ListDial';
import edition from '../edition.json';
import RecallCard from './components/RecallCard';
import TimedQuiz from './components/TimedQuiz';
import CloudSync from './components/CloudSync';
import MnemonicEditor from './components/MnemonicEditor';
import MnemonicFields, { incompleteMnemonicDetails } from './components/MnemonicFields';
import VocabularyRows from './components/VocabularyRows';
import StudyDashboard from './components/StudyDashboard';
import { stopSpeech } from './utils/speech';
import StudySettings from './components/StudySettings';
import GradeButtons from './components/GradeButtons';
import { dailyPlan, formatStudyTime } from './review/daily';
import { useCardTiming } from './review/useCardTiming';
import { isDailyRound, newCardRound, resumeCursor, updateCardRound } from './review/cardRound';
import type { CardRoundSyncState } from './sync/useCardRoundSync';

type Page = 'home' | 'review' | 'library' | 'import' | 'settings';
const repo = new Repository();
const bundledWords = parseVocabulary(pendingFile).words;
const bundledRevisions = bundledWords
 .map(word => ({...word, mnemonics: word.mnemonics.filter(note => note.revision !== undefined)}))
 .filter(word => word.mnemonics.length);
const empty: Snapshot = {words:[],progress:[],reviews:[],overrides:[],settings:defaults};
const stateLabel = {new:'未学习',learning:'重点巩固',review:'复习中',assisted:'依赖联想',mastered:'稳定掌握',verify:'待复核'};
const nav = [{id:'home',label:'学习概览',icon:LayoutDashboard},{id:'review',label:'闪卡复习',icon:Layers3},{id:'library',label:'我的词库',icon:BookOpen},{id:'import',label:'导入与备份',icon:Database},{id:'settings',label:'学习设置',icon:Settings2}] as const;
const reviewSyncLabels = {
 local:'本机保存',offline:'当前离线',syncing:'同步中',synced:'已同步',error:'同步异常',
};
function ReviewSyncIndicator({state,online}:{state:CardRoundSyncState;online:boolean}) {
 const phase=online?state.phase:'offline';
 const detail=!online?'当前离线，复习进度保存在本机。':state.status;
 return <div className="connection review-sync-indicator" data-state={phase} role="status" title={detail||undefined}>
  <span className="review-sync-light" aria-hidden="true"/>
  <span>{reviewSyncLabels[phase]}</span>
 </div>;
}
function SourceReferences({lists}:{lists:number[]}) { const images=content.images.filter(image=>lists.includes(image.list));if(!images.length)return null;return <details className="source-references"><summary>展开原图，对照转录 <ChevronDown size={14}/></summary><div>{images.map(image=><a key={image.list} href={image.url} target="_blank" rel="noreferrer"><img src={image.url} alt={`List ${image.list} 手写原图`}/><span>List {image.list} · 点击放大原图</span></a>)}</div></details>;}
function Badge({children,kind=''}:{children:ReactNode;kind?:string}) {return <span className={`badge ${kind}`}>{children}</span>;}
export default function App() {
 const [snapshot,setSnapshot]=useState<Snapshot>(empty),[loading,setLoading]=useState(true),[fatal,setFatal]=useState('');
 const [page,setPage]=useState<Page>('home'),[toast,setToast]=useState(''),[busy,setBusy]=useState(false),[online,setOnline]=useState(navigator.onLine),[offlineReady,setOfflineReady]=useState(false),[updateReady,setUpdateReady]=useState(false);
 useEffect(()=>{window.scrollTo({top:0,behavior:'auto'});},[page]);
 const [clock,setClock]=useState(Date.now()),[revealed,setRevealed]=useState<string>(),[enteredRound,setEnteredRound]=useState<string>();
 const [cardSync,setCardSync]=useState<CardRoundSyncState>({phase:'local',status:''});
 const [quiz,setQuiz]=useState<Question[]|null>(null);
 const [dailyMode,setDailyMode]=useState<'quiz'|'cards'>('cards');
 const [quickEdit,setQuickEdit]=useState<Word|null>(null);
 const [compact,setCompact]=useState(()=>window.matchMedia('(max-width:760px)').matches);
 useEffect(()=>{const media=window.matchMedia('(max-width:760px)');const update=()=>setCompact(media.matches);media.addEventListener('change',update);return()=>media.removeEventListener('change',update);},[]);
 const [list,setList]=useState('all'),[level,setLevel]=useState('all'),[state,setState]=useState('all'),[query,setQuery]=useState(''),[limit,setLimit]=useState(30),[edit,setEdit]=useState<Word|null>(null);
 const [importData,setImportData]=useState<VocabularyFile|null>(null),[importName,setImportName]=useState(''),[restoreData,setRestoreData]=useState<Backup|null>(null),[accepted,setAccepted]=useState(false),[importList,setImportList]=useState('all');
 const [starterList,setStarterList]=useState(()=>String(pendingLists.at(-1)??''));
 const refresh=useCallback(async()=>{
   const local = await repo.snapshot();
   const revisions = bundledRevisions.filter(revised => {
     const stored = local.words.find(word => word.id === revised.id);
     return stored && notebookChanges(stored, revised).length;
   });
   if (revisions.length) {
     await repo.applyNotebookRevisions(revisions);
     setSnapshot(await repo.snapshot());
   } else setSnapshot(local);
 },[]);
 useEffect(()=>{refresh().catch(e=>setFatal(`无法打开本地数据库：${e.message}。请使用普通浏览模式并允许站点存储。`)).finally(()=>setLoading(false));},[refresh]);
 useEffect(()=>{const t=setInterval(()=>setClock(Date.now()),30000);return()=>clearInterval(t);},[]);
 useEffect(()=>{if(!toast)return;const t=setTimeout(()=>setToast(''),6000);return()=>clearTimeout(t);},[toast]);
 useEffect(()=>{const net=()=>setOnline(navigator.onLine); const blocked=()=>setFatal('数据库升级被其他页面阻挡。请关闭此站点的其他标签页后重新打开。'); window.addEventListener('online',net);window.addEventListener('offline',net);window.addEventListener('lexicon-db-blocked',blocked);return()=>{window.removeEventListener('online',net);window.removeEventListener('offline',net);window.removeEventListener('lexicon-db-blocked',blocked);};},[]);
 useEffect(()=>{
   if(!import.meta.env.PROD||!('serviceWorker' in navigator))return;
   let alive=true, controller=navigator.serviceWorker.controller;
   const controlled=()=>{
     if(!alive)return;
     const next=navigator.serviceWorker.controller;
     if(controller&&next&&controller!==next)setUpdateReady(true);
     controller=next;
     setOfflineReady(!!next);
   };
   navigator.serviceWorker.addEventListener('controllerchange',controlled);
   navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)
     .catch(()=>{if(alive)setToast('离线缓存未就绪，请联网重新打开，或检查 HTTPS / localhost 环境。');});
   controlled();return()=>{alive=false;navigator.serviceWorker.removeEventListener('controllerchange',controlled);};
 },[]);
 const words=useMemo(()=>effectiveWords(snapshot),[snapshot]);
 const progress=useMemo(()=>new Map(snapshot.progress.map(p=>[p.word_id,p])),[snapshot.progress]);
 const pFor=(w:Word)=>progress.get(w.id)??freshProgress(w);
 const lists=useMemo(()=>[...new Set(words.flatMap(w=>w.list_ids))].sort((a,b)=>a-b),[words]);
 const today=dayKey(clock);
 const endOfToday=new Date(clock).setHours(23,59,59,999);
 const plan=useMemo(()=>dailyPlan(snapshot,words,clock),[snapshot,words,clock]);
 const {reviews:todayReviews,newSlots,newWords,due,dailyQueue}=plan;
 const dueToday=snapshot.progress.filter(p=>p.reviews>0&&p.due<=endOfToday).length;
 const memoryState=(w:Word)=>{
   const p=pFor(w);
   if(p.state==='mastered')return p.due<=clock?'verify':'mastered';
   return plan.focus.has(w.id)?'assisted':p.state;
 };
 const mastered=words.filter(w=>memoryState(w)==='mastered').length;
 const libraryList=lists.includes(+list)?list:'all';
 const filtered=words.filter(w=>(libraryList==='all'||w.list_ids.includes(+libraryList))&&(level==='all'||initialMark(w)===level)&&(compact||state==='all'||memoryState(w)===state)&&w.word.toLowerCase().includes(query.trim().toLowerCase()));
 const {queue:reviewEligible,count:practiceCount}=plan.practice(list==='all'?undefined:+list);
 const cardRound=snapshot.card_round;
 const activeRound=cardRound?.status==='active'?cardRound:undefined;
 const started=!!cardRound&&enteredRound===cardRound.id&&cardRound.status!=='ended';
 const session=cardRound?.word_ids??[];
 const sessionTotal=session.length;
 const cursor=cardRound?.cursor??0;
 const completed=useMemo(()=>new Set(Object.keys(cardRound?.scores??{})),[cardRound?.scores]);
 const current=activeRound&&started?words.find(w=>w.id===session[cursor]):undefined;
 const localRoundMissing=activeRound?.word_ids.some(id=>!words.some(word=>word.id===id));
 const flipped=!!current&&revealed===activeRound?.change_id;
 const cardTime=useCardTiming(activeRound?.id, current&&!completed.has(current.id)?current.id:undefined, !!quickEdit);
 function toggleCard(){
   if(busy||!current)return;
   if(!flipped)cardTime.reveal();
   setRevealed(flipped?undefined:activeRound?.change_id);
 }
 async function run(action:()=>Promise<void>,message?:string) { if(busy)return;setBusy(true);try{await action();await refresh();if(message)setToast(message);}catch(e){setToast(e instanceof Error?e.message:'操作失败，请重试');}finally{setBusy(false);} }
 async function startCards(queue: Word[],daily=false){
   if(busy||cardSync.blocking||activeRound)return;
   const ids=queue.slice(0,snapshot.settings.daily_limit).map(w=>w.id);
   const next=newCardRound(ids,cardRound,daily);
   await run(async()=>{await repo.saveCardRound(next,cardRound);setQuiz(null);setEnteredRound(next.id);setRevealed(undefined);});
 }
 function startDaily(){
   if(activeRound){go('review');return;}
   if(!dailyQueue.length||cardSync.blocking)return;
   go('review');
   if(page==='review' && dailyMode==='quiz'){
     const questions=makeQuestions(dailyQueue,words,dailyQueue.length);
     if(questions.length===dailyQueue.length){setEnteredRound(undefined);setQuiz(questions);return;}
     setToast('部分词还无法生成四选一，今天这轮使用闪卡。');
   }
   void startCards(dailyQueue,true);
 }
 function beginQuiz(){
  const questions=makeQuestions(reviewEligible,words,snapshot.settings.daily_limit);
  if(questions.length)setQuiz(questions);
  else setToast('词库中还没有足够的不同释义来生成四选一。');
 }
 const recordQuiz=useCallback(async (id:string,grade:Grade,attempt:TimedAttempt)=>{
  await repo.grade(id,grade,Date.now(),attempt);
  setClock(Date.now());
  void refresh().catch(()=>setToast('答题已保存。请刷新查看最新进度。'));
 },[refresh]);
 async function moveCard(direction:number){
   if(busy||!activeRound)return;
   const next=Math.max(0,Math.min(session.length-1,cursor+direction));
   if(next===cursor)return;
   stopSpeech();
   await run(async()=>{await repo.saveCardRound(updateCardRound(activeRound,{cursor:next}),activeRound);setRevealed(undefined);});
 }
 async function resumeRound(){
   if(busy||!activeRound||localRoundMissing||cardSync.blocking)return;
   const next=resumeCursor(activeRound);
   await run(async()=>{
     if(next!==cursor)await repo.saveCardRound(updateCardRound(activeRound,{cursor:next}),activeRound);
     setRevealed(undefined);setEnteredRound(activeRound.id);
   });
 }
 function pauseRound(){stopSpeech();setEnteredRound(undefined);setRevealed(undefined);}
 async function endRound(){
   if(busy||!activeRound)return;
   await run(async()=>{
     await repo.saveCardRound(updateCardRound(activeRound,{status:'ended'}),activeRound);
     pauseRound();
   });
 }
 async function grade(g:Grade){
   if(!current||!activeRound||!flipped||busy||completed.has(current.id))return;
   await run(async()=>{
     try{await repo.grade(current.id,g,Date.now(),undefined,activeRound,cardTime.timing());}
     catch(error){await refresh();throw error;}
     setRevealed(undefined);setClock(Date.now());
     if(isDailyRound(activeRound)&&completed.size+1===sessionTotal){
       // Re-evaluate from committed data. Free practice always ends after one round.
       const latest=await repo.snapshot();
       const finished=latest.card_round;
       if(finished?.id!==activeRound.id||finished.status!=='finished')return;
       const next=dailyPlan(latest,latest.words,Date.now());
       if(!next.remaining||!next.dailyQueue.length)return;
       const batch=newCardRound(next.dailyQueue.map(w=>w.id),finished,true);
       try{await repo.saveCardRound(batch,finished);setEnteredRound(batch.id);}
       catch{setToast('评分已保存，请查看最新轮次。');}
     }
   });
 }
 useEffect(()=>{const key=(e:KeyboardEvent)=>{const target=e.target as HTMLElement;if(page!=='review'||edit||quickEdit||['INPUT','TEXTAREA','SELECT','BUTTON'].includes(target.tagName)||e.ctrlKey||e.metaKey||e.altKey)return;if(e.key==='ArrowLeft'&&current){e.preventDefault();moveCard(-1);}if(e.key==='ArrowRight'&&current){e.preventDefault();moveCard(1);}if(e.code==='Space'&&current){e.preventDefault();toggleCard();}if(flipped&&['1','2','3'].includes(e.key))void grade((['again','hard','good'] as const)[+e.key-1]);};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);});
 const go=(next:Page)=>{stopSpeech();if(next!=='review'){setQuiz(null);pauseRound();}setPage(next);setLimit(30);};
 function openImport(range: string){setImportData(parseVocabulary(pendingFile));setImportName(content.importTitle);setRestoreData(null);setImportList(range);setAccepted(false);go('import');}
 function openStarter(){openImport('all');}
 const previewWords=importData?.words??[];
 const previewLists=[...new Set(previewWords.flatMap(w=>w.list_ids))].sort((a,b)=>a-b);
 const importShortcuts=[{value:'all',label:'全部候选'},...content.ranges.filter(r=>r.listIds.every(n=>previewLists.includes(n)))];
 const chosenRange=content.ranges.find(r=>r.value===importList);
 const importWords=previewWords.filter(w=>importList==='all'||(chosenRange?w.list_ids.some(n=>chosenRange.listIds.includes(n)):w.list_ids.includes(+importList)));
 const installedBase=new Map(snapshot.words.map(w=>[w.id,w]));
 const hasNotebookUpdate=pendingFile.words.some(w=>{
  const installed=installedBase.get(w.id);
  return !installed||w.list_ids.some(listId=>!installed.list_ids.includes(listId))||w.mnemonics.some(m=>m.id.startsWith('pdf_note_')&&!installed.mnemonics.some(old=>old.id===m.id));
 });
 const duplicates=importWords.filter(w=>words.some(x=>x.id===w.id)).length;
 async function readFile(file?:File){if(!file)return;try{if(file.size>50*1024*1024)throw new Error('文件超过 50MB，请拆分后导入');const value=JSON.parse(await file.text());if(value.format==='ielts-lexicon-backup'){setRestoreData(parseBackup(value));setImportData(null);}else{setImportData(parseVocabulary(value));setRestoreData(null);setImportList('all');}setImportName(file.name);setAccepted(false);}catch(e){setToast(e instanceof Error?e.message:'JSON 解析失败');}}
 async function doImport(){if(!accepted||!importWords.length)return;await run(async()=>{await repo.importWords(importWords.map(w=>({...w,transcription_status:'reviewed'})));setImportData(null);setAccepted(false);},`已合并 ${importWords.length} 个词，复习历史和个人修改已保留。`);}
 const exportBackup=()=>run(async()=>download(`lexicon-backup-${today}.json`,JSON.stringify(await repo.backup(),null,2)),'完整备份已下载');
 if(loading)return <div className="loading"><LoaderCircle className="spin"/><p>正在打开你的本地词库…</p></div>;
 if(fatal)return <div className="loading"><ShieldCheck size={40}/><h2>本地存储需要处理</h2><p>{fatal}</p><button className="primary" onClick={()=>location.reload()}>重新打开</button></div>;
 return <div className="app-shell" data-text-size={snapshot.settings.text_size??'standard'}>
  <aside className="sidebar"><a className="brand" href="#" onClick={e=>{e.preventDefault();go('home');}}><div className="brand-mark"><BookOpen size={24}/></div><div>Lexicon<span>IELTS · {edition.label}</span></div></a>
   <div className="sidebar-label">我的学习空间</div><nav>{nav.map(n=><button key={n.id} aria-label={n.label} className={page===n.id?'active':''} onClick={()=>go(n.id)}><n.icon size={19}/><span>{n.label}</span>{n.id==='review'&&due.length>0&&<b>{due.length}</b>}</button>)}</nav>
   <div className="sidebar-bottom"><ShieldCheck size={17}/><div>学习数据本地优先<span>无需账号 · 同步可选</span></div></div>
  </aside>
  <div className="main-shell"><header className="topbar"><div className="breadcrumb">个人词汇空间 <ChevronRight size={14}/><strong>{nav.find(n=>n.id===page)?.label}</strong></div>{page==='review'
   ?<ReviewSyncIndicator state={cardSync} online={online}/>
   :<div className={`connection ${!online?'is-offline':''}`}>{online?<span className="dot"/>:<WifiOff size={14}/>}<span>{!online?'当前离线':offlineReady?'离线可用':'本地存储'}{!import.meta.env.PROD?' · 开发模式':''}</span></div>}</header>
  {updateReady&&<div className="update-banner">新版本已就绪。<button onClick={()=>location.reload()}>刷新页面</button>（学习记录会保留）</div>}
  <main className={page==='settings'?'preferences':undefined}>
   {page==='settings'&&<h1>学习设置</h1>}
   <CloudSync repo={repo} snapshot={snapshot} bundled={bundledWords} online={online} visible={page==='settings'} refresh={refresh} onCardSync={setCardSync}/>
   {page==='home'&&<>
    <StudyDashboard now={clock} progress={snapshot.progress} reviews={snapshot.reviews} minutes={plan.minutes} spent={plan.spent} recallMs={plan.recallMs} due={dueToday} dueNow={due.length}
      done={new Set(todayReviews.map(r=>r.word_id)).size} mastered={mastered} pendingChecks={plan.pendingChecks} focus={plan.focus.size} readyRetries={plan.readyRetries}
      newWords={newWords.length} newToday={Math.min(newWords.length,newSlots)} total={words.length}
      canStart={!!activeRound||!!dailyQueue.length} onStart={startDaily} onImport={openStarter}/>
    {words.length>0&&hasNotebookUpdate&&<section className="supplement-banner"><div><strong>有新的词汇或手写笔记</strong><p>核对后可增量导入，保留复习记录与个人修改。</p></div><button className="secondary" onClick={openStarter}>更新词库与笔记 <Plus size={16}/></button></section>}
   </>}
   {page==='review'&&<><div className="review-page-heading"><PageTitle eyebrow="RECALL, REVEAL, REMEMBER" title="复习" description="先想词义，再翻卡。靠拆词或口诀想对，选「联想想起」。"/></div>
    {quiz?<TimedQuiz questions={quiz} settings={snapshot.settings} record={recordQuiz} onEdit={setQuickEdit} onClose={()=>{stopSpeech();setQuiz(null);}}/>:activeRound&&(!started||localRoundMissing)?<section className="panel review-start">
      <h2>继续上次复习</h2><p>已评分 {completed.size} / {sessionTotal} 词 · 下一张是第 {resumeCursor(activeRound)+1} 张</p>
      {localRoundMissing&&<p>请先导入本轮缺少的词汇。</p>}
      <div className="review-mode-buttons"><button className="primary" disabled={busy||localRoundMissing||cardSync.blocking} onClick={resumeRound}>继续本轮 <ArrowRight size={18}/></button>
      <button className="secondary" disabled={busy||cardSync.blocking} onClick={endRound}>结束本轮</button></div>
    </section>:!started?<section className="panel review-start"><div className="round-icon"><Layers3 size={30}/></div><h2>选择练习方式</h2><div className="daily-review-controls"><label>每日背诵方式 <select value={dailyMode} onChange={e=>setDailyMode(e.target.value==='cards'?'cards':'quiz')}><option value="cards">普通闪卡</option><option value="quiz">计时快测</option></select></label><button className="primary" disabled={!dailyQueue.length||cardSync.blocking} onClick={startDaily}>开始今日背诵 <ArrowRight size={18}/></button></div><p className="daily-session-note">今日闪卡 {formatStudyTime(plan.spent)} / {plan.minutes} 分钟 · 到期错词与旧词穿插复习</p><p>自由练习可选 {practiceCount} 词 · 每轮最多 {snapshot.settings.daily_limit} 词</p>
      <ListDial label="学习范围" lists={lists} unavailableLabel="未入库" value={list} onChange={setList} shortcuts={[{value:'all',label:'所有 List'}]}/>
      <div className="review-mode-buttons"><button className="secondary" disabled={!reviewEligible.length||words.length<4} onClick={beginQuiz}>开始计时快测 <ArrowRight size={17}/></button><button className="secondary" disabled={busy||cardSync.blocking||!reviewEligible.length} onClick={()=>startCards(reviewEligible)}>开始复习</button></div><p className="fine-print">快测自动判定。不到 5 秒答对算快速认出，10 秒未答算超时。</p>{!words.length&&<button className="text-button" onClick={openStarter}>先核对并导入词库</button>}{words.length>0&&!reviewEligible.length&&(list==='all'||lists.includes(+list))&&<p className="muted">当前范围没有到期词，下一次到期后会重新出现。</p>}</section>:!current?<section className="panel review-start"><div className="round-icon"><CheckCheck size={32}/></div><h2>这一轮，完成了。</h2><p>本轮复习 {sessionTotal} 词，所有评分已存到本地。</p><p className="muted">{!plan.remaining?'已达到今日闪卡目标，可休息或继续练习。':plan.readyRetries?('全词库有 '+plan.readyRetries+' 个近期错词可重练。'):plan.nextRetry?'下一批错词可重练时间约在 '+Math.ceil((plan.nextRetry-clock)/60000)+' 分钟后。':'连续多次直接想起，间隔达到 7 天后计为已掌握。'}</p>{isDailyRound(cardRound)&&plan.remaining>0&&dailyQueue.length>0?<button className="primary" disabled={busy||cardSync.blocking} onClick={()=>startCards(dailyQueue,true)}>继续今日背诵 <ArrowRight size={16}/></button>:<button className="primary" onClick={pauseRound}>查看下一轮 <ArrowRight size={16}/></button>}</section>:<div className="study-workspace">
     {isDailyRound(activeRound)&&<div className="daily-session-bar">
       <span>每日背诵</span><progress aria-label="今日闪卡时长" max={plan.minutes*60000} value={plan.spent}/>
       <span>{formatStudyTime(plan.spent)} / {plan.minutes} 分钟</span>
     </div>}
     <div className="study-top"><div className="round-exit-actions"><button className="study-exit" disabled={busy} onClick={pauseRound}><ArrowLeft size={18}/> 暂停本轮</button><button className="study-exit" disabled={busy} onClick={endRound}>结束本轮</button></div><span>第 <strong>{cursor+1}</strong> / {sessionTotal}</span></div><div className="study-progress"><i style={{width:(completed.size/sessionTotal*100)+'%'}}/></div>
     <RecallCard key={current.id} word={current} directPractice={plan.focus.has(current.id)} flipped={flipped} onFlip={toggleCard} onEditMnemonic={()=>setQuickEdit(current)} settings={snapshot.settings}/>
     <div className="study-actions"><div className="card-navigation"><button className="secondary" aria-label="上一个单词" disabled={busy||cursor===0} onClick={()=>moveCard(-1)}><ArrowLeft size={20}/> 上一个</button><span>{completed.has(current.id)?'本轮已评分':'切换不计评分'}</span><button className="secondary" aria-label="下一个单词" disabled={busy||cursor===session.length-1} onClick={()=>moveCard(1)}>下一个 <ArrowRight size={20}/></button></div><div className="rating-area" aria-live="polite">{flipped?<GradeButtons word={current} progress={pFor(current)} disabled={busy||completed.has(current.id)} onGrade={grade}/>:<button className="primary reveal" disabled={busy} onClick={toggleCard}>查看答案 <FlipHorizontal2 size={20}/></button>}</div></div></div>}

   </>}
   {page==='library'&&<><div className="library-page-heading"><PageTitle eyebrow="YOUR PERSONAL WORD COLLECTION" title="我的词库" description={`共 ${words.length} 词 · ${lists.length} 个 List`} action={<button className="primary" onClick={openStarter}><Plus size={17}/> 添加词汇</button>}/></div>
    <section className="panel library-panel"><div className="filter-toolbar"><label className="search-box"><Search size={18}/><input aria-label="搜索英文单词" placeholder="搜索一个英文单词…" value={query} onChange={e=>{setQuery(e.target.value);setLimit(30);}}/></label><select aria-label="按 List 筛选" value={libraryList} onChange={e=>{setList(e.target.value);setLimit(30);}}><option value="all">全部 List</option>{Array.from({length:50},(_,i)=><option key={i} value={i+1}>List {i+1}</option>)}</select><select aria-label="按初始分类筛选" value={level} onChange={e=>setLevel(e.target.value)}><option value="all">初始分类</option><option value="○">○ 陌生词</option><option value="△">△ 模糊词</option>{words.some(word=>initialMark(word)==='练')&&<option value="练">练习词</option>}</select><select className="learning-state-filter" aria-label="按当前状态筛选" value={state} onChange={e=>setState(e.target.value)}><option value="all">当前状态</option>{Object.entries(stateLabel).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></div><div className="table-summary"><span>找到 {filtered.length} 个词汇</span>{(query||libraryList!=='all'||level!=='all'||(!compact&&state!=='all'))&&<button className="text-button" onClick={()=>{setQuery('');setLevel('all');setState('all');setList('all');}}>重置筛选</button>}</div><VocabularyRows words={filtered} onEdit={setEdit}/>{!filtered.length&&<div className="gentle-empty"><BookOpen/><p>{words.length?'这个范围还没有词汇，试试其他筛选。':'词库等待你的第一批词汇。'}</p>{!words.length&&<button className="primary" onClick={openStarter}>核对手写词表</button>}</div>}</section>
   </>}
   {page==='import'&&<><PageTitle eyebrow="GROW YOUR COLLECTION, KEEP YOUR PROGRESS" title="词库不断生长，记录安心保留。" description="新词按稳定 ID 合并。复习记录、个人释义和记忆方法单独保存。"/>
    {!importData&&!restoreData&&<div className="import-options"><section className="panel"><div className="round-icon"><FileCheck2/></div><h3>{content.importTitle}</h3><p>{content.sourceDescription}</p>
      <ListDial label="选择要核对的 List" lists={pendingLists} unavailableLabel="待整理" value={starterList} onChange={setStarterList}/>
      <div className="list-dial-actions">
        {starterList&&<button className="primary" disabled={!pendingLists.includes(+starterList)} onClick={()=>openImport(starterList)}>核对 List {starterList} <ArrowRight size={16}/></button>}
        <button className="secondary" onClick={openStarter}>查看并核对转录 <ArrowRight size={16}/></button>
      </div>
      <button className="text-button" disabled={!(reviewedFile.words as Word[]).length} onClick={()=>{setImportData(parseVocabulary(reviewedFile));setImportName('已审核 Markdown 生成词库');setImportList('all');setAccepted(false);}}>导入已审核基础词库（{reviewedFile.words.length}）</button></section><section className="panel"><div className="round-icon"><Upload/></div><h3>导入 JSON 文件</h3><p>支持词库增量合并、完整备份恢复。上传后先验证和预览，再写入数据库。</p><label className="secondary file-button">选择 JSON 文件<input type="file" accept=".json,application/json" onChange={e=>{void readFile(e.target.files?.[0]);e.target.value='';}}/></label><small className="muted">仅在此设备处理 · 最大 50MB</small></section></div>}
    {importData&&<section className="panel import-preview"><div className="section-title"><div><h3>{importName}</h3><p>确认前不会写入此浏览器的词库；生成内容保留独立审核状态。</p></div><button className="icon-button" aria-label="关闭导入预览" onClick={()=>setImportData(null)}><X/></button></div>
     <div className="list-dial-preview">
       <ListDial label="导入范围" lists={previewLists} unavailableLabel="暂无候选" value={importList} shortcuts={importShortcuts}
         onChange={scope=>{if(scope!==importList){setImportList(scope);setAccepted(false);}}}/>
     </div>
     <div className="preview-toolbar"><Badge>{importWords.length} 词 · {duplicates} 词将合并</Badge><span>○ {importWords.filter(w=>initialMark(w)==='○').length} · △ {importWords.filter(w=>initialMark(w)==='△').length}{importWords.some(w=>initialMark(w)==='练')&&` · 练 ${importWords.filter(w=>initialMark(w)==='练').length}`}</span></div><div className="callout"><FileCheck2 size={18}/><p>{content.reviewNotice}</p></div><SourceReferences lists={[...new Set(importWords.flatMap(w=>w.list_ids))]}/><div className="table-scroll preview-table"><table><thead><tr><th>单词</th><th>List / 标记</th><th>核心义候选</th><th>核对备注</th></tr></thead><tbody>{importWords.map(w=><tr key={w.id}><td><strong>{w.word}</strong></td><td>{w.list_ids.join(', ')} · {initialMark(w)}</td><td>{w.meaning.join('；')}</td><td className="muted">{w.notes||'—'}</td></tr>)}</tbody></table></div><label className="confirm-check"><input type="checkbox" disabled={!importWords.length} checked={accepted} onChange={e=>setAccepted(e.target.checked)}/>{content.confirmationLabel}</label><div className="action-row"><button className="primary" disabled={busy||!accepted||!importWords.length} onClick={doImport}><Check size={17}/> 确认导入 {importWords.length} 词</button><button className="secondary" onClick={()=>setImportData(null)}>取消</button></div></section>}
    {restoreData&&<section className="panel import-preview"><h3>恢复完整备份</h3><p>{importName} · 备份时间 {new Date(restoreData.exported_at).toLocaleString('zh-CN')}</p><div className="restore-summary"><Badge>{restoreData.words.length} 词汇</Badge><Badge>{restoreData.reviews.length} 条复习历史</Badge><Badge>{restoreData.overrides.length} 条个人修改</Badge></div><div className="callout"><ShieldCheck/><p>恢复会替换此设备的当前词库、学习记录和设置。执行时会先自动下载当前完整备份，请保存该文件。</p></div><label className="confirm-check"><input type="checkbox" checked={accepted} onChange={e=>setAccepted(e.target.checked)}/>我确认用这份备份替换当前数据。</label><div className="action-row"><button className="primary" disabled={busy||!accepted} onClick={()=>run(async()=>{download(`lexicon-before-restore-${Date.now()}.json`,JSON.stringify(await repo.backup(),null,2));await repo.restore(restoreData);setRestoreData(null);pauseRound();},'备份恢复完成，词库、复习历史和个人修改已恢复。')}>备份当前数据并恢复</button><button className="secondary" onClick={()=>setRestoreData(null)}>取消</button></div></section>}
    <section className="panel backup-panel"><div className="section-title"><div><h3>给积累留一份备份</h3><p>换设备、换浏览器时，用完整 JSON 迁移。</p></div><ShieldCheck size={23}/></div><div className="backup-actions"><button onClick={exportBackup} disabled={busy}><Download/><strong>完整 JSON 备份</strong><span>词库 + 个人修改 + 全部复习历史 + 设置</span><ArrowDownToLine size={17}/></button><button onClick={()=>download(`lexicon-vocabulary-${today}.csv`,csv(words),'text/csv;charset=utf-8')}><BookOpen/><strong>CSV 词库</strong><span>方便查阅、整理，不包含学习历史</span><ArrowDownToLine size={17}/></button><button onClick={()=>download(`lexicon-vocabulary-${today}.json`,JSON.stringify({format:'ielts-lexicon-vocabulary',schema_version:1,words},null,2))}><Database/><strong>JSON 词库</strong><span>含当前个人记忆法，可增量合并</span><ArrowDownToLine size={17}/></button></div></section><div className="workflow-note"><h3>下一批词汇怎么来？</h3><p>将笔记整理为 Markdown → 核对待审核词条 → 核对原图与内容 → 运行 <code>npm run build:data</code> → 在这里导入 JSON。日常背词无需 OCR、API 或云数据库。</p></div>
   </>}
   {page==='settings'&&<StudySettings settings={snapshot.settings} busy={busy} offlineReady={offlineReady}
     save={patch=>void run(()=>repo.saveSettings({...snapshot.settings,...patch}))}
     persist={()=>void run(async()=>{const granted=await navigator.storage?.persist?.();setToast(granted?'已获得持久存储许可':'浏览器未授予持久存储，请定期导出完整备份。');})}/>}
  </main></div>
  {toast&&<div className="toast" role="status"><Check size={17}/>{toast}<button className="icon-button" aria-label="关闭提示" onClick={()=>setToast('')}><X size={15}/></button></div>}
  {quickEdit&&<MnemonicEditor word={quickEdit} busy={busy} onClose={()=>setQuickEdit(null)} onSave={value=>run(async()=>{await repo.saveOverride(value,{mnemonicsOnly:true,originalMnemonics:quickEdit.mnemonics});setQuickEdit(null);},'联想已保存。')}/>}
  {edit&&<Editor word={edit} busy={busy} onClose={()=>setEdit(null)} onSave={value=>run(async()=>{await repo.saveOverride(value,{originalMnemonics:edit.mnemonics});setEdit(null);},'个人释义与记忆方法已保存，后续基础词库更新不会覆盖。')}/>}
 </div>;
}
function PageTitle({eyebrow,title,description,action}:{eyebrow:string;title:string;description:string;action?:ReactNode}) {return <div className="page-heading inner-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action}</div>;}

function Editor({word,onClose,onSave,busy}:{word:Word;onClose:()=>void;onSave:(o:Override)=>Promise<void>;busy:boolean}) {
 const [meaning,setMeaning]=useState(word.meaning.join('\n')),[example,setExample]=useState(word.example),[exampleZh,setExampleZh]=useState(word.example_zh),[collocations,setCollocations]=useState(word.collocations.join('\n')),[mnemonics,setMnemonics]=useState<Mnemonic[]>(structuredClone(word.mnemonics)),[error,setError]=useState('');
 const ref=useRef<HTMLDivElement>(null);const previousFocus=useRef(document.activeElement as HTMLElement);
 useEffect(()=>{const old=document.body.style.overflow;document.body.style.overflow='hidden';ref.current?.focus();return()=>{document.body.style.overflow=old;previousFocus.current?.focus();};},[]);
 function patch(id:string,changes:Partial<Mnemonic>){setMnemonics(ms=>ms.map(m=>m.id===id?{...m,...changes,source:'user'}:m));}
 function add(){setMnemonics(ms=>[...ms,{id:crypto.randomUUID(),type:'association',title:'我的记忆线索',content:'',source:'user',status:'reviewed',preferred:ms.length===0}]);}
 function save(){const meanings=meaning.split('\n').map(x=>x.trim()).filter(Boolean);if(!meanings.length)return setError('请至少填写一个中文义项');if(mnemonics.some(m=>!m.content.trim()))return setError('记忆内容不能为空，请填写或删除空白候选');if(mnemonics.some(incompleteMnemonicDetails))return setError('请补全词块和关联词的英文与含义。');setError('');void onSave({word_id:word.id,meaning:meanings,example,example_zh:exampleZh,collocations:collocations.split('\n').map(x=>x.trim()).filter(Boolean),mnemonics,updated_at:Date.now()});}
 return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)onClose();}}><div className="editor" role="dialog" aria-modal="true" aria-labelledby="editor-title" tabIndex={-1} ref={ref} onKeyDown={e=>{if(e.key==='Escape'&&!busy)onClose();if(e.key==='Tab'){const nodes=ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input,textarea,select,[tabindex="0"]');if(!nodes?.length)return;const first=nodes[0],last=nodes[nodes.length-1];if(e.shiftKey&&(document.activeElement===first||document.activeElement===ref.current)){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}}}><div className="editor-header"><div><div className="eyebrow">YOUR OWN MEMORY</div><h2 id="editor-title">{word.word}</h2></div><button className="icon-button" disabled={busy} aria-label="关闭编辑" onClick={onClose}><X/></button></div><div className="editor-body"><p className="muted">个人修改独立存储，导入基础词库时始终优先保留。</p><label>中文义项 <small>每行一个，可按词性书写</small><textarea value={meaning} onChange={e=>setMeaning(e.target.value)} rows={3}/></label><label>常见搭配 <small>每行一个</small><textarea value={collocations} onChange={e=>setCollocations(e.target.value)} rows={2}/></label><div className="editor-two"><label>英文例句<textarea value={example} onChange={e=>setExample(e.target.value)} rows={3}/></label><label>例句中文<textarea value={exampleZh} onChange={e=>setExampleZh(e.target.value)} rows={3}/></label></div><div className="section-title"><h3>记忆方法</h3><button className="text-button" onClick={add}><Plus size={15}/> 添加一条</button></div>{mnemonics.map(m=><div className="mnemonic-editor" key={m.id}><div className="mnemonic-editor-top"><select aria-label="记忆类型" value={m.type} onChange={e=>patch(m.id,{type:e.target.value as MnemonicType})}>{Object.entries(mnemonicLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select><label className="radio-label"><input type="radio" name="preferred" checked={m.preferred} onChange={()=>setMnemonics(ms=>ms.map(x=>({...x,preferred:x.id===m.id})))}/>首选</label><button className="icon-button" aria-label={`删除 ${m.title}`} onClick={()=>setMnemonics(ms=>{const next=ms.filter(x=>x.id!==m.id);return next.some(x=>x.preferred)?next:next.map((x,i)=>({...x,preferred:i===0}));})}><X size={17}/></button></div><label>标题<input value={m.title} onChange={e=>patch(m.id,{title:e.target.value})}/></label><label>记忆内容<textarea rows={3} value={m.content} onChange={e=>patch(m.id,{content:e.target.value})}/></label><details className="mnemonic-fields" open={!!(m.cue||m.segments?.length||m.related?.length)}><summary>口诀、词块和关联词</summary><MnemonicFields details={m} onChange={value=>patch(m.id,value)}/></details>{['etymology','morphology'].includes(m.type)&&<><label>核验来源 / 备注<input placeholder="词典、参考链接或核验说明" value={m.reference??''} onChange={e=>patch(m.id,{reference:e.target.value})}/></label></>}<label className="confirm-check"><input type="checkbox" checked={m.status==='reviewed'} onChange={e=>patch(m.id,{status:e.target.checked?'reviewed':'needs_review'})}/>我已核验这条记忆内容</label>{['etymology','morphology'].includes(m.type)&&<small className="muted">真实词源需可靠依据。拼写或读音联想请选择“谐音联想 / 自由联想”。</small>}</div>)}{error&&<p role="alert" className="error-text">{error}</p>}</div><div className="editor-footer"><button className="secondary" disabled={busy} onClick={onClose}>取消</button><button className="primary" disabled={busy} onClick={save}><Check size={17}/> 保存个人修改</button></div></div></div>;
}
