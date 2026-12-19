// MOCK=1 npm run dev 후 npx tsx scripts/screenshots-reading.ts. 모든 책·표지·계정은 예시.
import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright-core';

const base = process.env.BASE_URL ?? 'http://localhost:8787';
const out = 'docs/screenshots';
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
const tabs = ['search', 'reading', 'records', 'libraries', 'settings'];
const books = [
  { title: '달빛 우체국', authors: ['김하늘'], needBy: '2027-01-23', source: { kind: 'academy', studentId: 's' } },
  { title: '바다를 건넌 종이배', authors: ['윤가람'], source: { kind: 'purple', accountId: 'p' }, anyEdition: true },
  { title: '나의 작은 책방', authors: ['유나래'], cover: null },
  { title: '숲속의 비밀 지도', authors: ['이초록'], needsChoice: '여러 판이 있어요' },
  { title: '토요일의 작은 모험', authors: ['정이슬'], done: true },
  { title: '여름이 머무는 곳', authors: ['서여름'], memo: '친구가 추천한 책' },
].map((book, n) => ({ id: 'sample' + n, week: '2027-01-04', order: n, cover: '/sample-' + n + '.svg', ...book }));

async function seed(p: Page) {
  await p.route('**/sample-*.svg', route => {
    const n = Number(route.request().url().match(/sample-(\d+)/)![1]);
    const colors = ['#323b68', '#15798a', '#edc576', '#24583e', '#974537', '#3877a5'];
    const shapes = [
      '<circle cx="77" cy="70" r="24" fill="#ffe7a2"/><path d="M14 97h76v47H14z" fill="#fff3dc"/><path d="M14 97l38 27 38-27" stroke="#ce6854" fill="none" stroke-width="4"/>',
      '<path d="M0 108Q30 85 62 108T130 108V174H0" fill="#75d9cc"/><path d="M8 96h104L79 125H38Z" fill="#ffda94"/><path d="M34 96l25-43 22 43" fill="white"/>',
      '', '<path d="M-18 145 24 54l38 91M48 154l44-88 45 88" fill="#83bc73"/><path d="M60 180q53-38-20-65" stroke="#f4de94" stroke-width="9" fill="none"/>',
      '<circle cx="50" cy="110" r="39" fill="#ffbb75"/><path d="M10 154 70 80l60 74" fill="#694846"/>',
      '<circle cx="83" cy="80" r="30" fill="#fff1a6"/><path d="M0 165Q45 77 120 112V180H0" fill="#9dcc76"/>',
    ];
    return route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="170">
      <rect width="120" height="170" fill="${colors[n]}"/>${shapes[n]}<text x="60" y="31" text-anchor="middle" font-size="14" font-weight="bold" fill="white">${books[n]!.title}</text></svg>` });
  });
  await p.goto(base);
  await p.evaluate(data => {
    localStorage.setItem('ll:v1:ui-preview', 'true');
    localStorage.setItem('ll:v1:reading', JSON.stringify(data));
    localStorage.setItem('ll:v1:accounts', JSON.stringify([{ id: 'a', nickname: '예시', sessionState: 'expired' }]));
  }, books);
  await p.reload();
  await p.waitForTimeout(500);
}

async function headers(p: Page, width: number, zoom: number) {
  const images = [];
  const positions = [];
  for (const tab of tabs) {
    await p.goto(base + '/#' + tab);
    await p.waitForTimeout(200);
    await p.evaluate(`(async () => {
      await document.fonts.ready;
      const nodes = [...document.querySelectorAll('.tab-head, .tab-head *')];
      const sizes = nodes.map(el => parseFloat(getComputedStyle(el).fontSize));
      nodes.forEach((el,i)=>el.style.fontSize=sizes[i]*${zoom}+'px');
    })()`);
    const head = p.locator('.tab-head');
    const geometry = await head.evaluate(h => {
      const box = h.getBoundingClientRect();
      const title = h.querySelector('h1')!.getBoundingClientRect();
      const tools = h.querySelector('.hero-tools')!.getBoundingClientRect();
      return [box.height, title.x, title.y, title.height, tools.right, title.left + title.width + Math.max(0, h.querySelector('h1')!.scrollWidth - h.querySelector('h1')!.clientWidth), tools.left];
    });
    console.log(width, zoom, tab, geometry.join(' '));
    positions.push(geometry.slice(0,5).join());
    if (width === 412 && zoom === 1 && tab === 'search') await p.screenshot({ path: out + '/412x915-search-scan.png' });
    if (width === 412 && zoom === 1) images.push(await head.screenshot());
    assert.ok(geometry[5]! <= geometry[6]! && geometry[4]! <= width);
  }
  assert.equal(new Set(positions).size, 1);
  if (images.length) {
    const sheet = await browser.newPage({ viewport: {width: 5 * (width + 8), height: 80}, deviceScaleFactor: 2 });
    await sheet.setContent('<body style="margin:0;display:flex;gap:8px;background:#f6faf8">' + images.map(b => '<img width="412" style="align-self:start" src="data:image/png;base64,' + b.toString('base64') + '">').join(''));
    await sheet.screenshot({ path: out + '/reading-tab-headers.png' });
    await sheet.close();
  }
}

try {
  for (const width of [412,360]) {
    const p = await browser.newPage({ serviceWorkers: 'block', viewport: { width, height: width === 412 ? 915 : 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
    p.setDefaultTimeout(5000);
    await seed(p);
    for (const zoom of [1,1.3,1.6]) await headers(p, width, zoom);
    await p.goto(base + '/#reading');
    const row = p.locator('.item-main');
    await row.first().waitFor();
    const scroll = () => p.evaluate(() => window.scrollBy(0,document.querySelector('.reading-card')!.closest('section')!.getBoundingClientRect().top - 84));
    const shot = async (name: string) => {
      await p.waitForTimeout(300);
      if (width === 412) await p.screenshot({ path: out + '/412x915-reading-' + name + '.png' });
    };
    await scroll();
    await shot('cards');
    assert.equal(await p.locator('.read-cover img').count(),5);
    assert.equal(await p.locator('.read-cover img').first().evaluate(img => (img as HTMLImageElement).naturalWidth),120);
    await row.first().click({delay:650});
    await row.nth(2).tap();
    assert.equal(await p.locator('[aria-pressed=true].item-main').count(),2);
    await shot('selection');
    await p.goBack();
    await p.waitForSelector('.tab-head:not(.selecting)');
    await p.locator('[data-ri=delete]').first().tap();
    await shot('delete');
    await p.tap('#ask [value=no]');
    await p.tap('[data-read-select]');
    await row.first().tap();
    await p.tap('[data-pick-action=date]');
    await p.fill('#reading-date input','2027-02-04');
    await p.tap('#reading-date .primary');
    await p.waitForTimeout(200);
    const stored = () => p.evaluate(() => JSON.parse(localStorage.getItem('ll:v1:reading')!));
    assert.equal((await stored())[0].week,'2027-02-01');
    await p.tap('[data-read-select]');
    await row.first().tap();
    await row.nth(1).tap();
    await p.tap('[data-pick-action=remove]');
    await p.tap('#ask [value=yes]');
    await p.waitForTimeout(200);
    assert.equal((await stored()).length,4);
    await p.locator('[data-ri=edit]').first().tap();
    await p.fill('.editing [name=memo]','테스트 메모');
    await p.tap('.editing [data-ri=down]');
    await p.tap('.editing [data-ri=save]');
    assert.equal((await stored()).find((i: {id: string}) => i.id === 'sample3').memo, '테스트 메모');
    await p.locator('[data-ri=delete]').first().tap();
    await p.tap('#ask [value=yes]');
    await p.waitForTimeout(150);
    assert.equal((await stored()).length,3);
    await p.close();
  }
} finally { await browser.close(); }
