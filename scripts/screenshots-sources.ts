// 출처 태그(붙여넣기·사진)·책 정보 표지 보강(의왕)·퍼플 판 고르기 스크린샷 (412x915). 모든 책·표지·계정은 지어낸 예시.
// 먼저 `MOCK=1 npm run dev` 를 띄운 뒤: npx tsx scripts/screenshots-sources.ts → docs/screenshots/412x915-src*.png
import { chromium, type Page } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:8787';
const OUT = 'docs/screenshots';
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
const page = await ctx.newPage();

const svg = (bg: string, text: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="170"><rect width="120" height="170" fill="${bg}"/><text x="60" y="70" font-size="15" font-family="sans-serif" text-anchor="middle" fill="#fff">${text
    .split('|')
    .map((t, i) => `<tspan x="60" dy="${i ? 18 : 0}">${t}</tspan>`)
    .join('')}</text></svg>`;
const COVERS: Record<string, string> = {
  '/ed-1.svg': svg('#2f6f8f', 'PANDA|PUZZLE|2004'),
  '/ed-2.svg': svg('#c0553f', 'PANDA|PUZZLE|2002'),
  '/ed-3.svg': svg('#3f7d5a', 'PANDA|PUZZLE|1999'),
  '/uw-cover.svg': svg('#6b8f3f', '콩이의|숲속|도서관'),
};
await page.route('https://example.invalid/**', (route) => {
  const body = COVERS[new URL(route.request().url()).pathname];
  return body ? route.fulfill({ contentType: 'image/svg+xml', body }) : route.abort();
});
const HOLD: Record<string, unknown[]> = {
  '9790000000201': [{ libraryId: 'anyang-manan', state: 'onLoan', earliestDue: '2026-12-29', callNos: ['E 813 R888p'] }],
  '9790000000202': [
    { libraryId: 'anyang-pyeongchon', state: 'available', callNos: ['E 813 R888p c.2'] },
    { libraryId: 'uiwang-global', state: 'available', callNos: ['E 813 R888p'] },
  ],
  '9790000000203': [],
  '9790000000301': [{ libraryId: 'uiwang-global', state: 'available', callNos: ['813.8-콩68ㅅ'] }],
};
await page.route('**/api/availability?**', async (route) => {
  const isbn13 = new URL(route.request().url()).searchParams.get('isbn') ?? '';
  await new Promise((r) => setTimeout(r, 150));
  const holdings = (HOLD[isbn13] ?? []).map((h) => ({ count: 1, ...(h as object) }));
  await route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ isbn13, title: null, holdings, advice: { kind: 'wishBook', message: '' }, caveats: [], checkedAt: new Date().toISOString(), pickupId: 'anyang-small-56', links: { anyangSearch: 'https://example.invalid/search' }, pickupDecision: { pickupId: 'anyang-small-56', warnings: [] } }),
  });
});
await page.route('**/api/cover?**', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ url: 'https://example.invalid/uw-cover.svg', source: '의왕시 도서관' }) }));
await page.route('**/api/bookintro?**', (route) =>
  route.fulfill({ contentType: 'application/json', body: JSON.stringify({ description: '토끼 콩이가 숲속 친구들과 작은 도서관을 꾸리는 이야기. 책을 빌리고 돌려주는 약속을 배우며 함께 자라요.', source: '의왕시 도서관 도서소개 (카카오 제공)', url: 'https://example.invalid/detail' }) }),
);

const reading = [
  { title: '콩이의 숲속 도서관', authors: ['한봄'], isbn13: '9790000000301', source: { kind: 'paste' } },
  { title: '구름 위의 빵집', authors: ['윤다온'], source: { kind: 'photo' }, needBy: '2027-01-09' },
  { title: '달빛 우체국', authors: ['김하늘'], source: { kind: 'academy', studentId: 's' } },
  { title: '여름이 머무는 곳', authors: ['서여름'] },
].map((b, n) => ({ id: 'src' + n, week: '2026-12-21', order: n, ...b }));

const ed = (n: number, publisher: string, year: string) => ({ isbn13: `979000000020${n}`, title: '(The) panda puzzle', authors: ['by Ron Roy'], publisher, year, thumbnail: `https://example.invalid/ed-${n}.svg` });
const book = (title: string, author: string) => ({ kplbn: `FAKE-${title}`, title, author, surname: author.split(' ').pop(), fiction: true, genre: 'Mystery', ar: 2.8, lexile: null, cover: null, kind: 'level', series: [], insertedAt: null });
const weeks = [
  {
    accountId: 'p1',
    week: '2026-12-14',
    fetchedAt: '2026-12-14T02:00:00.000Z',
    entries: [
      {
        book: book('The Panda Puzzle', 'Ron Roy'),
        match: { isbn13: '9790000000201', title: '(The) panda puzzle', authors: ['by Ron Roy'], alt: ['9790000000202'], editions: [ed(1, 'Random House', '2004'), ed(2, 'Stepping Stone', '2002'), ed(3, 'Scholastic', '1999')] },
        status: 'found',
        holdings: [{ libraryId: 'anyang-manan', state: 'onLoan', due: '2026-12-29', callNos: ['E 813 R888p'] }],
      },
    ],
  },
];

async function seed(p: Page) {
  await p.goto(`${BASE}/#reading`);
  await p.evaluate(
    ({ reading, weeks }) => {
      localStorage.setItem('ll:v1:ui-preview', 'true');
      localStorage.setItem('ll:v1:reading', JSON.stringify(reading));
      localStorage.setItem('ll:v1:purple-accounts', JSON.stringify([{ id: 'p1', nickname: '첫째', autoLogin: true, lastFetchedAt: '2026-12-14T02:00:00.000Z', lastCount: 1 }]));
      localStorage.setItem('ll:v1:purple-weeks', JSON.stringify(weeks));
    },
    { reading, weeks },
  );
  await p.reload();
  await p.waitForTimeout(600);
}

await seed(page);
// 1) 읽을 목록: 붙여넣기·사진 칩
await page.evaluate(() => document.querySelector('.reading-card')?.scrollIntoView({ block: 'center' }));
await page.waitForTimeout(200);
await page.screenshot({ path: `${OUT}/412x915-src1-reading-chips.png` });
// 2) 책 정보: 의왕에만 있는 책, 표지·소개를 다른 곳에서 (출처 표시)
await page.locator('.reading-card', { hasText: '콩이의 숲속 도서관' }).locator('[data-ri="info"]').click();
await page.waitForTimeout(1500);
await page.screenshot({ path: `${OUT}/412x915-src2-bookinfo-cover.png` });
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
// 3) 퍼플 카드 '판 3개 · 판 고르기'
await page.click('[data-ac-tab="purple"]');
await page.waitForTimeout(400);
await page.locator('.ped-line').scrollIntoViewIfNeeded();
await page.evaluate(() => document.querySelector('.ped-line')?.scrollIntoView({ block: 'center' }));
await page.screenshot({ path: `${OUT}/412x915-src3-purple-editions.png` });
// 4) 판 고르기 시트 (판마다 소장 칩)
await page.click('[data-ped]');
await page.waitForTimeout(1500);
await page.screenshot({ path: `${OUT}/412x915-src4-purple-edition-sheet.png` });
// 5) 한 판 고름
await page.locator('[data-pe="one"]').nth(1).click();
await page.waitForTimeout(800);
await page.evaluate(() => document.querySelector('.ped-line')?.scrollIntoView({ block: 'center' }));
await page.screenshot({ path: `${OUT}/412x915-src5-purple-edition-picked.png` });
await browser.close();
