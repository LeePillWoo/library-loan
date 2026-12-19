// 안양 대출예약 화면 스크린샷 (412x915). 가짜 계정·가짜 소장 값만 쓴다 (도서관 사이트에 묻지 않음).
// 먼저 `MOCK=1 npm run dev` 를 띄운 뒤: npx tsx scripts/screenshots-anyang-reserve.ts
// 책 '샘플 동화'(지어낸 ISBN): 석수 대출가능(상호대차), 호계·만안 대출중(예약 칩), 범계스마트 대출중(예약불가 → 칩 아님)
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:8787';
const OUT = 'docs/screenshots';
const ISBN = '9790000000400';
const PICKUP = 'anyang-small-56';
const copy = (bookKey: string, regNo: string, state: string, dueDate: string | null, reserve: boolean, reservations = 0) => ({ bookKey, regNo, state, dueDate, reservations, callNo: '813.8-샘76ㅅ', interloan: state === 'available', reserve });
const t = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const availability = {
  isbn13: ISBN,
  title: null,
  holdings: [
    { libraryId: 'anyang-seoksu', state: 'available', copies: 1, availableCopies: 1, items: [copy('900001', 'EM0000900001', 'available', null, false)] },
    { libraryId: 'anyang-hogye', state: 'onLoan', copies: 2, availableCopies: 0, earliestDue: t(4), waiting: 0, items: [copy('900002', 'EM0000900002', 'onLoan', t(4), true), copy('900003', 'EM0000900003', 'onLoan', t(9), true, 1)] },
    { libraryId: 'anyang-manan', state: 'onLoan', copies: 1, availableCopies: 0, earliestDue: t(6), waiting: 1, items: [copy('900004', 'EM0000900004', 'onLoan', t(6), true, 1)] },
    { libraryId: 'anyang-beomgye-smart', state: 'onLoan', copies: 1, availableCopies: 0, earliestDue: t(2) },
  ],
  uiwangChecked: false,
  advice: { kind: 'interloan', sourceLibraryIds: ['anyang-seoksu'], pickupId: PICKUP, message: '석수도서관에 대출가능.' },
  pickupId: PICKUP,
  pickupDecision: { pickupId: PICKUP, warnings: [] },
  links: { anyangSearch: 'https://lib.anyang.go.kr/', uiwangSearch: null, wishBook: 'https://lib.anyang.go.kr/', chaekbada: 'https://www.nl.go.kr/' },
  source: 'mock',
  checkedAt: new Date().toISOString(),
  caveats: [],
};

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
const page = await ctx.newPage();
await page.route('**/api/search**', (r) => r.fulfill({ json: { source: 'mock', candidates: [{ title: '샘플 동화', authors: ['김예시'], publisher: '예시출판', isbn13: ISBN, isbn10: null, thumbnail: null, year: '2024' }] } }));
await page.route('**/api/availability**', (r) => r.fulfill({ json: availability }));
await page.route('**/api/bookintro**', (r) => r.fulfill({ json: { description: null, source: null, url: null } }));
await page.goto(BASE);
await page.evaluate(`(() => {
  localStorage.clear();
  localStorage.setItem('ll:v1:ui-preview', 'true');
  const set = (k, v) => localStorage.setItem('ll:v1:' + k, JSON.stringify(v));
  const now = new Date().toISOString();
  const st = (reservations) => ({ fetchedAt: now, suspendedUntil: null, notes: [], loans: [], interloans: [], reservations });
  set('settings', { weekdayV2: true, defaultPickupId: '${PICKUP}', myLibraryIds: ['anyang-seoksu', 'anyang-hogye', 'anyang-manan', 'anyang-beomgye-smart'], activeAccountId: 'a1' });
  set('accounts', [
    { id: 'a1', nickname: '엄마', sessionState: 'ok', autoLogin: true, status: st([{ title: '예시 그림책', library: '만안도서관', reservedAt: '${t(-2)}', status: '예약중', active: true }]) },
    { id: 'a2', nickname: '첫째', sessionState: 'ok', status: st([]) },
    { id: 'a3', nickname: '둘째', sessionState: 'ok', status: st([{ title: '가', active: true, status: '예약중' }, { title: '나', active: true, status: '예약중' }]) },
  ]);
})()`);
await page.goto(`${BASE}/#search`);
await page.waitForTimeout(400);
await page.fill('input[name=q]', ISBN);
await page.click('button[type=submit]');
await page.waitForSelector('[data-ay]', { timeout: 30000 });
await page.waitForTimeout(400);
await page.locator('[data-ay]').first().scrollIntoViewIfNeeded();
await page.screenshot({ path: `${OUT}/412x915-90-anyang-reserve-chips.png` });
await page.locator('[data-ay]').first().click();
await page.waitForSelector('#sheet[open] [data-ay-act]');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/412x915-91-anyang-reserve-sheet.png` });
// 예약 다 쓴 가족을 고르면 막힘
await page.click('[data-ay-acc="a3"]');
await page.waitForTimeout(200);
await page.screenshot({ path: `${OUT}/412x915-92-anyang-reserve-limit.png` });
await page.keyboard.press('Escape');
// 책 정보 시트에서도 대출중 줄을 누르면 같은 시트
await page.click('[data-act="book-info"]');
await page.waitForSelector('#sheet[open] [data-bi-row]');
await page.waitForTimeout(300);
await page.locator('#sheet [data-bi-row]').first().scrollIntoViewIfNeeded();
await page.screenshot({ path: `${OUT}/412x915-93-bookinfo-reserve-rows.png` });
await browser.close();
