// 가운데 다이얼로그 확인 스크린샷. 먼저 `MOCK=1 npm run dev` 를 띄운 뒤: npx tsx scripts/screenshots-dialog.ts
// 키보드는 앱에서 WebView 높이가 줄어드는 것과 같게 뷰포트 높이를 줄여 흉내 낸다 (412x915 → 412x560, 360x640 → 360x330).
import { chromium, type Page } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:8787';
const OUT = 'docs/screenshots';
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });

async function open(width: number, height: number): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
  const page = await ctx.newPage();
  await page.goto(BASE);
  await page.evaluate(() => {
    localStorage.setItem('ll:v1:ui-preview', 'true');
    localStorage.setItem('ll:v1:reading', JSON.stringify([{ id: 'x1', title: '어린 왕자', week: null, order: 1, isbn13: null, needsChoice: '여러 판이 있어요' }]));
  });
  await page.goto(`${BASE}/#reading`);
  await page.waitForTimeout(500);
  return page;
}

const p = await open(412, 915);
await p.click('[data-ac="add"]');
await p.waitForTimeout(300);
const focused = await p.evaluate(() => (document.activeElement as HTMLInputElement | null)?.name ?? '');
console.log('첫 포커스:', focused);
await p.screenshot({ path: `${OUT}/412x915-95-dialog-student.png` });
// 키보드가 올라온 상태
await p.setViewportSize({ width: 412, height: 560 });
await p.waitForTimeout(300);
await p.screenshot({ path: `${OUT}/412x915-96-dialog-keyboard.png` });
await p.setViewportSize({ width: 412, height: 915 });
// 바깥 누르면 닫힘
await p.mouse.click(10, 10);
await p.waitForTimeout(250);
console.log('바깥 눌러 닫힘:', !(await p.evaluate(() => (document.getElementById('sheet') as HTMLDialogElement).open)));
// 바텀시트 위의 확인 다이얼로그 (판 고르기 → 지우기)
await p.click('[data-ri="choose"]');
await p.waitForTimeout(250);
await p.click('[data-ec="delete"]');
await p.waitForTimeout(250);
await p.screenshot({ path: `${OUT}/412x915-97-dialog-confirm.png` });
await p.keyboard.press('Escape');
await p.waitForTimeout(200);
console.log('Esc 뒤 시트 남음:', await p.evaluate(() => (document.getElementById('sheet') as HTMLDialogElement).open), '확인창 닫힘:', !(await p.evaluate(() => (document.getElementById('ask') as HTMLDialogElement).open)));

// 좁은 폰 + 키보드
const s = await open(360, 640);
await s.click('[data-ac="add"]');
await s.waitForTimeout(200);
await s.setViewportSize({ width: 360, height: 330 });
await s.waitForTimeout(300);
const fit = await s.evaluate(() => {
  const r = document.getElementById('sheet')!.getBoundingClientRect();
  return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight };
});
console.log('360x330 다이얼로그 위치:', fit);
await s.screenshot({ path: `${OUT}/360x640-98-dialog-keyboard.png` });
await browser.close();
