// 퍼플 추천도서 화면 스크린샷 (412x915). 퍼플 응답은 tests/fixtures/purple 의 가짜 목록, 도서관 검색·소장도 가짜 응답.
// 먼저 `MOCK=1 npm run dev` 를 띄운 뒤: npx tsx scripts/screenshots-purple.ts → docs/screenshots/412x915-p*.png, purple-copy-example.txt,
// 인쇄 미리보기 print-purple.pdf/png · print-msc.png, MSC 탭(가짜 학생·책) 412x915-m*.png
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:8787';
const OUT = 'docs/screenshots';
const fake = JSON.parse(readFileSync('tests/fixtures/purple/recommend-books.json', 'utf8'));
// '비슷한 책 찾기' 비교용으로 Magic 책에만 가짜 표지
for (const b of fake.data.list) if (/Magic/.test(b.title ?? '')) b.coverImageUrl = 'https://example.invalid/magic.svg';

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR', permissions: ['clipboard-read', 'clipboard-write'] });
const page = await ctx.newPage();
// 도서관 검색: 'Magic' 은 같은 시리즈 다른 권만 있어서 못 찾음('비슷한 책 찾기'), 나머지는 같은 제목·저자의 가짜 책 하나
let isbn = 0;
const fakeList = fake.data.list as Array<{ title: string; author: string }>;
const authorOf = (q: string) => fakeList.find((b) => b.title && b.title.replace(/\s+/g, ' ').toLowerCase().startsWith(q.toLowerCase().slice(0, 10)))?.author ?? 'Fake Author';
await page.route('**/api/search?**', async (route) => {
  const u = new URL(route.request().url()).searchParams;
  const q = u.get('q') ?? '';
  const candidates = /magic/i.test(q)
    ? u.get('src') === 'uiwang'
      ? []
      : [
          { title: 'Magic tree house. 2, (The)knight at dawn', authors: ['by Mary Pope Osborne ; illustrated by Sal Murdocca'], publisher: 'Random House', isbn13: '9790000000090', isbn10: null, thumbnail: 'https://example.invalid/cand-1.svg', year: '2001' },
          { title: 'Magic tree house : the graphic novel. 1', authors: ['by Mary Pope Osborne'], publisher: 'Random House', isbn13: '9790000000091', isbn10: null, thumbnail: 'https://example.invalid/cand-2.svg', year: '2021' },
        ]
    : [{ title: q, authors: [`by ${authorOf(q)}`], publisher: '예시출판', isbn13: `97900000000${String(++isbn).padStart(2, '0')}`, isbn10: null, thumbnail: null, year: '2020' }];
  await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ source: 'site', candidates }) });
});
// 소장: 책마다 다르게 (가짜 청구기호)
const HOLD: Record<string, unknown[]> = {
  '9790000000001': [
    { libraryId: 'anyang-manan', state: 'available', callNos: ['843-D555t'] },
    { libraryId: 'uiwang-global', state: 'available', callNos: ['E 843 D555t'] },
    { libraryId: 'anyang-pyeongchon', state: 'onLoan', earliestDue: '2026-12-28', callNos: ['843-D555t c.2'] },
  ],
  '9790000000002': [{ libraryId: 'anyang-children', state: 'onLoan', earliestDue: '2027-01-02', callNos: ['813-L798f'] }, { libraryId: 'uiwang-global', state: 'available', callNos: ['E 813 L798f'] }],
  '9790000000003': [],
  '9790000000091': [{ libraryId: 'anyang-manan', state: 'available', callNos: ['E 813 O81m 1'] }],
};
await page.route('**/api/availability?**', async (route) => {
  const isbn13 = new URL(route.request().url()).searchParams.get('isbn') ?? '';
  await new Promise((r) => setTimeout(r, 120));
  await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ isbn13, holdings: HOLD[isbn13] ?? [], advice: { kind: 'wishBook', message: '' }, caveats: [], checkedAt: new Date().toISOString(), pickupDecision: { pickupId: 'anyang-small-56', warnings: [] } }) });
});
// 가짜 표지: 'Magic' 책과 그 후보만 색 상자(제목 글씨), 나머지는 못 받음 → 콩이
const fakeCover = (bg: string, text: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="170"><rect width="120" height="170" fill="${bg}"/><text x="60" y="70" font-size="15" font-family="sans-serif" text-anchor="middle" fill="#fff">${text.split('|').map((t, i) => `<tspan x="60" dy="${i ? 18 : 0}">${t}</tspan>`).join('')}</text></svg>`;
const COVERS: Record<string, string> = { '/purple/cover/1.jpg': fakeCover('#8a5a9e', 'TALE OF|DESPEREAUX'), '/purple/cover/2.jpg': fakeCover('#4f8a3c', 'FROG|AND TOAD'), '/msc/1.svg': fakeCover('#c77d2e', 'CHARLOTTE\'S|WEB'), '/msc/2.svg': fakeCover('#3d6ea8', 'MATILDA'), '/magic.svg': fakeCover('#3f7d5a', 'MAGIC|TREE|HOUSE'), '/cand-1.svg': fakeCover('#2f6f8f', 'MAGIC|TREE HOUSE|#2'), '/cand-2.svg': fakeCover('#c0553f', 'GRAPHIC|NOVEL|#1') };
await page.route('https://example.invalid/**', (route) => {
  const svg = COVERS[new URL(route.request().url()).pathname];
  return svg ? route.fulfill({ contentType: 'image/svg+xml', body: svg }) : route.abort();
});
await page.goto(`${BASE}/#reading`);
const pastBook = (title: string, author: string) => ({ kplbn: `FAKE-${title}`, title, author, surname: author.split(' ').pop(), fiction: true, genre: 'Fantasy', ar: 3.2, lexile: null, cover: null, kind: 'level', series: [], insertedAt: null });
const pastWeeks = [{ accountId: 'p1', week: '2026-12-07', fetchedAt: '2026-12-07T02:00:00.000Z', entries: [{ book: pastBook('Charlotte\u2019s Web', 'E. B. White'), match: null, status: 'found', holdings: [{ libraryId: 'anyang-seoksu', state: 'available', due: null, callNos: ['813-W587c'] }] }, { book: pastBook('Matilda', 'Roald Dahl'), match: null, status: 'found', holdings: [] }] }];
await page.evaluate((weeks) => {
  localStorage.setItem('ll:v1:ui-preview', 'true');
  localStorage.setItem('ll:v1:purple-accounts', JSON.stringify([{ id: 'p1', nickname: '첫째', autoLogin: true, lastFetchedAt: '2026-12-14T02:00:00.000Z', lastCount: 6 }]));
  localStorage.setItem('ll:v1:purple-weeks', JSON.stringify(weeks));
  const s = JSON.parse(localStorage.getItem('ll:v1:settings') ?? '{}');
  localStorage.setItem('ll:v1:settings', JSON.stringify({ ...s, myLibraryIds: ['uiwang-global', 'anyang-manan'] }));
}, pastWeeks);
await page.reload();
await page.waitForTimeout(500);
await page.click('[data-ac-tab="purple"]');
await page.evaluate((f) => ((window as unknown as { __purpleFake: unknown }).__purpleFake = f), fake);
await page.click('[data-pp="fetch-all"]');
await page.waitForFunction(() => !document.querySelector('[data-pp="fetch-all"][disabled]'), null, { timeout: 30000 });
await page.waitForTimeout(600);
await page.locator('.academy').scrollIntoViewIfNeeded();
await page.evaluate(() => document.querySelector('.seg-tabs')?.scrollIntoView({ block: 'start' }));
await page.evaluate(() => window.scrollBy(0, -80));
await page.screenshot({ path: `${OUT}/412x915-p4-purple-week.png` });
// 배지 펼침
await page.locator('.pbadge').first().click();
await page.waitForTimeout(200);
await page.evaluate(() => document.querySelector('.pbadge')?.scrollIntoView({ block: 'center' }));
await page.screenshot({ path: `${OUT}/412x915-p5-purple-badge-open.png` });
// 지난 추천 펼침
await page.evaluate(() => {
  const d = document.querySelector<HTMLDetailsElement>('.ppast');
  if (d) d.open = true;
  d?.querySelector<HTMLDetailsElement>('.ppast-week')?.setAttribute('open', '');
  d?.scrollIntoView({ block: 'start' });
  window.scrollBy(0, -80);
});
await page.waitForTimeout(200);
await page.screenshot({ path: `${OUT}/412x915-p6-purple-past.png` });
// 비슷한 책 찾기 → 고르기
await page.evaluate(() => {
  const d = document.querySelector<HTMLDetailsElement>('.ppast');
  if (d) d.open = false;
});
await page.locator('.pbook', { hasText: 'Magic Tree House' }).locator('[data-psim]').click();
await page.waitForTimeout(1200);
await page.screenshot({ path: `${OUT}/412x915-p9-purple-similar.png` });
await page.click('[data-ps="pick"]');
await page.waitForTimeout(800);
await page.locator('.pbook', { hasText: 'Magic Tree House' }).scrollIntoViewIfNeeded();
await page.waitForTimeout(200);
await page.screenshot({ path: `${OUT}/412x915-p10-purple-picked.png` });
// 텍스트로 보기 → 팝업 안 [복사]
await page.evaluate(() => document.querySelector('.seg-tabs')?.scrollIntoView({ block: 'start' }));
await page.evaluate(() => window.scrollBy(0, -80));
await page.click('[data-pp="text"]');
await page.waitForSelector('#sheet[open] .tp-text');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/412x915-p7-purple-text-popup.png` });
await page.click('#sheet [data-tp="copy"]');
await page.waitForTimeout(400);
const text = await page.evaluate(() => navigator.clipboard.readText());
writeFileSync(`${OUT}/purple-copy-example.txt`, text);
await page.screenshot({ path: `${OUT}/412x915-p8-purple-copied-toast.png` });
await page.keyboard.press('Escape');
// 인쇄: 브라우저 인쇄 창 대신 같은 인쇄 CSS 로 PDF·PNG (A4)
async function printPreview(selector: string, name: string) {
  await page.evaluate(() => (window.print = () => {}));
  await page.click(selector);
  await page.waitForSelector('#print-books', { state: 'attached' });
  await page.waitForTimeout(800);
  await page.pdf({ path: `${OUT}/${name}.pdf`, format: 'A4', printBackground: true, preferCSSPageSize: true });
  await page.emulateMedia({ media: 'print' });
  const vp = page.viewportSize()!;
  await page.setViewportSize({ width: 794, height: 1123 });
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
  await page.emulateMedia({ media: 'screen' });
  await page.setViewportSize(vp);
}
await printPreview('[data-pp="print"]', 'print-purple');

// MSC 탭: 가짜 학생 1명(이름 없음) + 학원 책 + 책 없는 주
// tsx 가 함수에 __name 을 끼워 넣어 브라우저에서 깨지므로 문자열로 넘긴다
await page.evaluate(`(() => {
  const iso = (d) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  const sat = (n) => {
    const d = new Date();
    d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7) + 7 * n);
    return iso(d);
  };
  const src = { kind: 'academy', studentId: 's1' };
  const reading = JSON.parse(localStorage.getItem('ll:v1:reading') ?? '[]');
  localStorage.setItem('ll:v1:reading', JSON.stringify([
    ...reading,
    { id: 'm1', title: "Charlotte's Web", authors: ['E. B. White'], needBy: sat(0), week: null, order: 100, source: src, cover: 'https://example.invalid/msc/1.svg' },
    { id: 'm2', title: 'Matilda', authors: ['Roald Dahl'], needBy: sat(1), week: null, order: 101, source: src, cover: 'https://example.invalid/msc/2.svg' },
    { id: 'm3', title: 'Frog and Toad Together', authors: ['Arnold Lobel'], needBy: sat(3), week: null, order: 102, source: src },
  ]));
  localStorage.setItem('ll:v1:students', JSON.stringify([{ id: 's1', nickname: '', accountId: null, lastCheckedAt: new Date().toISOString(), gaps: [{ classDate: sat(2), label: '테스트 주간', reason: '이번 주는 테스트 주간이라 책이 없어요' }] }]));
})()`);
await page.reload();
await page.waitForTimeout(600);
await page.click('[data-ac-tab="msc"]');
await page.waitForTimeout(400);
await page.evaluate(() => document.querySelector('.seg-tabs')?.scrollIntoView({ block: 'start' }));
await page.evaluate(() => window.scrollBy(0, -80));
await page.screenshot({ path: `${OUT}/412x915-m1-msc-tab.png` });
await page.click('[data-ac="text"]');
await page.waitForSelector('#sheet[open] .tp-text');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/412x915-m2-msc-text-popup.png` });
await page.keyboard.press('Escape');
await printPreview('[data-ac="print"]', 'print-msc');
console.log(text);
await browser.close();
