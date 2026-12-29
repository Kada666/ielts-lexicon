import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';
import { ChevronUp, Pencil, Sparkles } from 'lucide-react';
import type { Mnemonic, Settings, Word } from '../types';
import { mnemonicLabels } from '../types';
import Pronunciation from './Pronunciation';
function MemoryText({note}:{note:Mnemonic}){
 const structured=!!(note.cue||note.segments?.length||note.related?.length);
 return <>
  <div className="mnemonic-heading"><span>{mnemonicLabels[note.type]}</span>{note.id.startsWith('pdf_note_')&&<span className="memory-source">手写笔记</span>}{note.status==='needs_review'&&<span className="cue-review">候选</span>}</div>
  {!!note.segments?.length&&<>
   <div className="memory-label">词块拆解</div>
   <div className="segments">{note.segments.map((segment,i)=><div key={i}><strong lang="en">{segment.part}</strong><span>{segment.meaning}</span>{segment.cue&&<span className="segment-cue">谐音提示 · {segment.cue}</span>}</div>)}</div>
  </>}
  {note.cue&&<div className="memory-quote"><span className="memory-label">{note.type==='phonetic'?'谐音口诀':note.type==='onomatopoeia'?'声音提示':'联想口诀'}</span><strong>{note.cue}</strong></div>}
  {structured&&<div className="memory-label">记忆链</div>}
  <p className="memory-content">{note.content}</p>
  {!!note.related?.length&&<>
   <div className="memory-label">关联词</div>
   <ul className="memory-related">{note.related.map((item,i)=><li key={i}><strong lang="en">{item.term}</strong><span>{item.meaning}</span></li>)}</ul>
  </>}
  {note.id.startsWith('pdf_note_')&&note.reference&&<small className="memory-hold-hint">{note.reference}</small>}
 </>;
}
function MemoryCue({mnemonic,alternatives,onEdit}:{mnemonic?:Mnemonic;alternatives:Mnemonic[];onEdit:()=>void}){
 const hold=useRef<ReturnType<typeof setTimeout>|null>(null),start=useRef({x:0,y:0});
 const cancel=()=>{if(hold.current)clearTimeout(hold.current);hold.current=null;};
 useEffect(()=>cancel,[]);
 function down(e:PointerEvent<HTMLElement>){
  if(e.button!==0||(e.target as HTMLElement).closest('button,details'))return;
  cancel();start.current={x:e.clientX,y:e.clientY};hold.current=setTimeout(()=>{hold.current=null;onEdit();},550);
 }
 return <section className="mnemonic quick-memory" aria-label="联想记忆" onPointerDown={down} onPointerMove={e=>{if(Math.hypot(e.clientX-start.current.x,e.clientY-start.current.y)>12)cancel();}} onPointerUp={cancel} onPointerCancel={cancel} onPointerLeave={cancel} onContextMenu={e=>e.preventDefault()}>
  <div className="memory-cue-toolbar"><span><Sparkles size={17}/> 联想</span><button type="button" className="memory-edit-button" onClick={onEdit} aria-label="快速编辑联想"><Pencil size={17}/> 编辑</button></div>
  {mnemonic?<MemoryText note={mnemonic}/>:<p>写一个属于你的小故事，让这个词留下来。</p>}
  {!!alternatives.length&&<details className="memory-alternatives"><summary>其他记忆线索</summary>{alternatives.map(note=><div key={note.id}><MemoryText note={note}/></div>)}</details>}
  <span className="memory-hold-hint">长按这里，快速修改联想</span>
 </section>;
}
export default function RecallCard({word,flipped,onFlip,onEditMnemonic,settings,directPractice}:{word:Word;directPractice?:boolean;flipped:boolean;onFlip?:()=>void;onEditMnemonic:()=>void;settings:Settings}){
 const preferred=word.mnemonics.find(m=>m.preferred)??word.mnemonics[0];
 function flipFromCard(event: MouseEvent<HTMLElement>) {
  if (!onFlip || !(event.target instanceof Element)) return;
  if (event.target.closest('button, a, input, textarea, select, details, .quick-memory')) return;
  if (window.getSelection()?.isCollapsed === false) return;
  onFlip();
 }
 return <article className={`flashcard recall-card ${flipped?'back':''}${onFlip?' can-flip':''}`} aria-label={`${word.word} 词汇卡片`} onClick={onFlip?flipFromCard:undefined}>
  <div className={flipped?'card-answer':'card-front'}>
   <div className="answer-word"><h2>{word.word}</h2></div>
   <Pronunciation word={word.word} phonetic={word.phonetic} showPhonetic={settings.phonetic}/>
   {flipped&&<>
    <div className="core-meaning"><span className="mini-label">意思</span><p>{word.meaning.join('；')}</p></div>
    {settings.mnemonics&&<MemoryCue key={word.id} mnemonic={preferred} alternatives={word.mnemonics.filter(note=>note.id!==preferred?.id)} onEdit={onEditMnemonic}/>}
   </>}
   {onFlip&&<button type="button" className={flipped?'card-collapse':'card-recall-prompt'}
    aria-label={flipped?'收起答案':`翻转 ${word.word} 查看答案`} aria-expanded={flipped} onClick={onFlip}>
    {flipped?<><ChevronUp size={19}/> 轻点卡片收起</>:<><span>{directPractice?'先试着直接想词义，再用联想核对。':'先想一想，这个词是什么意思？'}</span><strong>轻点翻开</strong></>}
   </button>}
  </div>
 </article>;
}
