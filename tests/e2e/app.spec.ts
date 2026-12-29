import { expect, test, type Page } from '@playwright/test';
import candidates from '../../data/vocabulary.pending.json' with { type: 'json' };
async function seed(page:Page){await page.goto('/');await page.getByRole('button',{name:'核对并导入初始词库'}).click();await page.getByRole('button',{name:'List 1 + List 2',exact:true}).click();await expect(page.getByRole('button',{name:'确认导入 49 词'})).toBeDisabled();await page.getByRole('checkbox',{name:'我已核对以上词形'}).check();await page.getByRole('button',{name:'确认导入 49 词'}).click();await expect(page.getByRole('status')).toContainText('已合并 49');}
test('普通闪卡评分到第 19 张，暂停并刷新后续接', async ({page,context}) => {
 await page.setViewportSize({width:390,height:844});
 await seed(page);
 const review = page.getByRole('button',{name:'闪卡复习',exact:true});
 await review.click();
 await page.getByRole('button',{name:'开始复习',exact:true}).click();
 for(let count=1; count<=18; count++){
  await expect(page.locator('.study-top strong')).toHaveText(String(count));
  await page.getByRole('button',{name:'查看答案',exact:true}).click();
  await page.getByRole('button',{name:/直接想起/}).click();
 }
 await expect(page.locator('.study-top strong')).toHaveText('19');
 const nextWord = await page.locator('.recall-card h2').innerText();
 await page.getByRole('button',{name:'暂停本轮',exact:true}).click();
 await expect(page.getByText(/已评分 18 \/ 20 词/)).toBeVisible();
 await page.reload();
 await review.click();
 await page.getByRole('button',{name:'继续本轮',exact:true}).click();
 await expect(page.locator('.study-top strong')).toHaveText('19');
 await expect(page.locator('.recall-card h2')).toHaveText(nextWord);
 await expect(page.getByRole('button',{name:'查看答案',exact:true})).toBeVisible();
 const statusLight = page.getByRole('banner').getByRole('status');
 const card = page.locator('.recall-card');
 await expect(statusLight).toHaveText('本机保存');
 const lightBox = await statusLight.boundingBox();
 const cardBox = await card.boundingBox();
 await context.setOffline(true);
 await expect(statusLight).toHaveText('当前离线');
 expect(await statusLight.boundingBox()).toEqual(lightBox);
 expect(await card.boundingBox()).toEqual(cardBox);
 await context.setOffline(false);
 await expect(statusLight).toHaveText('本机保存');
 expect(await card.boundingBox()).toEqual(cardBox);
 await page.getByRole('button',{name:'结束本轮',exact:true}).click();
 // 等待本轮结束写入 IndexedDB，再验证刷新后的状态。
 await expect(page.getByRole('button',{name:'开始复习',exact:true})).toBeEnabled();
 await page.reload();
 await review.click();
 await expect(page.getByRole('button',{name:'开始复习',exact:true})).toBeEnabled();
});
test('每日背诵优先重练刚到期的错词，首页更新曲线并记住全局字号', async ({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.clock.install();
 await seed(page);
 const overview=page.getByRole('button',{name:'学习概览',exact:true});
 await page.getByRole('button',{name:'闪卡复习',exact:true}).click();
 const mode=page.getByRole('combobox',{name:'每日背诵方式'});
 await expect(mode).toHaveValue('cards');
 await mode.selectOption('quiz');
 await page.getByRole('button',{name:'开始今日背诵'}).click();
 const quiz=page.getByRole('region',{name:'计时快测题目'});
 const word=await quiz.getByRole('heading').innerText();
 await page.clock.runFor(10010);
 await expect(page.getByRole('button',{name:'下一题',exact:true})).toBeEnabled();
 await overview.click();
 await page.getByRole('button',{name:'未来 7 天到期'}).click();
 await expect(page.getByRole('region',{name:'回忆与复习'})).toContainText('已练过的 1 个词');
 await page.clock.fastForward(11*60000);
 await page.getByRole('button',{name:'闪卡复习',exact:true}).click();
 await page.getByRole('button',{name:'开始今日背诵'}).click();
 await expect(quiz.getByRole('heading')).toHaveText(word);
 await page.getByRole('button',{name:'学习设置',exact:true}).click();
 await page.getByRole('combobox',{name:'全局字号'}).selectOption('extra-large');
 await expect(page.getByRole('combobox',{name:'全局字号'})).toHaveCSS('font-size','20px');
 await page.reload();
 await expect(page.getByRole('button',{name:'开始今日背诵'})).toHaveCSS('font-size','20px');
});
test('计时快测记录快速答对，失焦暂停，断网超时也能保存',async({page,context})=>{
 await page.setViewportSize({width:390,height:844});
 await page.clock.install();
 await seed(page);
 await page.getByRole('button',{name:'闪卡复习',exact:true}).click();
 await page.getByRole('button',{name:'开始计时快测'}).click();
 const quiz=page.getByRole('region',{name:'计时快测题目'});
 await expect(quiz.getByRole('button')).toHaveCount(4);
 const term=await quiz.getByRole('heading').innerText();
 const answer=candidates.words.find(w=>w.word===term)!.meaning[0];
 await quiz.getByRole('button',{name:answer,exact:true}).click();
 await expect(page.getByRole('status').filter({hasText:'快速认出'})).toBeVisible();
 await page.getByRole('button',{name:'下一题',exact:true}).click();
 await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
 await expect(quiz).toContainText('计时已暂停');
 await page.clock.runFor(12000);
 await expect(quiz).toBeVisible();
 await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await context.setOffline(true);
 await page.clock.runFor(10010);
 await expect(page.getByRole('status').filter({hasText:'超时'})).toBeVisible();
 await expect(page.getByRole('button',{name:'下一题',exact:true})).toBeEnabled();
 await page.getByRole('button',{name:'学习概览',exact:true}).click();
 await expect(page.locator('.metric').filter({hasText:'今日已复习'})).toContainText('2');
});
test.describe('桌面词库速览',()=>{
 test.use({hasTouch:false});
 test('只在释义上悬停或键盘聚焦时显义，字号可调且刷新后保留',async({page},info)=>{
  await seed(page);
  await page.getByRole('button',{name:'我的词库',exact:true}).click();
  const table=page.getByRole('table',{name:'桌面词库'});
  await expect(table.getByRole('columnheader')).toHaveText(['单词','释义']);
  const word=table.getByRole('button',{name:'编辑 apace',exact:true});
  const row=table.getByRole('row').filter({has:page.getByRole('button',{name:'编辑 apace',exact:true})});
  const reveal=row.locator('.meaning-reveal');
  const text=reveal.locator('span');
  await expect(row.getByRole('img',{name:'陌生'})).toHaveText('○');
  await expect(table.getByRole('img',{name:'模糊'}).first()).toHaveText('△');
  expect((await reveal.boundingBox())!.x).toBeGreaterThan((await word.boundingBox())!.x);
  await expect(text).toHaveCSS('filter','blur(5px)');
  await word.hover();
  await expect(text).toHaveCSS('filter','blur(5px)');
  await reveal.hover();
  await expect(text).toHaveCSS('filter','none');
  await page.screenshot({path:info.outputPath('desktop-vocabulary.png')});
  await word.hover();
  await expect(text).toHaveCSS('filter','blur(5px)');
  await word.focus();
  await page.keyboard.press('Tab');
  await expect(reveal).toBeFocused();
  await expect(text).toHaveCSS('filter','none');
  await expect(word).toHaveCSS('font-size','26px');
  const slider=page.getByRole('slider',{name:'词库字号'});
  await slider.focus();
  await page.keyboard.press('End');
  await expect(slider).toHaveValue('160');
  await expect(slider).toHaveAttribute('aria-valuetext','160%（最大）');
  expect(await slider.evaluate(node=>getComputedStyle(node).getPropertyValue('--slider-fill').trim())).toBe('100%');
  await expect(reveal).toHaveCSS('font-size','32px');
  await page.reload();
  await page.getByRole('button',{name:'我的词库',exact:true}).click();
  await expect(slider).toHaveValue('160');
  await expect(reveal).toHaveCSS('font-size','32px');
 });
});
test('触屏宽屏可点释义切换清晰度',async({page})=>{
 await page.setViewportSize({width:834,height:1194});
 await seed(page);
 await page.getByRole('button',{name:'我的词库',exact:true}).tap();
 const reveal=page.getByRole('table',{name:'桌面词库'}).locator('.meaning-reveal').first();
 const text=reveal.locator('span');
 await expect(text).toHaveCSS('filter','blur(5px)');
 await reveal.tap();
 await expect(text).toHaveCSS('filter','none');
 await reveal.tap();
 await expect(text).toHaveCSS('filter','blur(5px)');
});
test('49词导入、编辑、评分持久化、重复导入、备份恢复和生产离线',async({page,context},info)=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await seed(page);
 await page.getByRole('button',{name:'我的词库',exact:true}).click();await page.getByRole('textbox',{name:'搜索英文单词'}).fill('delve');await page.getByRole('button',{name:'编辑 delve',exact:true}).click();
 await page.getByRole('textbox',{name:'中文义项'}).fill('深入探究\n个人补充义项');await page.getByRole('button',{name:'添加一条'}).click();const editor=page.getByRole('dialog');const last=editor.locator('.mnemonic-editor').last();await last.getByRole('textbox',{name:'记忆内容'}).fill('我的私人记忆线索，导入后也要保留。');await last.getByRole('combobox',{name:'记忆类型'}).selectOption('phonetic');await last.getByRole('radio',{name:'首选'}).check();await page.getByRole('button',{name:'保存个人修改'}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
 await page.getByRole('button',{name:'闪卡复习',exact:true}).click();await page.getByRole('button',{name:'开始复习',exact:true}).click();await expect(page.getByRole('button',{name:'想不起来'})).toHaveCount(0);await page.getByRole('button',{name:'查看答案',exact:true}).click();await expect(page.locator('.core-meaning')).toBeVisible();await expect(page.locator('.mnemonic')).toBeVisible();await page.getByRole('button',{name:'直接想起'}).click();await page.reload();
 await page.getByRole('button',{name:'导入与备份',exact:true}).click();const down=page.waitForEvent('download');await page.getByRole('button',{name:'完整 JSON 备份'}).click();const backup=await down;const file=await backup.path();expect(file).toBeTruthy();const fs=await import('node:fs/promises');const data=JSON.parse(await fs.readFile(file!,'utf8'));expect(data.words).toHaveLength(49);expect(data.reviews).toHaveLength(1);expect(data.overrides[0].mnemonics.some((m:{content:string})=>m.content.includes('我的私人'))).toBe(true);
 await page.getByRole('button',{name:'查看并核对转录'}).click();await page.getByRole('button',{name:'List 1 + List 2',exact:true}).click();await page.getByRole('checkbox',{name:'我已核对以上词形'}).check();await page.getByRole('button',{name:'确认导入 49 词'}).click();
 const down2=page.waitForEvent('download');await page.getByRole('button',{name:'完整 JSON 备份'}).click();const f2=await (await down2).path();const data2=JSON.parse(await fs.readFile(f2!,'utf8'));expect(data2.progress).toEqual(data.progress);expect(data2.reviews).toEqual(data.reviews);expect(data2.overrides).toEqual(data.overrides);
 await page.locator('input[type=file]').setInputFiles({name:'backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});await page.getByRole('checkbox',{name:'我确认用这份备份替换当前数据'}).check();await page.getByRole('button',{name:'备份当前数据并恢复'}).click();await expect(page.getByRole('status')).toContainText('备份恢复完成');
 await page.getByRole('button',{name:'学习概览',exact:true}).click();await page.getByRole('button',{name:'关闭提示'}).click();await page.screenshot({path:info.outputPath('desktop.png'),fullPage:true});
 await page.evaluate(async()=>{await navigator.serviceWorker.ready; if(!navigator.serviceWorker.controller)await new Promise<void>(r=>navigator.serviceWorker.addEventListener('controllerchange',()=>r(),{once:true}));});
 await context.setOffline(true);await page.reload();await expect(page.getByText('当前离线',{exact:true})).toBeVisible();await page.getByRole('button',{name:'闪卡复习',exact:true}).click();await page.getByRole('button',{name:'开始复习',exact:true}).click();await page.getByRole('button',{name:'查看答案',exact:true}).click();await expect(page.locator('.core-meaning')).toBeVisible();await page.getByRole('button',{name:'想不起来'}).click();await page.reload();await page.getByRole('button',{name:'学习概览',exact:true}).click();await expect(page.locator('.metric').filter({hasText:'今日已复习'})).toContainText('2');await context.setOffline(false);
 expect(errors).toEqual([]);
});
test('iPad触屏及手机布局、构词与拟声可见、个人记忆编辑',async({page},info)=>{
 await page.setViewportSize({width:834,height:1194});await seed(page);await page.getByRole('button',{name:'学习概览',exact:true}).click();await page.getByRole('button',{name:'关闭提示'}).click();await page.screenshot({path:info.outputPath('ipad.png'),fullPage:true});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.getByRole('button',{name:'闪卡复习',exact:true}).tap();await page.getByRole('button',{name:'开始复习',exact:true}).tap();await page.getByRole('button',{name:'查看答案',exact:true}).tap();await page.screenshot({path:info.outputPath('ipad-card.png'),fullPage:true});
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:info.outputPath('phone-card.png'),fullPage:true});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.getByRole('button',{name:'我的词库',exact:true}).click();await page.getByRole('textbox',{name:'搜索英文单词'}).fill('variation');await page.getByRole('button',{name:'编辑 variation'}).click();await expect(page.getByRole('combobox',{name:'记忆类型'})).toHaveValue('morphology');await expect(page.getByRole('textbox',{name:'词根 / 构词分段'})).toHaveValue(/vari-/);await page.getByRole('button',{name:'关闭编辑'}).click();
 await page.getByRole('textbox',{name:'搜索英文单词'}).fill('grunt');await page.getByRole('button',{name:'编辑 grunt'}).click();await expect(page.getByRole('combobox',{name:'记忆类型'})).toHaveValue('onomatopoeia');await page.getByRole('button',{name:'关闭编辑'}).click();
 await page.screenshot({path:info.outputPath('phone-library.png'),fullPage:true});
});
test('六类记忆法均在翻卡背面正确呈现，含多义与词根分段',async({page})=>{
 const selected=['apace','excavate','grunt','attendance','heel','variation'];
 const payload={...candidates,words:candidates.words.filter(w=>selected.includes(w.word)).map(w=>w.word==='excavate'?{
  ...w,mnemonics:w.mnemonics.map(m=>({...m,preferred:m.type==='etymology'})),
 }:w)};
 await page.goto('/');await page.getByRole('button',{name:'导入与备份',exact:true}).click();await page.locator('input[type=file]').setInputFiles({name:'mnemonic-types.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(payload))});await page.getByRole('checkbox',{name:'我已核对以上词形'}).check();await page.getByRole('button',{name:'确认导入 6 词'}).click();await page.getByRole('button',{name:'闪卡复习',exact:true}).click();await page.getByRole('button',{name:'开始复习',exact:true}).click();
 const labels=new Map([['apace','自由联想'],['excavate','真实词源'],['grunt','拟声记忆'],['attendance','词族联想'],['heel','谐音联想'],['variation','构词拆解']]);
 for(let n=0;n<selected.length;n++){
  await expect(page.locator('.study-top strong')).toHaveText(String(n+1));
  const word=await page.locator('.answer-word h2').innerText();
  const label=labels.get(word)!;
  expect(labels.delete(word)).toBe(true);
  await page.getByRole('button',{name:'查看答案',exact:true}).click();await expect(page.locator('.answer-word h2')).toHaveText(word);await expect(page.locator('.mnemonic-heading').first()).toContainText(label);await expect(page.locator('.core-meaning p')).not.toBeEmpty();if(word==='variation'||word==='excavate')await expect(page.locator('.segments')).toBeVisible();await page.getByRole('button',{name:'直接想起'}).click();
 }
 await expect(page.getByRole('heading',{name:'这一轮，完成了。'})).toBeVisible();
});
test('已有49词后补充List3/4的90词，保留原评分并能按List复习新词',async({page})=>{
 await seed(page);
 await page.getByRole('button',{name:'闪卡复习',exact:true}).click();await page.getByRole('button',{name:'开始复习',exact:true}).click();await page.getByRole('button',{name:'查看答案',exact:true}).click();await page.getByRole('button',{name:'直接想起'}).click();
 await page.getByRole('button',{name:'导入与备份',exact:true}).click();const beforeDownload=page.waitForEvent('download');await page.getByRole('button',{name:'完整 JSON 备份'}).click();const fs=await import('node:fs/promises');const before=JSON.parse(await fs.readFile((await (await beforeDownload).path())!,'utf8'));
 await page.getByRole('button',{name:'查看并核对转录'}).click();await page.getByRole('button',{name:'List 3 + List 4',exact:true}).click();await expect(page.getByRole('button',{name:'确认导入 90 词'})).toBeDisabled();await page.getByRole('checkbox',{name:'我已核对以上词形'}).check();await page.getByRole('button',{name:'确认导入 90 词'}).click();await expect(page.getByRole('status')).toContainText('已合并 90');
 const afterDownload=page.waitForEvent('download');await page.getByRole('button',{name:'完整 JSON 备份'}).click();const after=JSON.parse(await fs.readFile((await (await afterDownload).path())!,'utf8'));expect(after.words).toHaveLength(139);expect(after.reviews).toEqual(before.reviews);expect(after.progress.filter((p:{word_id:string})=>before.progress.some((old:{word_id:string})=>old.word_id===p.word_id))).toEqual(before.progress);
 await page.getByRole('button',{name:'我的词库',exact:true}).click();await page.getByRole('combobox',{name:'按 List 筛选'}).selectOption('3');await expect(page.getByText('找到 43 个词汇',{exact:true})).toBeVisible();await page.getByRole('combobox',{name:'按 List 筛选'}).selectOption('4');await expect(page.getByText('找到 47 个词汇',{exact:true})).toBeVisible();
 await page.getByRole('combobox',{name:'按初始分类筛选'}).selectOption('○');await expect(page.getByText('找到 28 个词汇',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'闪卡复习',exact:true}).click();await page.getByRole('button',{name:'结束本轮'}).click();await page.getByRole('button',{name:'开始复习',exact:true}).click();
 const heading=page.locator('.answer-word h2');
 const first=await heading.innerText();
 await page.getByRole('button',{name:'下一个单词'}).click();
 await expect(heading).not.toHaveText(first);
 await page.getByRole('button',{name:'查看答案',exact:true}).click();
 const term=await heading.innerText();
 const match=candidates.words.find(w=>w.word===term)!;
 expect(match.list_ids).toContain(4);
 await expect(page.locator('.core-meaning p')).toHaveText(match.meaning.join('；'));
 await expect(page.getByRole('button',{name:`播放 ${term} 英式发音`})).toBeVisible();
 await expect(page.getByLabel('联想记忆')).toContainText('List4.pdf');
});
test('已有词库在首页增量更新，翻卡可看手写笔记',async({page})=>{
 const newlyAdded=new Set(['pirate','mastery','precision','gloss','outward','anthropologist','comb']);
 const older={...candidates,words:candidates.words.filter(w=>w.list_ids.some(list=>list<=4)&&!newlyAdded.has(w.word)).map(w=>({
  ...w,mnemonics:w.mnemonics.filter(m=>!m.id.startsWith('pdf_note_')),
 }))};
 await page.goto('/');
 await page.getByRole('button',{name:'导入与备份',exact:true}).click();
 await page.locator('input[type=file]').setInputFiles({name:'old.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(older))});
 await page.getByRole('checkbox',{name:'我已核对以上词形'}).check();
 await page.getByRole('button',{name:'确认导入 132 词'}).click();
 await expect(page.getByRole('status')).toContainText('已合并 132');
 await page.getByRole('button',{name:'学习概览',exact:true}).click();
 await page.getByRole('button',{name:'更新词库与笔记'}).click();
 await page.getByRole('checkbox',{name:'我已核对以上词形'}).check();
 await page.getByRole('button',{name:`确认导入 ${candidates.words.length} 词`}).click();
 await expect(page.getByRole('status')).toContainText(`已合并 ${candidates.words.length}`);
 await page.reload();
 await expect(page.getByRole('button',{name:'更新词库与笔记'})).toHaveCount(0);
 await page.getByRole('button',{name:'我的词库',exact:true}).click();
 await page.getByRole('combobox',{name:'按 List 筛选'}).selectOption('1');
 await page.getByRole('button',{name:'闪卡复习',exact:true}).click();
 await page.getByRole('button',{name:'开始复习',exact:true}).click();
 await page.getByRole('button',{name:'查看答案',exact:true}).click();
 const term=await page.locator('.answer-word h2').innerText();
 const match=candidates.words.find(w=>w.word===term)!;
 expect(match.list_ids).toContain(1);
 const note=match.mnemonics.find(m=>m.preferred)!;
 await expect(page.getByLabel('联想记忆')).toContainText(note.content);

});
for (const {list, total, unfamiliar, first, cue} of [
 {list:5,total:45,unfamiliar:27,first:'alluvial',cue:'所有的都到路上了'},
 {list:6,total:37,unfamiliar:19,first:'amend',cue:'一再的修'},
 {list:7,total:43,unfamiliar:27,first:'analysis',cue:'data analysis'},
 {list:8,total:38,unfamiliar:25,first:'acid',cue:'吃完之后嘶嘶声'},
 {list:9,total:46,unfamiliar:27,first:'bump',cue:'砰'},
 {list:10,total:42,unfamiliar:22,first:'aesthetic',cue:'爱死他'},
 {list:11,total:36,unfamiliar:22,first:'aerobics',cue:'诶哟'},
 {list:12,total:43,unfamiliar:27,first:'asthma',cue:'快喊妈'},
 {list:13,total:50,unfamiliar:29,first:'badge',cue:'坏哥哥'},
 {list:14,total:42,unfamiliar:25,first:'accreditation',cue:'一再地相信他'},
 {list:15,total:46,unfamiliar:25,first:'amass',cue:'越攒越多'},
 {list:16,total:39,unfamiliar:17,first:'beforehand',cue:'先把东西备好'},
 {list:17,total:36,unfamiliar:24,first:'ailment',cue:'一个病（ill），哎呦'},
 {list:18,total:51,unfamiliar:29,first:'artery',cue:'一个人的艺术'},
 {list:19,total:46,unfamiliar:28,first:'acclimatise',cue:'一再地趋向一种气候'},
 {list:20,total:53,unfamiliar:37,first:'belt',cue:'爸爸拿着它'},
 {list:21,total:43,unfamiliar:25,first:'adjacent',cue:'一再地看杰森'},
]) {
 test(`List ${list} 可单独导入，原有复习记录和手写联想保留`, async ({page})=>{
  await seed(page);
  await page.getByRole('button',{name:'闪卡复习',exact:true}).click();
  await page.getByRole('button',{name:'开始复习',exact:true}).click();
  await page.getByRole('button',{name:'查看答案',exact:true}).click();
  await page.getByRole('button',{name:'直接想起'}).click();
  await page.getByRole('button',{name:'结束本轮'}).click();
  await page.getByRole('button',{name:'导入与备份',exact:true}).click();
  const dial=page.getByRole('slider',{name:'选择要核对的 List'});
  await dial.press('Home');
  for(let current=1;current<list;current++) await dial.press('ArrowRight');
  await page.getByRole('button',{name:`核对 List ${list}`,exact:true}).click();
  await page.getByRole('checkbox',{name:'我已核对以上词形'}).check();
  await page.getByRole('button',{name:`确认导入 ${total} 词`}).click();
  await expect(page.getByRole('status')).toContainText(`已合并 ${total}`);
  await page.getByRole('button',{name:'学习概览',exact:true}).click();
  await expect(page.locator('.metric').filter({hasText:'今日已复习'}).locator('strong')).toHaveText('1词');
  await page.getByRole('button',{name:'我的词库',exact:true}).click();
  await page.getByRole('combobox',{name:'按 List 筛选'}).selectOption(String(list));
  await expect(page.getByText(`找到 ${total} 个词汇`,{exact:true})).toBeVisible();
  await page.getByRole('combobox',{name:'按初始分类筛选'}).selectOption('○');
  await expect(page.getByText(`找到 ${unfamiliar} 个词汇`,{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'闪卡复习',exact:true}).click();
  await page.getByRole('button',{name:'开始复习',exact:true}).click();
  await page.getByRole('button',{name:'查看答案',exact:true}).click();
  const term=await page.locator('.answer-word h2').innerText();
  const match=candidates.words.find(w=>w.word===term)!;
  expect(match.list_ids).toContain(list);
  const note=match.mnemonics.find(m=>m.preferred)!;
  await expect(page.getByLabel('联想记忆')).toContainText(note.content);
  expect(JSON.stringify(candidates.words.find(w=>w.word===first)?.mnemonics)).toContain(cue);
 });
}
test('已导入的 List 4 卡片显示修订后的蓝笔词块和趣味口诀',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await page.goto('/');
 const words=candidates.words.filter(w=>w.word==='astrology'||w.word==='flap').map(w=>({
  ...w,mnemonics:w.mnemonics.map(m=>({...m,revision:undefined,content:'上一版的联想'})),
 }));
 await page.getByRole('button',{name:'导入与备份',exact:true}).click();
 await page.locator('input[type=file]').setInputFiles({name:'older-notes.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...candidates,words}))});
 await page.getByRole('checkbox',{name:'我已核对以上词形'}).check();
 await page.getByRole('button',{name:'确认导入 2 词'}).click();
 await expect(page.getByRole('status')).toContainText('已合并 2');
 await page.reload();
 await page.getByRole('button',{name:'闪卡复习',exact:true}).click();
 await page.getByRole('button',{name:'开始复习',exact:true}).click();
 const reversed=(await page.locator('.answer-word h2').innerText())==='flap';
 if(reversed)await page.getByRole('button',{name:'下一个单词'}).click();
 await page.getByRole('button',{name:'查看答案',exact:true}).click();
 const cue=page.getByLabel('联想记忆');
 await expect(cue.locator('.segments').first()).toContainText('astro-');
 await expect(cue.locator('.segments').first()).toContainText('控制住你的一切');
 await expect(cue.locator('.segments').first()).toContainText('-logy');
 await expect(cue.locator('.segments').first()).toContainText('学说、研究领域');
 await expect(cue.locator('.memory-related li')).toHaveText(['astronaut宇航员','astronomy天文学']);
 await expect(cue).not.toContainText('上一版的联想');
 await page.getByRole('button',{name:reversed?'上一个单词':'下一个单词'}).click();
 await page.getByRole('button',{name:'查看答案',exact:true}).click();
 await expect(cue.locator('.memory-quote strong')).toHaveText('飞着扑过来');
 await expect(cue).toContainText('摆动、拍动');
 await expect(cue.locator('.segments')).toHaveCount(0);
 await cue.getByRole('button',{name:'快速编辑联想'}).click();
 const editor=page.getByRole('dialog',{name:'flap'});
 await editor.getByText('编辑口诀、词块和关联词',{exact:true}).click();
 await editor.getByRole('textbox',{name:'口诀或声音提示'}).fill('我的扑翅口诀');
 await editor.getByRole('textbox',{name:'关联词'}).fill('flap its wings = 拍动翅膀');
 await editor.getByRole('button',{name:'保存联想'}).click();
 await expect(cue.locator('.memory-quote strong')).toHaveText('我的扑翅口诀');
 await expect(cue.locator('.memory-related li')).toHaveText('flap its wings拍动翅膀');
 await page.reload();
 await page.getByRole('button',{name:'我的词库',exact:true}).click();
 await page.getByRole('button',{name:'编辑 flap',exact:true}).click();
 await expect(page.getByRole('textbox',{name:'口诀或声音提示'})).toHaveValue('我的扑翅口诀');
});
