// 의왕 무인예약·읽을 목록 다시 확인 화면 스크린샷 (412x915). 가짜 계정·가짜 값만 쓴다.
// 먼저 `MOCK=1 npm run dev` 를 띄운 뒤: npx tsx scripts/screenshots-uiwang.ts
// 샘플 책 '작별하지 않는다'(MOCK): 안양 전부 대출중, 의왕 내손 비치중(무인예약), 글로벌 대출중
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:8787';
const OUT = 'docs/screenshots';
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
const page = await ctx.newPage();

async function seed(withUiwang: boolean) {
  await page.evaluate(`(() => {
    const set = (k, v) => localStorage.setItem('ll:v1:' + k, JSON.stringify(v));
    const now = new Date();
    const iso = (d) => d.toISOString().slice(0, 10);
    const t = (n) => iso(new Date(now.getTime() + n * 864e5));
    localStorage.setItem('ll:v1:ui-preview', 'true');
    set('reading', [
      { id: 'r1', title: '소년이 온다', isbn13: '9788936434120', week: null, order: 0, needBy: t(6),
        recheck: { state: 'onLoan', due: t(3), next: t(4), checkedAt: now.toISOString() } },
      { id: 'r2', title: '불편한 편의점', isbn13: '9791161571188', week: null, order: 1, needBy: t(20),
        recheck: { state: 'onLoan', due: t(8), next: t(9), checkedAt: now.toISOString() } },
    ]);
    set('watch', [{ isbn13: '9791168473690', title: '세이노의 가르침', addedAt: now.toISOString() }]);
    const accounts = [
      { id: 'a1', nickname: '엄마', sessionState: 'ok', autoLogin: true, status: { fetchedAt: now.toISOString(), suspendedUntil: null, notes: [], loans: [], interloans: [], reservations: [] } },
    ];
    if (${JSON.stringify(withUiwang)}) accounts.push(
      { id: 'u1', nickname: '엄마(의왕)', site: 'uiwang', sessionState: 'ok', autoLogin: true, status: { fetchedAt: now.toISOString(), suspendedUntil: null, notes: [],
        loans: [{ title: '아몬드', library: '글로벌도서관', loanDate: t(-3), dueDate: t(11), overdueDays: 0, status: '대출중' }],
        interloans: [],
        reservations: [
          { title: '작별하지 않는다', library: '내손글마루도서관', reservedAt: t(0), status: '무인예약 신청', active: true, unmanned: true },
          { title: '긴긴밤', library: '중앙도서관', reservedAt: t(-2), status: '예약중', active: true, pickupBy: null },
        ] } });
    set('accounts', accounts);
    const s = JSON.parse(localStorage.getItem('ll:v1:settings') || '{}');
    s.activeAccountId = 'a1';
    set('settings', s);
  })()`);
}

await page.goto(BASE);
await seed(false);
await page.goto(`${BASE}/#search`);
await page.waitForTimeout(500);
await page.fill('input[name=q]', '9788954682152');
await page.click('button[type=submit]');
await page.waitForSelector('.lib-list', { timeout: 30000 });
await page.waitForTimeout(400);
const uw = page.locator('.lib-row.tap').first();
await uw.scrollIntoViewIfNeeded();
await page.screenshot({ path: `${OUT}/412x915-80-uiwang-status.png` });
// 의왕 계정이 없으면: 계정 추가로 안내
await uw.click();
await page.waitForSelector('#sheet[open]');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/412x915-81-uiwang-no-account.png` });
await page.keyboard.press('Escape');

await seed(true);
await page.reload();
await page.waitForTimeout(400);
await page.fill('input[name=q]', '9788954682152');
await page.click('button[type=submit]');
await page.waitForSelector('.lib-row.tap', { timeout: 30000 });
await page.locator('.lib-row.tap').first().click();
await page.waitForSelector('#sheet[open]');
await page.waitForTimeout(1500);
await page.screenshot({ path: `${OUT}/412x915-82-uiwang-confirm.png` });
await page.keyboard.press('Escape');

await page.click('a[href="#records"]');
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/412x915-83-records-waiting.png`, fullPage: true });
await page.click('[data-acc="pick"][data-id="u1"]');
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/412x915-85-uiwang-account.png` });
await page.click('a[href="#reading"]');
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/412x915-84-reading-recheck.png` });
await browser.close();
