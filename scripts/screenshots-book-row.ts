// 책 한 줄 공용(book-row)·끌어 옮기기 스크린샷 (412x915). 값은 모두 지어낸 가짜(계정 별명·책·표지).
// 먼저 `MOCK=1 npm run dev` 를 띄운 뒤: npx tsx scripts/screenshots-book-row.ts → docs/screenshots/412x915-b*.png
// 표지: example.invalid 의 가짜 색 상자 몇 개, 나머지는 못 받음 → 콩이. 시각은 2026-12-17(목) 오전으로 고정
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:8787';
const OUT = 'docs/screenshots';
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
const page = await ctx.newPage();
await page.clock.install({ time: new Date('2026-12-17T10:00:00+09:00') });
const box = (bg: string, text: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="170"><rect width="120" height="170" fill="${bg}"/><rect x="10" y="10" width="100" height="150" fill="none" stroke="#fff8" stroke-width="2"/><text x="60" y="80" font-size="16" font-family="sans-serif" text-anchor="middle" fill="#fff">${text}</text></svg>`;
const COVERS: Record<string, string> = { '/c1.svg': box('#4f9d84', '암탉'), '/c2.svg': box('#e0886e', '거미줄'), '/c3.svg': box('#d9a93a', '여우'), '/c4.svg': box('#6c8fc7', '왕자') };
await page.route('https://example.invalid/**', (route) => {
  const svg = COVERS[new URL(route.request().url()).pathname];
  return svg ? route.fulfill({ contentType: 'image/svg+xml', body: svg }) : route.abort();
});

await page.goto(BASE);
const data: Record<string, unknown> = {};
{
  const set = (k: string, v: unknown) => (data[k] = v);
  set('settings', { routineWeekday: 2, weekdayV2: true, leadWeeks: 2, defaultPickupId: 'anyang-small-1' });
  const cv = (n: number) => `https://example.invalid/c${n}.svg`;
  const r = (id: string, title: string, week: string | null, needBy: string | null, order: number, cover: string | null, done = false) => ({ id, title, week, needBy, order, done, cover, isbn13: `97900000001${id.padStart(2, '0')}` });
  set('reading', [
    r('1', '마당을 나온 암탉', '2026-12-14', '2027-01-02', 0, cv(1)),
    r('2', '샬롯의 거미줄', '2026-12-14', '2027-01-02', 1, cv(2)),
    r('3', '책 먹는 여우', '2026-12-14', '2027-01-02', 2, cv(3)),
    r('4', '어린 왕자', '2026-12-21', '2027-01-09', 3, cv(4)),
    r('5', '표지 없는 책', '2026-12-21', '2027-01-09', 4, null),
    r('6', '표지를 못 받는 책', '2026-12-21', '2027-01-09', 5, 'https://example.invalid/broken.jpg'),
  ]);
  const st = (p: Record<string, unknown>) => ({ fetchedAt: '2026-12-17T08:00:00+09:00', loans: [], interloans: [], reservations: [], suspendedUntil: null, notes: [], ...p });
  set('accounts', [
    { id: 'a1', nickname: '엄마', sessionState: 'ok', status: st({ loans: [{ title: '샬롯의 거미줄', library: '평촌도서관', loanDate: '2026-12-05', dueDate: '2026-12-19', overdueDays: 0, status: null }] }) },
    { id: 'a2', nickname: '첫째', sessionState: 'ok', status: st({ loans: [{ title: '어린 왕자', library: '삼덕도서관', loanDate: '2026-12-12', dueDate: '2026-12-26', overdueDays: 0, status: null }] }) },
  ]);
  const h = (accountId: string, title: string, library: string, loanDate: string, dueDate: string, returnedAt: string | null) =>
    ({ id: `${accountId}|${title}|${loanDate}`, accountId, site: 'anyang', title, library, loanDate, dueDate, returnedAt, seenAt: '2026-12-17', overdueDays: 0 });
  set('loan-history', [
    h('a1', '샬롯의 거미줄', '평촌도서관', '2026-12-05', '2026-12-19', null),
    h('a2', '어린 왕자', '삼덕도서관', '2026-12-12', '2026-12-26', null),
    h('a1', '마당을 나온 암탉', '비산도서관', '2026-12-01', '2026-12-15', '2026-12-14'),
    h('a2', '도서관 기록만 있는 책', '만안도서관', '2026-11-15', '2026-11-29', '2026-11-27'),
  ]);
  set('auto-runs', [{
    week: '2026-12-14', ranAt: '2026-12-15T09:00:00+09:00', test: false, summary: '3권 중 2권 신청, 1권은 직접 빌리기 안내', statuses: {}, needLogin: [],
    rows: [
      { itemId: '1', title: '마당을 나온 암탉', isbn13: '9790000000101', done: 'applied', note: '', accountId: 'a1', libraryName: '평촌도서관' },
      { itemId: '2', title: '샬롯의 거미줄', isbn13: '9790000000102', done: 'applied', note: '', accountId: 'a2', libraryName: '석수도서관' },
      { itemId: '5', title: '표지 없는 책', isbn13: '9790000000105', done: 'walkIn', note: '상호대차 안 되는 책', reason: '이 책은 상호대차를 할 수 없어요', guide: { text: '만안도서관에 가서 바로 빌릴 수 있어요', detail: '오늘 18시까지' } },
    ],
  }]);
}
await page.evaluate((d) => {
  localStorage.clear();
  localStorage.setItem('ll:v1:ui-preview', 'true');
  for (const k of Object.keys(d)) localStorage.setItem(`ll:v1:${k}`, JSON.stringify(d[k]));
}, data);
const sheetShot = async (name: string) => {
  await page.waitForSelector('#sheet[open]');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/412x915-${name}.png` });
};

// 1) 스케줄: 표지·제목 → 책 정보, 단계 줄 → 진행 기록
await page.goto(`${BASE}/#reading?view=schedule`);
await page.waitForSelector('.wk-strip');
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/412x915-b1-schedule.png` });
await page.locator('.sched-main').nth(4).click();
await sheetShot('b2-schedule-bookinfo');
await page.keyboard.press('Escape');

// 2) 가족 대출 이력: 표지(없으면 콩이)·제목을 누르면 책 정보
await page.goto(`${BASE}/#records`);
await page.waitForSelector('[data-act="loan-history"]');
await page.locator('[data-act="loan-history"]').click();
await sheetShot('b3-history');
await page.locator('#sheet .hist-row .bk-row-title').first().click();
await sheetShot('b4-history-bookinfo');
await page.keyboard.press('Escape');

// 3) 자동 신청 결과
await page.goto(`${BASE}/#records`);
await page.waitForSelector('[data-act="autorun-result"]');
await page.locator('[data-act="autorun-result"]').click();
await sheetShot('b5-autorun-result');
await page.keyboard.press('Escape');

// 4) 읽을 목록: 길게 눌러 끌기 (떠오른 카드, 다른 카드가 비켜 줌)
await page.goto(`${BASE}/#reading`);
await page.waitForSelector('.reading-card');
await page.waitForTimeout(400);
const first = page.locator('.reading-card .item-main').first();
await first.evaluate((el) => el.scrollIntoView({ block: 'center' }));
await page.waitForTimeout(200);
const b = (await first.boundingBox())!;
await page.mouse.move(b.x + 60, b.y + b.height / 2);
await page.mouse.down();
await page.waitForTimeout(600);
await page.mouse.move(b.x + 64, b.y + b.height / 2 + 40, { steps: 4 });
await page.mouse.move(b.x + 66, b.y + b.height * 1.75, { steps: 6 });
await page.waitForTimeout(250);
await page.screenshot({ path: `${OUT}/412x915-b6-reading-drag.png` });
await page.mouse.up();
await page.waitForTimeout(300);
const order = await page.evaluate(() => (JSON.parse(localStorage.getItem('ll:v1:reading') ?? '[]') as { id: string; order: number }[]).sort((a, b) => a.order - b.order).map((i) => i.id).join(','));
if (!order.startsWith('2,1')) throw new Error(`끌어 옮기기 뒤 순서가 이상해요: ${order}`);
await page.screenshot({ path: `${OUT}/412x915-b7-reading-dropped.png` });
// 길게 눌렀다가 움직이지 않고 떼면 선택 모드
const second = (await page.locator('.reading-card .item-main').nth(1).boundingBox())!;
await page.mouse.move(second.x + 60, second.y + second.height / 2);
await page.mouse.down();
await page.waitForTimeout(650);
await page.mouse.up();
await page.waitForTimeout(200);
if (!(await page.locator('.selecting').count())) throw new Error('길게 눌러도 선택 모드가 안 됐어요');
if ((await page.locator('.item-main[aria-pressed="true"]').count()) !== 1) throw new Error('길게 누른 책이 골라지지 않았어요');

// 5) 직접 빌리러 가기: 맨 위 책 한 줄(표지·제목 → 책 정보)
await page.goto(`${BASE}/#search`);
await page.waitForTimeout(400);
await page.fill('input[name=q]', '9788936434120');
await page.click('button[type=submit]');
await page.waitForSelector('[data-act="walk-in"]', { timeout: 30000 });
await page.click('[data-act="walk-in"]');
await sheetShot('b8-walk-in');
await browser.close();
console.log('ok', order);
