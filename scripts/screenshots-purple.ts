// 퍼플 추천도서 화면 스크린샷 (412x915). 퍼플 응답은 tests/fixtures/purple 의 가짜 목록, 도서관 검색·소장은 가짜 응답.
// 먼저 `MOCK=1 npm run dev` 를 띄운 뒤: npx tsx scripts/screenshots-purple.ts → docs/screenshots/412x915-p*.png
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:8787';
const OUT = 'docs/screenshots';
const fake = JSON.parse(readFileSync('tests/fixtures/purple/recommend-books.json', 'utf8'));

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
const page = await ctx.newPage();
// 도서관 검색: 제목이 'Magic' 이면 없음, 나머지는 같은 제목의 가짜 책 하나
let isbn = 0;
await page.route('**/api/search?**', async (route) => {
  const q = new URL(route.request().url()).searchParams.get('q') ?? '';
  const candidates = /Magic/.test(q) ? [] : [{ title: q, authors: ['Fake Author'], publisher: '예시출판', isbn13: `97900000000${String(++isbn).padStart(2, '0')}`, isbn10: null, thumbnail: null, year: '2020' }];
  await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ source: 'site', candidates }) });
});
let n = 0;
await page.route('**/api/availability?**', async (route) => {
  const k = n++ % 3;
  const holdings = k === 2 ? [{ libraryId: 'uiwang-naeson', state: 'available', earliestDue: null }] : [{ libraryId: 'anyang-seoksu', state: k ? 'onLoan' : 'available', earliestDue: k ? '2026-12-28' : null }];
  await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ holdings, advice: { kind: 'interloan', message: '' }, caveats: [], checkedAt: new Date().toISOString(), pickupDecision: { pickupId: 'anyang-small-56', warnings: [] } }) });
});
await page.route('https://example.invalid/**', (route) => route.abort());
await page.goto(`${BASE}/#reading`);
await page.evaluate(() => {
  localStorage.setItem('ll:v1:ui-preview', 'true');
  localStorage.setItem('ll:v1:purple-accounts', JSON.stringify([{ id: 'p1', nickname: '첫째', autoLogin: true, lastFetchedAt: '2026-12-14T10:00:00.000Z', lastCount: 6 }]));
});
await page.reload();
await page.waitForTimeout(500);
await page.click('[data-ac-tab="purple"]');
await page.waitForTimeout(200);
await page.locator('.academy').scrollIntoViewIfNeeded();
await page.screenshot({ path: `${OUT}/412x915-p1-purple-tab.png` });
await page.click('[data-pp="add"]');
await page.waitForSelector('#sheet[open]');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/412x915-p2-purple-account.png` });
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
await page.evaluate((f) => ((window as unknown as { __purpleFake: unknown }).__purpleFake = f), fake);
await page.click('[data-pp="fetch"]');
await page.waitForFunction(() => !document.querySelector('.bcard.is-searching') && !document.querySelector('.bchip.wait:not([class*=" "])'), null, { timeout: 30000 });
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/412x915-p3-purple-cards.png` });
console.log(await page.locator('.bsummary').textContent());
await browser.close();
