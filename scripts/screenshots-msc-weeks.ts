// 학원 커리큘럼: 책 없는 주(빈 칸)·2주 연속 책(둘째 주 항목) 스크린샷 (412x915). 값은 모두 지어낸 가짜.
// 먼저 `MOCK=1 npm run dev` 를 띄운 뒤: npx tsx scripts/screenshots-msc-weeks.ts
// 시각은 2026-12-17(목) 오전으로 고정
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:8787';
const OUT = 'docs/screenshots';
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
const page = await ctx.newPage();
await page.clock.install({ time: new Date('2026-12-17T10:00:00+09:00') });
await page.goto(BASE);

const data: Record<string, unknown> = {};
{
  const set = (k: string, v: unknown) => (data[k] = v);
  set('settings', { routineWeekday: 2, weekdayV2: true, leadWeeks: 2, defaultPickupId: 'anyang-small-1' });
  const src = { kind: 'academy', studentId: 's1' };
  const r = (id: string, title: string, week: string, classDates: string[], order: number, memo: string | null = null) => ({ id, title, week, needBy: classDates[0], classDates, order, source: src, isbn13: `97900000000${id}`, memo });
  set('reading', [
    r('11', '가짜 숲속 친구들', '2026-12-14', ['2027-01-02'], 0),
    // 2주 연속: (1/2)(2/2) → 앱이 둘째 주 항목을 하나 더 만든다
    r('12', '가짜 바다 탐험대', '2026-12-21', ['2027-01-09', '2027-01-16'], 1, '2주 나눠 읽기 · 둘째 주 분은 다른 도서관에서 따로 신청'),
    r('13', '가짜 별빛 기차', '2027-01-04', ['2027-01-23'], 2),
  ]);
  set('students', [
    {
      id: 's1', nickname: '', accountId: null, lastCheckedAt: '2026-12-17T09:00:00+09:00', hash: 'x',
      gaps: [
        { classDate: '2026-12-26', label: '테스트 주간', reason: '이번 주는 테스트 주간이라 책이 없어요' },
        { classDate: '2027-01-30', label: '책 없음', reason: '학원 커리큘럼에 이번 주 책이 없어요' },
      ],
    },
  ]);
  const st = (p: Record<string, unknown>) => ({ fetchedAt: '2026-12-17T08:00:00+09:00', loans: [], interloans: [], reservations: [], suspendedUntil: null, notes: [], ...p });
  set('accounts', [{ id: 'a1', nickname: '엄마', sessionState: 'ok', status: st({ interloans: [{ title: '가짜 숲속 친구들', from: '만안도서관', to: '귀인동 작은도서관', requestedAt: '2026-12-15', status: '신청', active: true }] }) }]);
  set('apply-log', [{ id: 'l1', accountId: 'a1', accountName: '엄마', title: '가짜 숲속 친구들', isbn13: '9790000000011', at: '2026-12-15T10:00:00+09:00', ok: true, kind: 'interloan', libraryName: '만안도서관', pickupName: null, message: '', test: false }]);
}
await page.evaluate((d) => {
  localStorage.clear();
  localStorage.setItem('ll:v1:ui-preview', 'true');
  for (const k of Object.keys(d)) localStorage.setItem(`ll:v1:${k}`, JSON.stringify(d[k]));
}, data);
await page.goto(`${BASE}/#reading`);
await page.waitForSelector('.gap-card');
await page.waitForTimeout(400);
await page.locator('.group').first().scrollIntoViewIfNeeded();
await page.screenshot({ path: `${OUT}/412x915-msc-gap-reading.png`, fullPage: true });
await page.goto(`${BASE}/#reading?view=schedule`);
await page.waitForSelector('.wk-strip');
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/412x915-msc-gap-schedule.png`, fullPage: true });
await browser.close();
