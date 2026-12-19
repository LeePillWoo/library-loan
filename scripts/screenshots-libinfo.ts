// 도서관 정보 자동 갱신 화면 스크린샷 (412x915): 도서관 목록 배지, 도서관 정보 시트, 내 도서관 휴관 알림, 직접 빌리러 가기.
// 먼저 `MOCK=1 npm run dev` 를 띄운 뒤: npx tsx scripts/screenshots-libinfo.ts
// 샘플(MOCK): 석수 오늘 휴관(공사)·사흘 뒤 휴관, 의왕 내손 좌표·운영 시간. 시각은 토요일 오후 4:20 으로 고정(곧 닫음·영업중이 보이게)
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:8787';
const OUT = 'docs/screenshots';
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
const page = await ctx.newPage();
const now = new Date();
const sat = new Date(now);
sat.setDate(now.getDate() + ((6 - now.getDay() + 7) % 7));
sat.setHours(16, 20, 0, 0);
await page.clock.install({ time: sat });

await page.goto(BASE);
await page.evaluate(() => {
  localStorage.clear();
  const s = { myLibraryIds: ['anyang-seoksu', 'anyang-manan', 'uiwang-naeson'], defaultPickupId: 'anyang-small-1' };
  localStorage.setItem('ll:v1:settings', JSON.stringify(s));
});
await page.goto(`${BASE}/#libraries`);
await page.waitForSelector('.lib-open');
await page.waitForTimeout(1500); // 뒤에서 /api/libinfo 받고 다시 그림
await page.reload();
await page.waitForSelector('.open-chip');
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/412x915-60-libraries-status.png` });

await page.locator('.lib-open', { hasText: '석수도서관' }).first().click();
await page.waitForSelector('#sheet[open]');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/412x915-61-library-sheet.png` });
await page.locator('#sheet .sheet-body').evaluate((el) => (el.scrollTop = el.scrollHeight));
await page.waitForTimeout(200);
await page.screenshot({ path: `${OUT}/412x915-62-library-sheet-notices.png` });
await page.keyboard.press('Escape');

await page.locator('.lib-open', { hasText: '내손도서관' }).first().click();
await page.waitForSelector('#sheet[open]');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/412x915-63-uiwang-library-sheet.png` });
await page.keyboard.press('Escape');

// 내 도서관 휴관 알림 (내 서재 탭 알림함)
await page.goto(`${BASE}/#records`);
await page.waitForTimeout(600);
const n = page.locator('.notice-list').first();
if (await n.count()) await n.scrollIntoViewIfNeeded();
await page.screenshot({ path: `${OUT}/412x915-64-closure-notice.png` });
// 직접 빌리러 가기 (찾기 결과 → 대출가능한 도서관을 지금 열린 곳부터)
await page.goto(`${BASE}/#search`);
await page.waitForTimeout(400);
await page.fill('input[name=q]', '9788936434120');
await page.click('button[type=submit]');
await page.waitForSelector('[data-act="walk-in"]', { timeout: 30000 });
await page.click('[data-act="walk-in"]');
await page.waitForSelector('#sheet[open]');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/412x915-65-walk-in.png` });
await browser.close();
console.log('ok');
