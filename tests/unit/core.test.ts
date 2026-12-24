import { beforeEach, describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import { openDB, deleteDB } from 'idb';
import { Repository, connect, effectiveWords } from '../../src/db/database';
import { ALGORITHM, DAY, freshProgress, recallAt, schedule } from '../../src/review/scheduler';
import { mergeWords, parseBackup, parseVocabulary, stableId } from '../../src/utils/validation';
import { defaults, type Word } from '../../src/types';
import candidate from '../../data/vocabulary.pending.json';
import { convertMarkdown } from '../../scripts/build-vocabulary.mjs';
import { readdirSync, readFileSync } from 'node:fs';
const words=parseVocabulary(candidate).words;
const notebooks=readdirSync('data/notes').filter(name=>/^list_\d{2}\.md$/.test(name))
 .map(name=>({list:Number(name.slice(5,7)),markdown:readFileSync(`data/notes/${name}`,'utf8')}));
const word=words.find(w=>w.word==='delve')!;
const name='lexicon-unit'; const repo=new Repository(name);
beforeEach(async()=>{await deleteDB(name);});
describe('图片转录与 Markdown',()=>{
 it('保留初始 List 1/2 共49词及29/20分类；额外 List 来源独立',()=>{
  const initial=words.filter(w=>w.list_ids.some(n=>n===1||n===2));
  expect(initial).toHaveLength(49);expect(initial.filter(w=>w.initial_level==='unknown')).toHaveLength(29);expect(initial.filter(w=>w.initial_level==='uncertain')).toHaveLength(20);
  expect(words.filter(w=>w.list_ids.includes(3))).toHaveLength(43);expect(words.filter(w=>w.list_ids.includes(4))).toHaveLength(47);
  expect(words.find(w=>w.word==='pirate')?.origins[0]).toMatchObject({list:4,symbol:'○',raw:'pricate'});
  const list4=words.filter(w=>w.list_ids.includes(4));
  expect(list4.filter(w=>w.origins.some(o=>o.list===4&&o.symbol==='○'))).toHaveLength(28);
  expect(list4.find(w=>w.word==='anthropologist')?.initial_level).toBe('unknown');
  expect(words.some(w=>w.word==='pricate')).toBe(false);
  const notes=words.filter(w=>w.list_ids.some(list=>list<=4)).flatMap(w=>w.mnemonics.filter(m=>m.id.startsWith('pdf_note_')));
  expect(notes).toHaveLength(91);expect(notes.every(m=>m.source==='user'&&m.preferred&&/List[1-4]\.pdf/.test(m.reference??''))).toBe(true);
  expect(notes.every(m=>m.revision===2)).toBe(true);
  expect(words.every(w=>w.mnemonics.every(m=>m.status==='needs_review'))).toBe(true);
 });
 it('转换幂等、待审核不进入正式 JSON、仅明确审核词条进入正式词库',()=>{
  const text=readFileSync('data/vocabulary_master.md','utf8');const result=convertMarkdown(text,notebooks);
  expect(result.words).toHaveLength(0);expect(result.pending).toEqual(words);
  expect(convertMarkdown(text.replace(/\r?\n/g,'\r\n'),notebooks.map(n=>({...n,markdown:n.markdown.replace(/\r?\n/g,'\r\n')})))).toEqual(result);
  const changed=text.replace('| 深入探究；挖掘 |  | needs_review | needs_review |','| 深入探究；挖掘 |  | reviewed | needs_review |');
  expect(convertMarkdown(changed,notebooks).words.map(w=>w.word)).toEqual(['delve']);
  const astrology=result.pending.find(w=>w.word==='astrology')!.mnemonics[0];
  expect(astrology.segments?.[0]).toEqual({part:'astro-',meaning:'星星、天体（star）',cue:'控制住你的一切'});
  expect(astrology.related?.map(r=>r.term)).toEqual(['astronaut','astronomy']);
  expect(result.pending.find(w=>w.word==='flap')!.mnemonics[0].cue).toBe('飞着扑过来');
 });
 it('拒绝分组冲突、缺列和无效 List',()=>{
  const text=readFileSync('data/vocabulary_master.md','utf8');
  expect(()=>convertMarkdown(text.replace('| 1 | delve | unknown | ○','| 1 | delve | unknown | △'))).toThrow();
  expect(()=>convertMarkdown(text.replace('| 1 | delve','| 51 | delve'))).toThrow();
 });
 it('List3/4 共90词补全例句、译文、音标与词性，专用导入文件与主库一致',()=>{
  const additions=words.filter(w=>w.list_ids.some(n=>n===3||n===4));
  expect(additions).toHaveLength(90);
  expect(additions.every(w=>w.phonetic&&w.part_of_speech.length&&w.example&&w.example_zh&&w.mnemonics.length)).toBe(true);
  const supplement=parseVocabulary(JSON.parse(readFileSync('data/vocabulary.list_03_04.json','utf8')));
  expect(supplement.words).toEqual(additions);
  expect(additions.every(w=>w.content_status==='needs_review')).toBe(true);
 });
 it('List 5 的续列归入陌生词，总计 27 个陌生词和 18 个模糊词',()=>{
  const list5=words.filter(w=>w.list_ids.includes(5));
  expect(list5).toHaveLength(45);
  expect(['○','△','练'].map(symbol=>list5.filter(w=>w.origins.some(o=>o.list===5&&o.symbol===symbol)).length)).toEqual([27,18,0]);
  expect(list5.flatMap(w=>w.mnemonics)).toHaveLength(27);
  expect(list5.find(w=>w.word==='compliment')?.mnemonics[0]).toMatchObject({
   source:'user', reference:'手写笔记 List5.pdf · 第 7 页',
   related:[{term:'complement',meaning:'补充、使完善'},{term:'complete',meaning:'完整的、彻底的；完成'}]
  });
  expect(list5.find(w=>w.word==='intern')?.mnemonics[0].related?.[0].term).toBe('internship');
  expect(words.find(w=>w.word==='internship')?.list_ids).toEqual([3]);
  expect(parseVocabulary(JSON.parse(readFileSync('data/vocabulary.list_05.json','utf8'))).words).toEqual(list5);
 });
 it('List 6 保留总表的 37 个词形、分类及 19 条手写联想',()=>{
  const list6=words.filter(w=>w.list_ids.includes(6));
  expect(list6).toHaveLength(37);
  expect(list6.filter(w=>w.initial_level==='unknown')).toHaveLength(19);
  expect(list6.flatMap(w=>w.mnemonics)).toHaveLength(19);
  expect(list6.filter(w=>['corrode','soluble','turret','statistic','statistics','coordinator','coordinate'].includes(w.word))).toHaveLength(7);
  expect(list6.find(w=>w.word==='dormancy')?.mnemonics[0]).toMatchObject({
   source:'user', reference:'手写笔记 List6.pdf · 第 2 页',
   related:[{term:'dormant',meaning:'暂不活跃的、休眠的'},{term:'latent',meaning:'潜在的、尚未显现的'}],
  });
  expect(parseVocabulary(JSON.parse(readFileSync('data/vocabulary.list_06.json','utf8'))).words).toEqual(list6);
 });
 it('List 7 保留续列分类，并把香味与打碎的联想存为记忆笔记',()=>{
  const list7=words.filter(w=>w.list_ids.includes(7));
  expect(list7).toHaveLength(43);
  expect(list7.filter(w=>w.initial_level==='unknown')).toHaveLength(27);
  expect(list7.filter(w=>w.notes.includes('「续」')).map(w=>[w.word,w.origins[0].symbol])).toEqual(
   ['refresher','blaze','unyielding','vernacular','deputy','fragrance'].map(word=>[word,'○'])
  );
  expect(list7.flatMap(w=>w.mnemonics)).toHaveLength(27);
  expect(list7.find(w=>w.word==='fragrance')?.mnemonics[0]).toMatchObject({
   type:'association', reference:'手写笔记 List7.pdf · 第 7 页',
  });
  expect(parseVocabulary(JSON.parse(readFileSync('data/vocabulary.list_07.json','utf8'))).words).toEqual(list7);
 });
 it('List 8 保留 25 个陌生词的笔记及 13 个模糊词',()=>{
  const list8=words.filter(w=>w.list_ids.includes(8));
  const unfamiliar=list8.filter(w=>w.initial_level==='unknown');
  expect(list8).toHaveLength(38);
  expect(unfamiliar).toHaveLength(25);
  expect(unfamiliar.every(w=>w.mnemonics.length===1)).toBe(true);
  expect(list8.find(w=>w.word==='provided')?.mnemonics[0].related?.map(note=>note.term)).toEqual([
   'as long as',
   'Students can use the laboratory provided that they follow the safety rules.',
   'The university provided students with accommodation.',
  ]);
  expect(parseVocabulary(JSON.parse(readFileSync('data/vocabulary.list_08.json','utf8'))).words).toEqual(list8);
 });
 it('List 9 保留 27 个陌生词的笔记、19 个模糊词及原始拼写',()=>{
  const list9=words.filter(w=>w.list_ids.includes(9));
  const unfamiliar=list9.filter(w=>w.initial_level==='unknown');
  const uncertain=list9.filter(w=>w.initial_level==='uncertain');
  expect(list9).toHaveLength(46);
  expect(unfamiliar).toHaveLength(27);
  expect(uncertain).toHaveLength(19);
  expect(unfamiliar.every(w=>w.origins[0].symbol==='○'&&w.mnemonics.length===1&&w.mnemonics[0].status==='needs_review')).toBe(true);
  expect(uncertain.every(w=>w.origins[0].symbol==='△'&&w.mnemonics.length===0)).toBe(true);
  expect(list9.find(w=>w.word==='practically')?.origins[0]).toMatchObject({list:9,symbol:'△',raw:'pratically'});
  expect(list9.find(w=>w.word==='vessel')?.mnemonics[0].related?.map(note=>note.term)).toEqual([
   'cargo vessel','glass vessel','blood vessel','cardiovascular',
  ]);
  expect(parseVocabulary(JSON.parse(readFileSync('data/vocabulary.list_09.json','utf8'))).words).toEqual(list9);
 });
 it('List 10 保留 22 个陌生词的笔记、20 个模糊词及原始拼写',()=>{
  const list10=words.filter(w=>w.list_ids.includes(10));
  const unfamiliar=list10.filter(w=>w.initial_level==='unknown');
  const uncertain=list10.filter(w=>w.initial_level==='uncertain');
  expect(list10).toHaveLength(42);
  expect(unfamiliar).toHaveLength(22);
  expect(uncertain).toHaveLength(20);
  expect(unfamiliar.every(w=>w.origins[0].symbol==='○'&&w.mnemonics.length===1&&w.mnemonics[0].status==='needs_review')).toBe(true);
  expect(uncertain.every(w=>w.origins[0].symbol==='△'&&w.mnemonics.length===0)).toBe(true);
  expect(list10.find(w=>w.word==='conversation')?.origins[0]).toMatchObject({list:10,symbol:'△',raw:'conversetion'});
  expect(list10.find(w=>w.word==='dividend')?.meaning).toEqual(['股息','红利','被除数']);
  expect(parseVocabulary(JSON.parse(readFileSync('data/vocabulary.list_10.json','utf8'))).words).toEqual(list10);
 });
 it('List 11 保留原始分类、手写联想和原词形',()=>{
  const list11=words.filter(w=>w.list_ids.includes(11));
  expect(list11).toHaveLength(36);
  const unfamiliar=list11.filter(w=>w.origins.some(o=>o.list===11&&o.symbol==='○'));
  expect(unfamiliar).toHaveLength(22);
  expect(unfamiliar.every(w=>w.mnemonics.length===1&&w.mnemonics[0].status==='needs_review')).toBe(true);
  expect(list11.filter(w=>w.origins.some(o=>o.list===11&&o.symbol==='△'))).toHaveLength(14);
  expect(list11.find(w=>w.word==='specialty')?.origins[0]).toMatchObject({list:11,symbol:'△',raw:'specialty'});
  expect(list11.find(w=>w.word==='slat')?.mnemonics[0]).toMatchObject({type:'association',cue:'slat 借 flat；slate 借 plate'});
  expect(parseVocabulary(JSON.parse(readFileSync('data/vocabulary.list_11.json','utf8'))).words).toEqual(list11);
 });
 it('List 12 保留 ○／△ 分类、手写记忆法和待核对状态',()=>{
  const list12=words.filter(w=>w.list_ids.includes(12));
  const unfamiliar=list12.filter(w=>w.origins[0].symbol==='○');
  const uncertain=list12.filter(w=>w.origins[0].symbol==='△');
  expect(list12).toHaveLength(43);
  expect(unfamiliar).toHaveLength(27);
  expect(uncertain).toHaveLength(16);
  expect(list12.every(w=>w.list_ids.length===1&&w.transcription_status==='needs_review')).toBe(true);
  expect(unfamiliar.every(w=>w.mnemonics.length===1&&w.mnemonics[0].status==='needs_review')).toBe(true);
  expect(list12.find(w=>w.word==='asthma')?.mnemonics[0]).toMatchObject({type:'phonetic',cue:'唉，要死了，快喊妈'});
  expect(list12.find(w=>w.word==='currency')?.mnemonics[0].related?.map(w=>w.term)).toContain('gain currency');
  expect(parseVocabulary(JSON.parse(readFileSync('data/vocabulary.list_12.json','utf8'))).words).toEqual(list12);
 });
 it('List 13 保留原始词形、○／△ 分类及手写联想',()=>{
  const list13=words.filter(w=>w.list_ids.includes(13));
  const unfamiliar=list13.filter(w=>w.origins[0].symbol==='○');
  expect(list13).toHaveLength(50);
  expect(unfamiliar).toHaveLength(29);
  expect(list13.filter(w=>w.origins[0].symbol==='△')).toHaveLength(21);
  expect(list13.every(w=>w.list_ids.length===1&&w.transcription_status==='needs_review')).toBe(true);
  expect(unfamiliar.every(w=>w.mnemonics.length===1&&w.mnemonics[0].status==='needs_review')).toBe(true);
  expect(list13.find(w=>w.word==='sophisticate')?.origins[0]).toMatchObject({raw:'sophisticate',symbol:'△'});
  expect(list13.find(w=>w.word==='given')?.mnemonics[0].related?.map(w=>w.term)).toContain('given that resources are limited');
  expect(parseVocabulary(JSON.parse(readFileSync('data/vocabulary.list_13.json','utf8'))).words).toEqual(list13);
 });
 it('List 14 保留原始词形、○／△ 分类、手写联想及例句',()=>{
  const list14=words.filter(w=>w.list_ids.includes(14));
  const unfamiliar=list14.filter(w=>w.origins[0].symbol==='○');
  expect(list14).toHaveLength(42);
  expect(unfamiliar).toHaveLength(25);
  expect(list14.filter(w=>w.origins[0].symbol==='△')).toHaveLength(17);
  expect(list14.every(w=>w.list_ids.length===1&&w.transcription_status==='needs_review')).toBe(true);
  expect(unfamiliar.every(w=>w.mnemonics.length===1&&w.mnemonics[0].status==='needs_review')).toBe(true);
  expect(list14.find(w=>w.word==='familiarise')?.origins[0]).toMatchObject({raw:'familiarise',symbol:'△'});
  expect(list14.find(w=>w.word==='refusal')?.mnemonics[0].related?.map(w=>w.term)).toContain('withdraw → withdrawal');
  expect(list14.find(w=>w.word==='topsoil')?.example).toContain('deplete nutrients in the topsoil');
  expect(parseVocabulary(JSON.parse(readFileSync('data/vocabulary.list_14.json','utf8'))).words).toEqual(list14);
 });
 it('List 15 的 ○ 词沿用手写释义，△ 词保留补写候选',()=>{
  const list15=words.filter(w=>w.list_ids.includes(15));
  const unfamiliar=list15.filter(w=>w.origins[0].symbol==='○');
  expect(list15).toHaveLength(46);
  expect(unfamiliar).toHaveLength(25);
  expect(list15.filter(w=>w.origins[0].symbol==='△')).toHaveLength(21);
  expect(list15.every(w=>w.content_status==='needs_review')).toBe(true);
  expect(unfamiliar.every(w=>w.mnemonics.length===1&&w.mnemonics[0].status==='needs_review')).toBe(true);
  expect(list15.find(w=>w.word==='flip')?.meaning).toEqual(['翻转']);
  expect(list15.find(w=>w.word==='provision')?.meaning).toEqual(['提供','供应']);
  expect(list15.find(w=>w.word==='mansion')?.meaning).toEqual(['豪宅','大 house']);
  expect(list15.find(w=>w.word==='bent')?.meaning).toEqual(['弯曲的','下定决心的','爱好','天赋']);
  expect(list15.find(w=>w.word==='defence')).toMatchObject({initial_level:'uncertain',meaning:['防御','辩护','国防']});
  expect(parseVocabulary(JSON.parse(readFileSync('data/vocabulary.list_15.json','utf8'))).words).toEqual(list15);
 });
 it('List 16 保留手写释义、助记和待核对原始拼写',()=>{
  const list16=words.filter(w=>w.list_ids.includes(16));
  const unfamiliar=list16.filter(w=>w.origins[0].symbol==='○');
  expect(list16).toHaveLength(39);
  expect(unfamiliar).toHaveLength(17);
  expect(list16.filter(w=>w.origins[0].symbol==='△')).toHaveLength(22);
  expect(list16.every(w=>w.list_ids.length===(w.word==='germ'?2:1)&&w.content_status==='needs_review')).toBe(true);
  expect(unfamiliar.every(w=>w.mnemonics.length===1&&w.mnemonics[0].status==='needs_review')).toBe(true);
  expect(list16.find(w=>w.word==='catastrophe')?.meaning).toEqual(['灾难']);
  expect(list16.find(w=>w.word==='filter')?.meaning).toEqual(['过滤','筛选','滤镜']);
  expect(list16.find(w=>w.word==='twofold')?.meaning).toEqual(['双重的','两倍地（的）']);
  expect(list16.find(w=>w.word==='institute')).toMatchObject({transcription_status:'needs_review',origins:[{raw:'institude',symbol:'△'}]});
  expect(parseVocabulary(JSON.parse(readFileSync('data/vocabulary.list_16.json','utf8'))).words).toEqual(list16);
 });
 it('List 17 保留手写释义、助记和粒子词形核对备注',()=>{
  const list17=words.filter(w=>w.list_ids.includes(17));
  const unfamiliar=list17.filter(w=>w.origins[0].symbol==='○');
  expect(list17).toHaveLength(36);
  expect(unfamiliar).toHaveLength(24);
  expect(list17.filter(w=>w.origins[0].symbol==='△')).toHaveLength(12);
  expect(list17.every(w=>w.list_ids.length===1&&w.content_status==='needs_review')).toBe(true);
  expect(unfamiliar.every(w=>w.mnemonics.length===1&&w.mnemonics[0].status==='needs_review')).toBe(true);
  expect(list17.find(w=>w.word==='wax')?.meaning).toEqual(['逐渐增大（强）','蜡']);
  expect(list17.find(w=>w.word==='detract')?.meaning).toEqual(['拉低','使大打折扣']);
  expect(list17.find(w=>w.word==='seal')?.meaning).toEqual(['密封','印章','海豹']);
  expect(list17.find(w=>w.word==='particle')).toMatchObject({meaning:['微粒','颗粒'],origins:[{raw:'particle',symbol:'○'}],notes:expect.stringContaining('partical')});
  expect(parseVocabulary(JSON.parse(readFileSync('data/vocabulary.list_17.json','utf8'))).words).toEqual(list17);
 });
 it('List 18 保留手写释义和联想，沿用 succession 词条 ID 合并来源',()=>{
  const list18=words.filter(w=>w.list_ids.includes(18));
  const unfamiliar=list18.filter(w=>w.origins.some(origin=>origin.list===18&&origin.symbol==='○'));
  expect(list18).toHaveLength(51);
  expect(unfamiliar).toHaveLength(29);
  expect(unfamiliar.every(w=>w.mnemonics.length===1&&w.mnemonics[0].status==='needs_review')).toBe(true);
  expect(list18.find(w=>w.word==='plummet')?.meaning).toEqual(['暴跌','骤降']);
  expect(list18.find(w=>w.word==='dock')?.meaning).toEqual(['停靠','码头','扩展坞']);
  expect(list18.find(w=>w.word==='constitute')).toMatchObject({origins:[{list:18,raw:'constitude',symbol:'△'}],transcription_status:'needs_review'});
  expect(list18.find(w=>w.word==='glamour')).toMatchObject({origins:[{list:18,raw:'glamor',symbol:'○'}]});
  expect(words.filter(w=>w.id==='word_succession')).toEqual([expect.objectContaining({
   list_ids:[15,18],meaning:['一连串','连续','继承','接任'],
   origins:[expect.objectContaining({list:15,symbol:'△'}),expect.objectContaining({list:18,symbol:'△'})],
  })]);
  expect(parseVocabulary(JSON.parse(readFileSync('data/vocabulary.list_18.json','utf8'))).words).toEqual(list18);
 });
 it('List 19 保留手写释义、页码和罕见词原拼写',()=>{
  const list19=words.filter(w=>w.list_ids.includes(19));
  const unfamiliar=list19.filter(w=>w.origins.some(origin=>origin.list===19&&origin.symbol==='○'));
  expect(list19).toHaveLength(46);
  expect(unfamiliar).toHaveLength(28);
  expect(list19.filter(w=>w.origins.some(origin=>origin.list===19&&origin.symbol==='△'))).toHaveLength(18);
  expect(unfamiliar.every(w=>w.mnemonics.length===1&&w.mnemonics[0].source==='user'
   &&w.mnemonics[0].status==='needs_review'&&/List19\.pdf · 第 (?:[2-9]|10) 页/.test(w.mnemonics[0].reference??''))).toBe(true);
  expect(list19.find(w=>w.word==='shatter')).toMatchObject({meaning:['粉碎','使希望破灭'],mnemonics:[{cue:'杀了它'}]});
  expect(list19.find(w=>w.word==='encase')).toMatchObject({meaning:['封装','包裹'],origins:[{list:19,symbol:'○'}]});
  expect(list19.find(w=>w.word==='unbiased')).toMatchObject({meaning:['没偏见的','公正的'],origins:[{list:19,symbol:'○'}]});
  expect(list19.find(w=>w.word==='limitate')).toMatchObject({notes:expect.stringContaining('教材原词请核对'),
   origins:[{list:19,raw:'limitate',symbol:'△'}],transcription_status:'needs_review'});
  expect(parseVocabulary(JSON.parse(readFileSync('data/vocabulary.list_19.json','utf8'))).words).toEqual(list19);
 });
 it('List 20 按首页分组保留续列、手写释义和 37 条分页笔记',()=>{
  const list=words.filter(w=>w.list_ids.includes(20));
  expect(list.map(w=>w.word)).toEqual('culminate salinity spice lull underlying opulent plush dispense govern mingle charter formidable belt relay crockery diversify threshold skyscraper promising crush stream sleek entrust pamper veterinarian demolition derelict synchronise track estuary leaflet cascade hatch commence rotate flask rim skim preface retain previous behalf vacation deter urgent ornamental irritate stationary crawl attend patent architect tremendous'.split(' '));
  expect(list.slice(0,37).every(w=>w.initial_level==='unknown'&&w.origins[0].symbol==='○'
   &&w.mnemonics.length===1&&w.mnemonics[0].source==='user'&&w.mnemonics[0].status==='needs_review'
   &&/List20\.pdf · 第 (?:[2-9]|1[0-3]) 页/.test(w.mnemonics[0].reference??''))).toBe(true);
  expect(list.slice(37).every(w=>w.initial_level==='uncertain'&&w.origins[0].symbol==='△'&&!w.mnemonics.length)).toBe(true);
  expect(list.find(w=>w.word==='leaflet')).toMatchObject({meaning:['宣传单'],mnemonics:[{cue:'放手让叶子飞'}]});
  expect(list.find(w=>w.word==='crush')?.meaning).toEqual(['压碎','暗恋的对象']);
  expect(list.find(w=>w.word==='rim')?.mnemonics[0].related).toContainEqual({term:'crater',meaning:'火山口、陨石坑'});
  expect(parseVocabulary(JSON.parse(readFileSync('data/vocabulary.list_20.json','utf8'))).words).toEqual(list);
 });
 it('List 21 的 43 个词按首页分类，25 条手写笔记带页码，germ 沿用旧词条',()=>{
  const list=words.filter(w=>w.list_ids.includes(21));
  const expected='binoculars spoilage misconception vegetation robust baron sceptical flicker cord indigenous terrestrial commission beware finite curly redress geometry landward adjacent gorgeous grim dome brew sacrifice degenerate welfare envisage conceptual modification erroneous coincide mess insist crew geographical consistent predominate subordinate farewell charity recommend germ formal'.split(' ');
  expect(list.map(w=>w.word).sort()).toEqual([...expected].sort());
  for(const w of list){
   const unfamiliar=expected.indexOf(w.word)<25;
   expect(w.origins.find(o=>o.list===21)?.symbol).toBe(unfamiliar?'○':'△');
   expect(w.initial_level).toBe(unfamiliar?'unknown':'uncertain');
   expect(w.content_status).toBe('needs_review');
   expect(w.transcription_status).toBe('needs_review');
   expect(w.mnemonics).toHaveLength(unfamiliar?1:0);
   if(unfamiliar) expect(w.mnemonics[0]).toMatchObject({
    source:'user',status:'needs_review',reference:expect.stringMatching(/List21\.pdf · 第 [2-9] 页/),
   });
  }
  expect(list.find(w=>w.word==='baron')?.meaning).toEqual(['行业巨头','大亨']);
  expect(list.find(w=>w.word==='robust')?.mnemonics[0].cue).toBe('把校车扔起来');
  expect(list.find(w=>w.word==='flicker')?.notes).toContain('原字迹待核对');
  expect(list.find(w=>w.word==='germ')).toMatchObject({id:'word_germ',list_ids:[16,21]});
  expect(parseVocabulary(JSON.parse(readFileSync('data/vocabulary.list_21.json','utf8'))).words).toEqual(list);
 });
});
describe('复习调度',()=>{
 it('陌生词首轮间隔更短，模糊与遗忘各有独立规则',()=>{
  const now=1000,p=freshProgress(word),uncertain={...word,initial_level:'uncertain' as const};
  expect(schedule(word,p,'again',now).due).toBe(now+600000);
  expect(schedule(word,p,'hard',now).interval).toBe(.25);expect(schedule(uncertain,p,'hard',now).interval).toBe(.5);
  expect(schedule(word,p,'good',now).interval).toBe(1);expect(schedule(uncertain,p,'good',now).interval).toBe(2);
 });
 it('连续记住达到7天才掌握，遗忘撤销掌握并累计困难次数',()=>{
  let p=schedule(word,freshProgress(word),'good',1000);
  for(let i=0;i<3;i++)p=schedule(word,p,'good',p.due);
  expect(p.state).toBe('mastered');expect(p.interval).toBeGreaterThanOrEqual(7);
  const failed=schedule(word,p,'again',p.due);expect(failed.state).toBe('learning');expect(failed.streak).toBe(0);expect(failed.lapses).toBe(1);
  for(let i=0;i<20;i++)p=schedule(word,p,'good',p.due);expect(p.interval).toBe(180);
 });
 it('隔一段时间答对的证据更强，慢答仍优于超时，预测随时间下降',()=>{
  const p=schedule(word,freshProgress(word),'good',1000);
  const fast={version:'timed-v1',result:'correct',elapsed_ms:1300} as const;
  const immediate=schedule(word,p,'good',2000,fast);
  const delayed=schedule(word,p,'good',p.due,fast);
  const slow=schedule(word,p,'hard',p.due,{...fast,elapsed_ms:7800});
  const timeout=schedule(word,p,'again',p.due,{...fast,result:'timeout',elapsed_ms:10000});
  expect(delayed.interval).toBeGreaterThan(immediate.interval);
  expect(delayed.interval).toBeGreaterThan(slow.interval);
  expect(slow.interval).toBeGreaterThan(timeout.interval);
  expect(recallAt(delayed,delayed.due)).toBeCloseTo(.85);
  expect(recallAt(delayed,delayed.due+DAY)!).toBeLessThan(recallAt(delayed,delayed.due)!);
 });
});
describe('增量合并与验证',()=>{
 it('规范化稳定ID、同词跨List合并为一条，保留每次原始标记',()=>{
  expect(stableId('  DELVE  ')).toBe(word.id);
  const second={...word,list_ids:[5],initial_level:'uncertain' as const,origins:[{list:5,symbol:'△' as const,source:'sources/list_05.jpg',raw:'delve'}]};
  const result=mergeWords([word],[second]);expect(result).toHaveLength(1);expect(result[0].list_ids).toEqual([1,5]);expect(result[0].initial_level).toBe('unknown');expect(result[0].origins).toHaveLength(2);
 });
 it('拒绝坏字段、非法词形和未来版本',()=>{
  expect(()=>parseVocabulary({...candidate,words:[{...word,id:'x'}]})).toThrow();
  expect(()=>parseVocabulary({...candidate,words:[{...word,meaning:[]}]})).toThrow();
  expect(()=>parseVocabulary({...candidate,schema_version:99})).toThrow();
 });
 it('非List来源可追加；词库文件内人工记忆也优先于自动候选',()=>{
  const external=JSON.parse(readFileSync('data/external-source.example.json','utf8'));expect(parseVocabulary(external).words[0].list_ids).toEqual([]);
  const personal={...word,mnemonics:[{...word.mnemonics[0],source:'user' as const,content:'人工内容'}]};
  expect(mergeWords([personal],[word])[0].mnemonics[0].content).toBe('人工内容');
 });
});
describe('IndexedDB 持久化与备份',()=>{
 it('纠正已保存的续列标记，保留个人来源、复习历史和进度',async()=>{
  const fresh=words.find(w=>w.word==='alluvial')!;
  const [origin]=fresh.origins;
  const old:Word={...fresh,initial_level:'uncertain',origins:[{...origin,symbol:'练'},
   {list:null,symbol:'△',source:'个人阅读',raw:fresh.word,kind:'reading'}]};
  await repo.importWords([fresh]);
  await repo.grade(fresh.id,'good',1000000);
  const before=await repo.snapshot();
  const db=await connect(name);
  await db.put('words',old);
  db.close();
  const corrected=await repo.snapshot();
  expect(corrected.words[0]).toMatchObject({initial_level:'unknown',origins:[origin,old.origins[1]]});
  expect(corrected.reviews).toEqual(before.reviews);
  expect(corrected.progress).toEqual(before.progress);
  await repo.importWords([old]);
  expect(await repo.snapshot()).toEqual(corrected);
 });
 it('修订既有手写笔记且保留个人改写、评分和词义，旧版重导不降级',async()=>{
  const revisions=words.filter(w=>w.word==='astrology'||w.word==='flap');
  const previous=revisions.map(w=>({...w,mnemonics:w.mnemonics.map(({revision,...m})=>({...m,content:'原有手写笔记'}))}));
  await repo.importWords(previous);
  const [astrology,flap]=previous;
  await repo.grade(astrology.id,'again',1000000);
  for(const old of previous){
    const mnemonics=old===flap?old.mnemonics.map(m=>({...m,content:'自己在浏览器里写的口诀'})):old.mnemonics;
    await repo.saveOverride({word_id:old.id,meaning:['我的释义'],example:'',example_zh:'',collocations:[],mnemonics,updated_at:1000});
  }
  const before=await repo.snapshot();
  await repo.applyNotebookRevisions(revisions);
  const updated=await repo.snapshot();
  const effective=effectiveWords(updated);
  expect(effective[0].mnemonics).toEqual(revisions[0].mnemonics);
  expect(effective[0].meaning).toEqual(['我的释义']);
  expect(effective[1].mnemonics[0].content).toBe('自己在浏览器里写的口诀');
  expect(updated.progress).toEqual(before.progress);
  expect(updated.reviews).toEqual(before.reviews);
  await repo.applyNotebookRevisions(revisions);
  await repo.importWords(previous);
  expect(await repo.snapshot()).toEqual(updated);
 });
 it('手写笔记补进已编辑的词，保留个人首选与删除决定',async()=>{
  const [note]=word.mnemonics;
  const personal={...note,id:'personal',content:'之前的首选'};
  await repo.importWords([{...word,content_status:'reviewed',mnemonics:[]}]);
  const override={word_id:word.id,meaning:['我的释义'],example:'',example_zh:'',collocations:[],mnemonics:[personal],updated_at:1000};
  await repo.saveOverride(override);
  await repo.importWords([word]);
  const [updated]=effectiveWords(await repo.snapshot());
  expect(updated.meaning).toEqual(override.meaning);
  expect(updated.mnemonics).toEqual([personal,{...note,preferred:false}]);
  await repo.saveOverride(override);
  await repo.importWords([word]);
  expect(effectiveWords(await repo.snapshot())[0].mnemonics).toEqual([personal]);
 });
 it('重复导入、新List与内容更新均保留评分历史及个人记忆法',async()=>{
  await repo.importWords([word]);await repo.grade(word.id,'again',1000000);
  const edited={word_id:word.id,meaning:['我的释义'],example:'My example.',example_zh:'我的例句',collocations:['my phrase'],mnemonics:[{id:'user-1',type:'phonetic' as const,title:'个人口诀',content:'我的联想',source:'user' as const,status:'reviewed' as const,preferred:true}],updated_at:1000};
  await repo.saveOverride(edited); const before=await repo.snapshot();
  await repo.importWords([{...word,list_ids:[5],origins:[{list:5,symbol:'△',source:'new',raw:'delve'}],initial_level:'uncertain',meaning:['基础更新']},word]);
  const after=await new Repository(name).snapshot();expect(after.words).toHaveLength(1);expect(after.words[0].list_ids).toEqual([1,5]);expect(after.progress).toEqual(before.progress);expect(after.reviews).toEqual(before.reviews);expect(after.overrides).toEqual(before.overrides);expect(effectiveWords(after)[0].meaning).toEqual(['我的释义']);
 });
 it('完整往返恢复保留全部内容；坏备份原子拒绝',async()=>{
  await repo.importWords(words.slice(0,49));await repo.grade(word.id,'hard',1234000);await repo.saveSettings({...defaults,example:false});const backup=await repo.backup();
  await repo.importWords(words.slice(49));await repo.restore(backup);
  const restored=await repo.backup();
  expect(restored).toEqual({...backup,exported_at:restored.exported_at});
  const bad=structuredClone(backup);bad.progress[0].due=NaN;await expect(repo.restore(bad)).rejects.toThrow();expect((await repo.backup()).reviews).toEqual(backup.reviews);
  expect(()=>parseBackup({...backup,schema_version:999})).toThrow();
  expect(()=>parseBackup({...backup,progress:[]})).toThrow();
 });
 it.each([['succession',15,18],['germ',16,21]] as const)('为已学习的 %s 追加来源后保留评分与到期时间',async(term,original,added)=>{
  const combined=words.find(w=>w.word===term)!;
  await repo.importWords([{...combined,list_ids:[original],origins:combined.origins.filter(origin=>origin.list===original)}]);
  await repo.grade(combined.id,'good',1234000);
  const before=await repo.snapshot();
  await repo.importWords(words.filter(w=>w.list_ids.includes(added)));
  const after=await repo.snapshot();
  expect(after.words.filter(w=>w.id===combined.id)).toEqual([combined]);
  expect(after.reviews).toEqual(before.reviews);
  expect(after.progress.find(w=>w.word_id===combined.id)).toEqual(before.progress[0]);
 });
 it('V1数据库升级添加个人修改存储，原词汇与历史不被清空',async()=>{
  const legacy=await openDB(name,1,{upgrade(db){db.createObjectStore('words',{keyPath:'id'});db.createObjectStore('progress',{keyPath:'word_id'});db.createObjectStore('reviews',{keyPath:'id'});db.createObjectStore('meta');}});
  await legacy.put('words',word);await legacy.put('progress',freshProgress(word));legacy.close();
  const upgraded=await connect(name);expect(upgraded.version).toBe(3);expect(await upgraded.get('words',word.id)).toEqual(word);expect(upgraded.objectStoreNames.contains('overrides')).toBe(true);upgraded.close();
 });
 it('从旧版备份重算历史并保留快测原始事件和字号设置',async()=>{
  const old={...freshProgress(word),algorithm:'simple-v1' as const,stability_days:undefined};
  const at=1000;
  const after={...old,state:'learning' as const,due:at+DAY*.25,interval:.25,reviews:1,last_review:at};
  const event={id:'old-timed',word_id:word.id,grade:'hard' as const,at,
    attempt:{version:'timed-v1' as const,result:'correct' as const,elapsed_ms:6300}};
  await repo.restore({format:'ielts-lexicon-backup',schema_version:2,exported_at:new Date().toISOString(),
    words:[word],progress:[after],reviews:[{...event,before:old,after}],overrides:[],
    settings:{...defaults,text_size:'large'}});
  const upgraded=await repo.snapshot();
  expect(upgraded.progress[0]).toMatchObject({algorithm:ALGORITHM,due:at+DAY*.5});
  expect(upgraded.reviews[0]).toMatchObject(event);
  expect(upgraded.settings.text_size).toBe('large');
  expect(await repo.snapshot()).toEqual(upgraded);
 });
 it('V1备份迁移补默认设置；保留用户历史',async()=>{
  await repo.importWords([word]);const backup=await repo.backup();const v1={...backup,schema_version:1,settings:undefined};expect(parseBackup(v1).settings).toEqual(defaults);
 });
});
