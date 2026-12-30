import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import type { Backup } from '../../src/types';

async function daily(page:Page){
  await page.setViewportSize({width:390,height:844});
  await page.clock.install({time:new Date(2026,11,11,12)});
  await page.goto('/');
  await page.getByRole('button',{name:'核对并导入初始词库'}).click();
  await page.getByRole('button',{name:'List 1 + List 2',exact:true}).click();
  await page.getByRole('checkbox',{name:'我已核对以上词形'}).check();
  await page.getByRole('button',{name:'确认导入 49 词'}).click();
  await expect(page.getByRole('status')).toContainText('已合并 49');
  await page.getByRole('button',{name:'关闭提示'}).click();
  await page.getByRole('button',{name:'学习概览',exact:true}).click();
  await page.getByRole('button',{name:'开始今日背诵'}).click();
  await expect(page.locator('.daily-session-bar')).toContainText('30 分钟');
  await expect(page.locator('.study-top')).toContainText('/ 5');
}

async function backup(page: Page) {
  await page.getByRole('button',{name:'导入与备份',exact:true}).click();
  const download=page.waitForEvent('download');
  await page.getByRole('button',{name:'完整 JSON 备份'}).click();
  return JSON.parse(await readFile(await (await download).path(),'utf8')) as Backup;
}

test('普通闪卡静默计时排除失焦和编辑，首次翻开后不重算，设置和实测适配手机',async({page},info)=>{
  await daily(page);
  await page.clock.fastForward(2300);
  await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
  await page.clock.fastForward(20000);
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  const reveal=page.getByRole('button',{name:'查看答案',exact:true});
  await reveal.tap();
  await page.clock.fastForward(5000);
  await page.getByRole('button',{name:'快速编辑联想'}).tap();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.clock.fastForward(30000);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button',{name:'收起答案'}).tap();
  await reveal.tap();
  await expect(page.getByRole('button',{name:'联想想起'})).toContainText('12 小时后');
  await page.screenshot({path:info.outputPath('graded.png'),fullPage:true});
  await page.getByRole('button',{name:'联想想起'}).tap();
  await expect(page.locator('.study-top strong')).toHaveText('2');
  const {reviews}=await backup(page);
  expect(reviews).toHaveLength(1);
  expect(reviews[0].card_timing!.recall_ms).toBeGreaterThanOrEqual(2300);
  expect(reviews[0].card_timing!.recall_ms).toBeLessThan(5500);
  expect(reviews[0].card_timing!.study_ms).toBeGreaterThanOrEqual(7300);
  expect(reviews[0].card_timing!.study_ms).toBeLessThan(16000);
  await page.getByRole('button',{name:'学习设置',exact:true}).click();
  await page.getByLabel('每日闪卡目标').selectOption('90');
  await expect(page.getByLabel('每日闪卡目标')).toHaveValue('90');
  await page.getByLabel('全局字号').selectOption('extra-large');
  await expect(page.getByLabel('全局字号')).toHaveValue('extra-large');
  await page.getByRole('button',{name:'关闭提示'}).click();
  await page.screenshot({path:info.outputPath('settings.png'),fullPage:true});
  await page.setViewportSize({width:320,height:800});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(await page.locator('nav button span').evaluateAll(els=>els.every(el=>el.clientHeight<30))).toBe(true);
  await page.reload();
  await expect(page.locator('.daily-session-bar')).toContainText('90 分钟');
  await page.getByRole('button',{name:'近 7 天实测'}).click();
  await expect(page.locator('.observed-summary')).toContainText('联想想起 1');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath('actual.png'),fullPage:true});
  for (const n of [14,30]) {
    await page.getByRole('button',{name:'近 '+n+' 天实测'}).click();
    await expect(page.locator('.observed-chart button')).toHaveCount(n);
    await expect(page.locator('.observed-chart [aria-pressed="true"]')).toBeInViewport();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
  await page.getByRole('button',{name:'未来 7 天到期'}).click();
  await expect(page.locator('.due-bars > div')).toHaveCount(7);
  await page.locator('.risk-trend summary').click();
  await expect(page.locator('.curve-plot')).toBeVisible();
  const report=page.getByRole('region',{name:'每周复习检查'});
  await report.getByRole('button',{name:'查看 7 项指标'}).click();
  await expect(report.locator('summary')).toHaveCount(7);
  await report.locator('summary').first().click();
  await expect(report).toContainText('全部为新版');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const saved=page.waitForEvent('download');
  await report.getByRole('button',{name:'导出周报'}).click();
  const file=await saved;
  expect(file.suggestedFilename()).toMatch(/^lexicon-week-.*\.md$/);
  const md=await readFile(await file.path(),'utf8');
  expect(md).toContain('联想转直接回忆率');
  expect(md).not.toContain('card1_');
  await page.clock.fastForward(4*86400000);
  await page.reload();
  await expect(report.locator('.week-nav')).toContainText('上周');
  await expect(report).toContainText('1 次普通评分');
  await report.getByRole('button',{name:'查看更新一周'}).click();
  await expect(report.locator('.week-nav')).toContainText('近 7 天');
});

test('每日背诵自动接入十分钟后到期的错词，重练不改当天首评',async({page})=>{
  await daily(page);
  const heading=page.locator('.recall-card h2');
  const first=await heading.innerText();
  for (let i=0;i<5;i++){
    await expect(page.locator('.study-top strong')).toHaveText(String(i+1));
    if(i===1)await page.clock.fastForward(601000);
    await page.getByRole('button',{name:'查看答案',exact:true}).tap();
    await page.getByRole('button',{name:i?'直接想起':'想不起来'}).tap();
  }
  await expect(page.locator('.study-top')).toContainText('/ 1');
  await expect(heading).toHaveText(first);
  await page.getByRole('button',{name:'查看答案',exact:true}).tap();
  await page.getByRole('button',{name:'直接想起'}).tap();
  await expect(page.getByText('这一轮，完成了。')).toBeVisible();
  await page.getByRole('button',{name:'学习概览',exact:true}).click();
  await page.getByRole('button',{name:'近 7 天实测'}).click();
  await expect(page.locator('.observed-summary')).toContainText('想不起来 1');
  await expect(page.locator('.observed-summary')).toContainText('直接想起 4');
  expect((await backup(page)).reviews).toHaveLength(6);
});
