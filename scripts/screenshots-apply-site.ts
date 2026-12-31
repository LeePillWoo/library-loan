// 신청 화면의 계정에 도서관 이름(안양/의왕)이 보이는지 (360x800, 412x915). 가짜 계정·가짜 소장 값만 쓴다 (도서관 사이트에 묻지 않음).
// 먼저 `MOCK=1 npm run dev` 를 띄운 뒤: npx tsx scripts/screenshots-apply-site.ts
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:8787';
const OUT = 'docs/screenshots';
const ISBN = '9790000000400';
const PICKUP = 'anyang-small-56';
const due = new Date(Date.now() + 4 * 864e5).toISOString().slice(0, 10);
const copy = (n: number, state: string) => ({ bookKey: `90000${n}`, regNo: `EM000090000${n}`, state, dueDate: state === 'onLoan' ? due : null, reservations: 0, callNo: '813.8-샘76ㅅ', interloan: state === 'available', reserve: state === 'onLoan' });
const availability = {
  isbn13: ISBN,
  title: null,
  holdings: [
    { libraryId: 'anyang-seoksu', state: 'available', copies: 1, availableCopies: 1, items: [copy(1, 'available')] },
    { libraryId: 'anyang-hogye', state: 'onLoan', copies: 1, availableCopies: 0, earliestDue: due, waiting: 0, items: [copy(2, 'onLoan')] },
    { libraryId: 'uiwang-naeson', state: 'available', copies: 1, availableCopies: 1 },
    { libraryId: 'uiwang-global', state: 'onLoan', copies: 1, availableCopies: 0, earliestDue: due },
  ],
  uiwangChecked: true,
  advice: { kind: 'interloan', sourceLibraryIds: ['anyang-seoksu'], pickupId: PICKUP, message: '석수도서관에 대출가능.' },
  pickupId: PICKUP,
  pickupDecision: { pickupId: PICKUP, warnings: [] },
  links: { anyangSearch: 'https://lib.anyang.go.kr/', uiwangSearch: null, wishBook: 'https://lib.anyang.go.kr/', chaekbada: 'https://www.nl.go.kr/' },
  source: 'mock',
  checkedAt: new Date().toISOString(),
  caveats: [],
};
const NAMES = ['엄마', '첫째', '별명이 아주 길어서 줄이 넘치는 우리 집 둘째', '셋째', '할머니', '아빠'];

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
let bad = 0;
// ONLY=360 이면 그 폭만
for (const [width, height] of ([[360, 800], [412, 915]] as const).filter(([w]) => !process.env.ONLY || w === Number(process.env.ONLY)))
  for (const many of [false, true]) {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
    const page = await ctx.newPage();
    await page.route('**/api/search**', (r) => r.fulfill({ json: { source: 'mock', candidates: [{ title: '샘플 동화', authors: ['김예시'], publisher: '예시출판', isbn13: ISBN, isbn10: null, thumbnail: null, year: '2024' }] } }));
    await page.route('**/api/availability**', (r) => r.fulfill({ json: availability }));
    await page.route('**/api/bookintro**', (r) => r.fulfill({ json: { description: null, source: null, url: null } }));
    await page.goto(BASE);
    const status = { fetchedAt: new Date().toISOString(), suspendedUntil: null, notes: [], loans: [], interloans: [], reservations: [] };
    const accounts = (many ? NAMES : NAMES.slice(0, 1)).flatMap((nickname, i) => [
      { id: `a${i}`, nickname, sessionState: 'ok', status },
      { id: `u${i}`, nickname, site: 'uiwang', sessionState: 'ok', status },
    ]);
    const data = { settings: { weekdayV2: true, defaultPickupId: PICKUP, myLibraryIds: ['anyang-seoksu', 'anyang-hogye'], activeAccountId: 'a0' }, accounts };
    await page.evaluate(`(() => { localStorage.clear(); localStorage.setItem('ll:v1:ui-preview', 'true'); for (const [k, v] of Object.entries(${JSON.stringify(data)})) localStorage.setItem('ll:v1:' + k, JSON.stringify(v)); })()`);
    await page.goto(`${BASE}/#search`);
    await page.reload();
    await page.waitForTimeout(600); // 찾기 폼이 연결된 뒤에
    await page.fill('input[name=q]', ISBN);
    await page.click('button[type=submit]');
    const tag = many ? 'many' : 'one';
    const shot = async (name: string, open: string, account: string, site: string, longest?: string) => {
      await page.locator(open).first().click({ timeout: 15000 });
      await page.waitForSelector(`#sheet[open] ${account}`);
      if (longest) await (account === '#confirm-account' ? page.selectOption('#confirm-account', longest) : page.click(longest));
      await page.waitForTimeout(400);
      const seen = (await page.evaluate(`(() => { const s = document.querySelector('#sheet'); const e = s.querySelector(${JSON.stringify(account)});
        return { text: e.tagName === 'SELECT' ? e.selectedOptions[0].textContent : s.innerText, wide: s.scrollWidth > s.clientWidth + 1 || document.documentElement.scrollWidth > innerWidth }; })()`)) as { text: string; wide: boolean };
      const reach = await page.evaluate(`(() => { const s = document.querySelector('#sheet'); const y = s.querySelector('.sheet-body'); y.scrollTop = 1e6; const b = s.querySelector('.sheet-actions .primary').getBoundingClientRect(); y.scrollTop = 0; return b.bottom <= innerHeight + 1; })()`);
      if (!seen.text.includes(site) || seen.wide || !reach) bad++;
      console.log(width, tag, name, site, JSON.stringify(seen.text.slice(0, 60)), seen.wide ? '가로 넘침' : 'ok');
      await page.screenshot({ path: `${OUT}/${width}x${height}-95-apply-site-${name}-${tag}.png` });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(250);
    };
    await shot('interloan', '[data-act="apply"]', '#confirm-account', '안양', many ? 'a2' : undefined);
    await shot('anyang-reserve', '[data-ay]', many ? '[data-ay-acc]' : '.family-face', '안양', many ? '[data-ay-acc="a2"]' : undefined);
    await shot('uiwang', '[data-uw]', many ? '[data-uw-acc]' : '.family-face', '의왕', many ? '[data-uw-acc="u2"]' : undefined);
    await ctx.close();
  }
await browser.close();
if (bad) process.exit(1);
