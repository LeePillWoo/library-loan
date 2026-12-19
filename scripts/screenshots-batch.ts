// 여러 권 넣기 카드 화면 스크린샷 (412x915). 검색은 tests/fixtures/batch 의 실제 안양 검색 결과(2026-12-19)로 대신한다.
// 먼저 `MOCK=1 npm run dev` 를 띄운 뒤: npx tsx scripts/screenshots-batch.ts → docs/screenshots/412x915-8*.png
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { searchQuery } from '../src/core/batch.ts';

const BASE = process.env.BASE_URL ?? 'http://localhost:8787';
const OUT = 'docs/screenshots';
const LIST = [
  '톰 소여의 모험',
  '생각학교 초등 경제 교과서 1 : 시장경제',
  '빈센트 반 고흐, 세상을 노랗게 물들이다',
  '이주, 왜 고국을 떠날까?',
  '핵 폭발 뒤 최후의 아이들',
  '재미있는 법 이야기',
  '세계 역사 이야기 2 중세편',
  '사기열전',
  '한국사 편지 1',
  '생각이 크는 인문학 10 생명',
  '궁금했어, 에너지',
];
const byQuery = new Map(LIST.map((t, i) => [searchQuery(t), readFileSync(`tests/fixtures/batch/search-${i + 1}.json`, 'utf8')]));

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
const page = await ctx.newPage();
await page.route('**/api/search?**', async (route) => {
  const q = new URL(route.request().url()).searchParams.get('q') ?? '';
  await new Promise((r) => setTimeout(r, 150));
  await route.fulfill({ contentType: 'application/json', body: byQuery.get(q) ?? '{"source":"site","candidates":[]}' });
});
let n = 0;
await page.route('**/api/availability?**', async (route) => {
  // 예시: 번갈아 대출가능 / 모두 대출중 (가짜 소장 정보)
  const ok = n++ % 3 !== 1;
  await route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ holdings: [{ libraryId: 'anyang-seoksu', state: ok ? 'available' : 'onLoan', earliestDue: ok ? null : '2026-12-28' }], advice: { kind: 'interloan', message: '' }, caveats: [], checkedAt: new Date().toISOString(), pickupDecision: { pickupId: 'anyang-small-56', warnings: [] } }),
  });
});
await page.goto(`${BASE}/#reading`);
await page.evaluate(() => localStorage.setItem('ll:v1:ui-preview', 'true'));
await page.reload();
await page.waitForTimeout(500);
await page.click('[data-act="batch-paste"]');
await page.fill('#sheet textarea', [...LIST.map((t, i) => `${i + 1}. ${t}`), '12. 아무도 모르는 지어낸 책 제목'].join('\n'));
await page.click('[data-batch="run"]');
await page.waitForFunction(() => !document.querySelector('.bcard.is-searching') && !document.querySelector('.bchip.wait:not([class*=" "])'), null, { timeout: 30000 });
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/412x915-8a-batch-cards.png` });
await page.screenshot({ path: `${OUT}/412x915-8b-batch-cards-full.png`, fullPage: true });
// 확인 필요만 보기 + 후보 펼침
await page.click('[data-b="filter"]');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/412x915-8c-batch-confirm.png` });
// 날짜 시트
await page.click('[data-b="filter"]');
await page.waitForTimeout(200);
await page.locator('[data-b="date"]').nth(1).click();
await page.waitForSelector('#sheet[open]');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/412x915-8d-batch-date.png` });
await page.locator('#sheet .sat-grid .chip').nth(4).click();
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/412x915-8e-batch-dated.png` });
console.log(await page.locator('.bsummary').textContent());
await browser.close();
