// 읽을 목록 책 · 책 정보 시트의 '다른 방법' 줄 스크린샷 (360·412, 방법 1개·3개·0개). 값은 지어낸 가짜.
// 먼저 `MOCK=1 npm run dev` 를 띄운 뒤: npx tsx scripts/screenshots-other-ways.ts
import { chromium } from 'playwright-core';
import { CASES, openCase, seedOtherWays } from './other-ways-cases.ts';

const BASE = process.env.BASE_URL ?? 'http://localhost:8787';
const OUT = 'docs/screenshots';
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
for (const [w, h] of [[360, 800], [412, 915]] as const) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
  const page = await ctx.newPage();
  await seedOtherWays(page, BASE);
  for (const c of CASES) {
    await openCase(page, BASE, c.title);
    await page.screenshot({ path: `${OUT}/${w}x${h}-b${c.name}-reading-other-ways-${c.name}.png` });
    await page.keyboard.press('Escape');
  }
  await ctx.close();
}
await browser.close();
