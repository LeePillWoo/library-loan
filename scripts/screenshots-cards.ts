// 모바일 회원증 모아보기 스크린샷 (412x915). 계정 별명·회원번호는 모두 지어낸 가짜(미리보기 모드가 가짜 번호를 돌려줌).
// 먼저 `MOCK=1 npm run dev` 를 띄운 뒤: npx tsx scripts/screenshots-cards.ts
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:8787';
const OUT = 'docs/screenshots';
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
const page = await ctx.newPage();

await page.goto(BASE);
const st = { fetchedAt: '2026-12-17T08:00:00+09:00', loans: [], interloans: [], reservations: [], suspendedUntil: null, notes: [] };
const data: Record<string, unknown> = {
  settings: { weekdayV2: true },
  accounts: [
    { id: 'a1', nickname: '엄마', sessionState: 'ok', status: st },
    { id: 'a2', nickname: '첫째', sessionState: 'ok', status: st },
    { id: 'a3', nickname: '아빠', sessionState: 'expired' },
    { id: 'a4', nickname: '엄마', site: 'uiwang', sessionState: 'ok', status: st },
  ],
};
await page.evaluate((d) => {
  localStorage.clear();
  localStorage.setItem('ll:v1:ui-preview', 'true');
  for (const k of Object.keys(d)) localStorage.setItem(`ll:v1:${k}`, JSON.stringify(d[k]));
}, data);
await page.goto(`${BASE}/#search`);
await page.waitForSelector('[data-act="cards"]');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/412x915-90-card-entry.png` });
await page.click('[data-act="cards"]');
await page.waitForSelector('#sheet[open]');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/412x915-91-card-list.png` });

await page.click('[data-card="a1"]');
await page.waitForSelector('#mcard[open] .mcard-loading');
await page.screenshot({ path: `${OUT}/412x915-92-card-loading.png` });
await page.waitForSelector('#mcard[open] svg.barcode');
await page.waitForTimeout(200);
await page.screenshot({ path: `${OUT}/412x915-93-card-open.png` });
await page.click('[data-mc="land"]');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/412x915-94-card-landscape-web.png` });
await page.keyboard.press('Escape');

await page.click('[data-card="a4"]');
await page.waitForSelector('#mcard[open] svg.barcode');
await page.waitForTimeout(200);
await page.screenshot({ path: `${OUT}/412x915-95-card-uiwang.png` });
await page.keyboard.press('Escape');

await page.click('[data-card="a3"]');
await page.waitForSelector('#mcard[open] .mcard-fail');
await page.waitForTimeout(200);
await page.screenshot({ path: `${OUT}/412x915-96-card-fail.png` });
await page.keyboard.press('Escape');
await page.keyboard.press('Escape');

await page.goto(`${BASE}/#records`);
await page.waitForSelector('.card-entry');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/412x915-97-records-card-entry.png` });
await browser.close();
