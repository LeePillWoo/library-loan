// 책 정보 팝업 스크린샷 (412x915). 가짜 계정·가짜 값만 쓴다.
// 먼저 `MOCK=1 npm run dev` 를 띄운 뒤: npx tsx scripts/screenshots-bookinfo.ts
// 검색 후보에서 누름 / 읽을 목록에서 누름(의왕 무인예약 샘플) / 내 서재 제목을 누름
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:8787';
const OUT = 'docs/screenshots';
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
const page = await ctx.newPage();

await page.goto(BASE);
await page.evaluate(`(() => {
  localStorage.clear();
  const set = (k, v) => localStorage.setItem('ll:v1:' + k, JSON.stringify(v));
  const now = new Date();
  const t = (n) => new Date(now.getTime() + n * 864e5).toISOString().slice(0, 10);
  localStorage.setItem('ll:v1:ui-preview', 'true');
  set('settings', { myLibraryIds: ['anyang-manan', 'anyang-bisan', 'anyang-seoksu', 'anyang-pyeongchon', 'uiwang-naeson'], defaultPickupId: 'anyang-manan', activeAccountId: 'a1' });
  set('reading', [{ id: 'r1', title: '작별하지 않는다', isbn13: '9788954682152', week: null, order: 0, needBy: t(16) }]);
  set('accounts', [{ id: 'a1', nickname: '엄마', sessionState: 'ok', autoLogin: true, status: { fetchedAt: now.toISOString(), suspendedUntil: null, notes: [],
    loans: [{ title: '불편한 편의점', library: '만안도서관', loanDate: t(-3), dueDate: t(11), overdueDays: 0, status: '대출중' }], interloans: [], reservations: [] } }]);
})()`);

const shot = async (name: string) => {
  await page.waitForTimeout(350);
  await page.screenshot({ path: `${OUT}/412x915-${name}.png` });
};
const close = async () => {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
};

// 1) 검색 후보 → 책 정보
await page.goto(`${BASE}/#search`);
await page.fill('input[name=q]', '한강');
await page.click('#search-form button[type=submit]');
await page.waitForSelector('[data-pick]');
await page.locator('[data-pick]').first().click();
await page.waitForSelector('#sheet[open] .bi-actions');
await shot('a1-bookinfo-search');
await page.locator('#sheet .sheet-body').evaluate((el) => (el.scrollTop = el.scrollHeight));
await shot('a2-bookinfo-search-bottom');
await close();

// 2) 읽을 목록 → 책 정보 (의왕 내손 무인예약, 예약 버튼 없음)
await page.goto(`${BASE}/#reading`);
await page.locator('.item-main', { hasText: '작별하지 않는다' }).click();
await page.waitForSelector('#sheet[open] .bi-actions');
await shot('a3-bookinfo-reading');
// 아래: 카카오 키 없이 /api/bookintro 책소개(출처 표시)
await page.waitForTimeout(600);
await page.locator('#sheet .sheet-body').evaluate((el) => (el.scrollTop = el.scrollHeight));
await page.waitForTimeout(200);
await shot('a7-bookinfo-intro-source');
await page.locator('#sheet .sheet-body').evaluate((el) => (el.scrollTop = 0));
// 버튼 → 기존 확인 화면 (가짜 계정엔 의왕 계정이 없어 '의왕 계정이 필요해요')
await page.locator('#sheet [data-bi-act="0"]').click();
await page.waitForTimeout(300);
await shot('a5-bookinfo-action');
await close();
await shot('a6-reading-list');

// 3) 내 서재 제목 → 책 정보 (제목으로 찾아서)
await page.goto(`${BASE}/#records`);
await page.locator('[data-bi-title]', { hasText: '불편한 편의점' }).first().click();
await page.waitForSelector('#sheet[open] .bi-libs');
await shot('a4-bookinfo-library');
await browser.close();
console.log('ok');
