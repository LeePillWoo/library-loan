// 의왕 내 서재 동작(반납 연기·예약 취소·무인예약 취소)과 의왕 규정 숫자 스크린샷 (412x915). 가짜 계정·가짜 값만 쓴다.
// 먼저 `MOCK=1 npm run dev` 를 띄운 뒤: npx tsx scripts/screenshots-uiwang-actions.ts
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:8787';
const OUT = 'docs/screenshots';
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
const page = await ctx.newPage();

await page.goto(BASE);
await page.evaluate(`(() => {
  const set = (k, v) => localStorage.setItem('ll:v1:' + k, JSON.stringify(v));
  const now = new Date();
  const iso = (d) => d.toISOString().slice(0, 10);
  const t = (n) => iso(new Date(now.getTime() + n * 864e5));
  localStorage.setItem('ll:v1:ui-preview', 'true');
  set('accounts', [
    { id: 'a1', nickname: '엄마', sessionState: 'ok', autoLogin: true, status: { fetchedAt: now.toISOString(), suspendedUntil: null, notes: [], loans: [], interloans: [], reservations: [] } },
    { id: 'u1', nickname: '첫째', site: 'uiwang', sessionState: 'ok', autoLogin: true, status: { fetchedAt: now.toISOString(), suspendedUntil: null, notes: [],
      loans: [
        { title: '구름빵', library: '내손글마루', loanDate: t(-9), dueDate: t(5), overdueDays: 0, status: '대출' },
        { title: '만복이네 떡집', library: '글로벌', loanDate: t(-16), dueDate: t(5), overdueDays: 0, status: '반납연기' },
        { title: '이상한 과자 가게 전천당 1', library: '중앙책마루', loanDate: t(0), dueDate: t(14), overdueDays: 0, status: '대출' },
      ],
      interloans: [],
      reservations: [
        { title: '긴긴밤', library: '글로벌', reservedAt: t(0), status: '신청', active: true, unmanned: true },
        { title: '푸른 사자 와니니', library: '내손글마루', reservedAt: t(-1), status: '투입완료', active: true, unmanned: true },
        { title: '마당을 나온 암탉', library: '중앙책마루', reservedAt: t(-4), status: '예약중(1순위)', active: true },
      ] } },
  ]);
  const s = JSON.parse(localStorage.getItem('ll:v1:settings') || '{}');
  s.activeAccountId = 'u1';
  set('settings', s);
})()`);
await page.goto(`${BASE}/#home`);
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/412x915-120-uiwang-home-tiles.png` });
await page.goto(`${BASE}/#records`);
await page.waitForTimeout(800);
await page.locator('.big-figures').first().scrollIntoViewIfNeeded();
await page.screenshot({ path: `${OUT}/412x915-121-uiwang-figures.png` });
await page.locator('[data-my="renew"]').first().scrollIntoViewIfNeeded();
await page.evaluate('window.scrollBy(0, 120)');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/412x915-122-uiwang-shelf-actions.png` });
await page.locator('[data-my="cancelReservation"]').first().scrollIntoViewIfNeeded();
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/412x915-123-uiwang-shelf-cancel.png` });
await browser.close();
console.log('ok');
