// 읽음 체크·읽은 사람 태그 스크린샷 (412x915). 값은 모두 지어낸 가짜(계정 별명·책·태그).
// 먼저 `MOCK=1 npm run dev` 를 띄운 뒤: npx tsx scripts/screenshots-read-tags.ts
// 시각은 2026-12-17(목) 오전으로 고정
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:8787';
const OUT = 'docs/screenshots';
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
const page = await ctx.newPage();
await page.clock.install({ time: new Date('2026-12-17T10:00:00+09:00') });

await page.goto(BASE);
// page.evaluate 안에서 함수를 만들면 tsx 의 __name 이 없어 깨지므로 값은 여기서 만든다
const data: Record<string, unknown> = {};
{
  const set = (k: string, v: unknown) => (data[k] = v);
  set('settings', { routineWeekday: 2, weekdayV2: true, leadWeeks: 2, defaultPickupId: 'anyang-small-1' });
  const r = (id: string, title: string, week: string | null, needBy: string | null, order: number, done = false) => ({ id, title, week, needBy, order, done });
  set('reading', [
    r('1', '마당을 나온 암탉', '2026-11-30', '2026-12-19', 0, true),
    r('2', '샬롯의 거미줄', '2026-11-30', '2026-12-19', 1),
    r('3', '책 먹는 여우', '2026-12-07', '2026-12-26', 2),
    r('4', '어린 왕자', '2026-12-07', '2026-12-26', 3),
    r('5', '나니아 연대기 1', '2026-12-14', '2027-01-02', 4),
    r('6', '몽실 언니', '2026-12-14', '2027-01-02', 5),
    r('7', '푸른 사자 와니니', '2026-12-21', '2027-01-09', 6),
    r('8', '긴긴밤', '2026-12-21', '2027-01-09', 7),
    r('9', '갈매기의 꿈', '2026-12-28', null, 8),
    r('10', '아직 날짜 안 정한 책', null, null, 9),
  ]);
  const st = (p: Record<string, unknown>) => ({ fetchedAt: '2026-12-17T08:00:00+09:00', loans: [], interloans: [], reservations: [], suspendedUntil: null, notes: [], ...p });
  set('accounts', [
    { id: 'a1', nickname: '엄마', sessionState: 'ok', status: st({
      loans: [
        { title: '샬롯의 거미줄', library: '평촌도서관', loanDate: '2026-12-05', dueDate: '2026-12-19', overdueDays: 0, status: null },
        { title: '수학 귀신', library: '석수도서관', loanDate: '2026-11-28', dueDate: '2026-12-12', overdueDays: 5, status: null },
      ],
      interloans: [{ title: '책 먹는 여우', from: '만안도서관', to: '귀인동 작은도서관', requestedAt: '2026-12-08', status: '도착', active: true, pickupBy: '2026-12-21' }],
    }) },
    { id: 'a2', nickname: '첫째', sessionState: 'ok', status: st({
      loans: [{ title: '어린 왕자', library: '삼덕도서관', loanDate: '2026-12-12', dueDate: '2026-12-26', overdueDays: 0, status: null }],
      interloans: [{ title: '나니아 연대기 1', from: '박달도서관', to: '귀인동 작은도서관', requestedAt: '2026-12-15', status: '신청', active: true }],
      suspendedUntil: '2026-12-24',
    }) },
    { id: 'a3', nickname: '둘째', site: 'uiwang', sessionState: 'ok', status: st({
      loans: [{ title: '구름빵', library: '내손도서관', loanDate: '2026-12-10', dueDate: '2026-12-24', overdueDays: 0, status: null }],
    }) },
  ]);
  const h = (accountId: string, site: string, title: string, library: string, loanDate: string, dueDate: string, returnedAt: string | null, overdueDays = 0) =>
    ({ id: `${accountId}|${title}|${loanDate}`, accountId, site, title, library, loanDate, dueDate, returnedAt, seenAt: '2026-12-17', overdueDays });
  set('loan-history', [
    h('a1', 'anyang', '샬롯의 거미줄', '평촌도서관', '2026-12-05', '2026-12-19', null),
    h('a1', 'anyang', '수학 귀신', '석수도서관', '2026-11-28', '2026-12-12', null, 5),
    h('a2', 'anyang', '어린 왕자', '삼덕도서관', '2026-12-12', '2026-12-26', null),
    h('a3', 'uiwang', '구름빵', '내손도서관', '2026-12-10', '2026-12-24', null),
    h('a1', 'anyang', '마당을 나온 암탉', '비산도서관', '2026-12-01', '2026-12-15', '2026-12-14'),
    h('a2', 'anyang', '어린이 과학 동아리', '만안도서관', '2026-11-15', '2026-11-29', '2026-11-27'),
    h('a3', 'uiwang', '고양이 해결사 깜냥', '글로벌도서관', '2026-11-20', '2026-12-04', '2026-12-03'),
  ]);
  const m = (title: string, read: boolean, tags: string[]) => ({ key: title.replace(/\s/g, ''), title, read, readAt: read ? '2026-12-16' : null, tags, updatedAt: '2026-12-16T10:00:00+09:00' });
  set('read-marks', [m('마당을 나온 암탉', true, ['첫째', '둘째']), m('어린 왕자', true, ['첫째']), m('고양이 해결사 깜냥', true, ['둘째']), m('수학 귀신', false, ['아빠'])]);
  set('read-tags', ['첫째', '둘째', '아빠']);
  set('family-avatars', [{ ids: ['a2'], icon: '아들' }, { ids: ['a3'], icon: '딸' }]);
}
await page.evaluate((d) => {
  localStorage.clear();
  localStorage.setItem('ll:v1:ui-preview', 'true');
  for (const k of Object.keys(d)) localStorage.setItem(`ll:v1:${k}`, JSON.stringify(d[k]));
}, data);
await page.goto(`${BASE}/#records`);
await page.waitForSelector('.read-mark');
await page.locator('.read-mark').first().scrollIntoViewIfNeeded();
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/412x915-95-read-shelf.png` });
await page.locator('.read-mark:not(.on) [data-read="toggle"]').first().click();
await page.waitForSelector('#read-pick[open]');
await page.locator('#read-pick [data-rp-tag="첫째"]').click();
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/412x915-96-read-picker.png` });
await page.locator('#read-pick [data-rp="save"]').click();
await page.goto(`${BASE}/#history`);
await page.waitForSelector('[data-journal]');
await page.screenshot({ path: `${OUT}/journal-books.png` });
await page.locator('[data-journal="people"]').click();
await page.locator('[data-journal="1"]').click();
await page.screenshot({ path: `${OUT}/journal-people.png` });
await page.locator('[data-act="loan-history"]').click();
await page.waitForSelector('#sheet[open]');
await page.locator('#sheet [data-hreader="둘째"]').click();
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/412x915-97-history-reader.png` });
await page.keyboard.press('Escape');
await page.goto(`${BASE}/#reading?view=schedule`);
await page.waitForSelector('.wk-strip');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/412x915-98-schedule-readers.png` });
await page.goto(`${BASE}/#settings`);
await page.locator('[data-act="read-tags"]').click();
await page.waitForSelector('#sheet[open]');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/412x915-99-tag-manager.png` });
await browser.close();
console.log('ok');
