// 도서관 목록 배지 정렬·도서관 정보 가운데 다이얼로그(임시 휴관 중복 없음)·여러 권 넣기의 '수업일 없는 책 N권' 칸 스크린샷 (360·412).
// 값은 공개 도서관 정보와 지어낸 책 목록. 먼저 `MOCK=1 npm run dev` 를 띄운 뒤: npx tsx scripts/screenshots-misc.ts
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { searchQuery } from '../src/core/batch.ts';

const BASE = process.env.BASE_URL ?? 'http://localhost:8787';
const OUT = 'docs/screenshots';
const LIST = ['톰 소여의 모험', '생각학교 초등 경제 교과서 1 : 시장경제', '빈센트 반 고흐, 세상을 노랗게 물들이다'];
const byQuery = new Map(LIST.map((t, i) => [searchQuery(t), readFileSync(`tests/fixtures/batch/search-${i + 1}.json`, 'utf8')]));
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
for (const [w, h] of [[360, 800], [412, 915]] as const) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
  const page = await ctx.newPage();
  await page.clock.install({ time: new Date('2026-12-19T15:00:00+09:00') });
  await page.route('**/api/search?**', (route) => route.fulfill({ contentType: 'application/json', body: byQuery.get(new URL(route.request().url()).searchParams.get('q') ?? '') ?? '{"source":"site","candidates":[]}' }));
  await page.route('**/api/availability?**', (route) =>
    route.fulfill({ json: { holdings: [{ libraryId: 'anyang-seoksu', state: 'available' }], advice: { kind: 'interloan', message: '' }, caveats: [], checkedAt: new Date().toISOString(), pickupDecision: { pickupId: 'anyang-small-56', warnings: [] } } }),
  );
  await page.goto(BASE);
  await page.evaluate(`localStorage.clear(); localStorage.setItem('ll:v1:ui-preview', 'true'); localStorage.setItem('ll:v1:settings', JSON.stringify({ weekdayV2: true, myLibraryIds: ['anyang-bisan', 'anyang-keunsaem', 'uiwang-naeson', 'uiwang-global', 'anyang-children', 'anyang-pyeongchon'] }))`);
  // 1) 도서관 목록: 배지 한 세로줄
  await page.goto(`${BASE}/#libraries`);
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/${w}x${h}-c1-libraries-badges.png` });
  // 2) 도서관 정보: 가운데 다이얼로그 (평촌: 임시 휴관 이유, 어린이: 이유 없음, 비산: 보통)
  for (const [id, name] of [['anyang-pyeongchon', 'temp-reason'], ['anyang-children', 'temp'], ['anyang-bisan', 'normal']]) {
    await page.click(`[data-lib="info"][data-id="${id}"]`);
    await page.waitForSelector('#sheet[open]');
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/${w}x${h}-c2-libinfo-${name}.png` });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
  }
  // 3) 여러 권 넣기: 수업일 없는 책이 있으면 그 위에 '한 주에 n권씩', 모두 수업일이 있으면 칸 없음
  await page.goto(`${BASE}/#reading`);
  await page.waitForTimeout(400);
  await page.click('[data-act="batch-paste"]');
  await page.fill('#sheet textarea', LIST.join('\n'));
  await page.click('[data-batch="run"]');
  await page.waitForFunction(() => !document.querySelector('.bcard.is-searching'), null, { timeout: 30000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/${w}x${h}-c3-batch-undated.png` });
  for (let i = 0; i < LIST.length; i++) {
    await page.locator('[data-b="date"]').nth(i).click();
    await page.waitForSelector('#sheet[open]');
    await page.locator('#sheet .sat-grid .chip').nth(3 + i).click();
    await page.waitForTimeout(250);
  }
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: `${OUT}/${w}x${h}-c4-batch-all-dated.png` });
  console.log(w, await page.locator('.bper-row').count());
  await ctx.close();
}
await browser.close();
