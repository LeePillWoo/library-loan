// 자동 신청 결과·알림 꺼짐 안내 스크린샷 (412x915). 가짜 계정·가짜 값만 쓴다.
// 먼저 `MOCK=1 npm run dev` 를 띄운 뒤: npx tsx scripts/screenshots-autorun.ts
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:8787';
const OUT = process.env.OUT ?? 'docs/screenshots';
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
const page = await ctx.newPage();
await page.goto(BASE);
await page.evaluate(`(() => {
  const set = (k, v) => localStorage.setItem('ll:v1:' + k, JSON.stringify(v));
  const now = new Date();
  localStorage.setItem('ll:v1:ui-preview', 'true');
  const mon = new Date(now); mon.setDate(now.getDate() - (now.getDay() + 6) % 7);
  const week = mon.getFullYear() + '-' + String(mon.getMonth() + 1).padStart(2, '0') + '-' + String(mon.getDate()).padStart(2, '0');
  set('accounts', [{ id: 'a1', nickname: '엄마', sessionState: 'ok', autoLogin: true, status: { fetchedAt: now.toISOString(), suspendedUntil: null, notes: [], loans: [], interloans: [], reservations: [] } }]);
  set('auto-runs', [
    { week, ranAt: now.toISOString(), test: false, summary: '2권은 다음 주로', statuses: {}, needLogin: [], rows: [
      { itemId: 'x', title: '가짜 책 하나', isbn13: null, done: 'deferred', note: '모두 대출중, 12/28쯤 반납 예정' },
      { itemId: 'y', title: '가짜 책 둘', isbn13: null, done: 'unmanned', note: '', accountId: 'a1', libraryName: '내손도서관' } ] },
    { week: week + ':error', ranAt: new Date(now - 864e5).toISOString(), test: false, summary: '상호대차 못 했어요 · 도서관 사이트에 연결이 안 됐어요', statuses: {}, needLogin: [], rows: [] },
  ]);
  const s = JSON.parse(localStorage.getItem('ll:v1:settings') || '{}');
  s.activeAccountId = 'a1'; s.autoApply = { a1: { enabled: true, maxPerRun: 2, whenAllOnLoan: 'defer' } };
  set('settings', s);
})()`);
await page.goto(`${BASE}/#records`);
await page.reload();
await page.waitForSelector('[data-act="autorun-result"]', { timeout: 15000 });
await page.screenshot({ path: `${OUT}/412x915-96-autorun-card.png`, fullPage: true });
await page.click('[data-act="autorun-result"]');
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}/412x915-97-autorun-sheet.png` });
await browser.close();
console.log('ok');
