// 실사용 버그 수정 확인 스크린샷 (412x915): 학생 추가 화면(예시는 옅은 회색), 못 찾은 책 항목 → 지우기.
// 먼저 `MOCK=1 npm run dev` 를 띄운 뒤: npx tsx scripts/screenshots-fixes.ts → docs/screenshots/412x915-9*.png
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:8787';
const OUT = 'docs/screenshots';
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
const page = await ctx.newPage();
await page.goto(BASE);
await page.evaluate(() => {
  localStorage.setItem('ll:v1:ui-preview', 'true');
  // 못 찾은 책(날짜 미정) 항목 — 예전엔 눌러도 지울 수 없던 것
  localStorage.setItem('ll:v1:reading', JSON.stringify([{ id: 'x1', title: '안녕하세요 선생님', week: null, order: 1, isbn13: null, needsChoice: '못 찾은 책이에요. 찾기에서 골라 주세요' }]));
});
await page.goto(`${BASE}/#reading`);
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/412x915-91-reading-unfound.png` });
await page.click('[data-ri="choose"]');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/412x915-92-unfound-sheet.png` });
await page.click('[data-sheet="close"]');
await page.click('[data-ac="add"]');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/412x915-93-student-add.png` });
await page.fill('input[name=name]', '김콩이');
await page.screenshot({ path: `${OUT}/412x915-94-student-add-typed.png` });
await browser.close();
