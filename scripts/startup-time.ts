// 앱 시작 → 첫 화면까지 시간 (중급 폰 흉내: CPU 4배 느리게, 412x915). TAB=libraries 로 도서관 탭. 먼저 `MOCK=1 npm run dev` 를 띄운 뒤: npx tsx scripts/startup-time.ts
// 앱(main.ts recordStartup)이 첫 render 직후 performance.now() 를 'll:v1:startup-ms' 에 남긴다. 실기기 값은 설정 > 디버그 카드에 보인다.
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:8787';
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.CPU ?? 4) });
await page.goto(`${BASE}/#${process.env.TAB ?? "reading"}`); // TAB=libraries 면 도서관 목록(오늘 열었는지 배지)부터
// 읽을 목록 40권·가짜 계정이 있는 상태로
await page.evaluate(() => {
  localStorage.setItem('ll:v1:ui-preview', 'true');
  localStorage.setItem('ll:v1:reading', JSON.stringify(Array.from({ length: 40 }, (_, i) => ({ id: `r${i}`, title: `가짜 책 ${i}`, order: i, week: null }))));
  localStorage.removeItem('ll:v1:startup-ms');
});
for (let i = 0; i < 6; i++) {
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(300);
}
const ms = await page.evaluate(() => JSON.parse(localStorage.getItem('ll:v1:startup-ms') ?? '[]') as number[]);
const sorted = [...ms].sort((a, b) => a - b);
console.log(`CPU x${process.env.CPU ?? 4} · 첫 화면 ${ms.join(', ')} ms · 가운데값 ${sorted[Math.floor(sorted.length / 2)]} ms`);
await browser.close();
