// 탭을 오갈 때 화면이 옆으로 밀리지 않는지 (360·412px 폰, 1280px PC 브라우저 = 세로 스크롤바가 있는 경우). 먼저 `MOCK=1 npm run dev` 를 띄운 뒤: npm run layout-check
// 모든 탭에서 문서 너비 = 화면 너비, 탭바 위치·크기가 같아야 한다. 넘치는 요소는 이름을 찍는다.
import { chromium } from 'playwright-core';
import { CASES, openCase, seedOtherWays } from './other-ways-cases.ts';

const BASE = process.env.BASE_URL ?? 'http://localhost:8787';
const TABS = ['search', 'reading', 'records', 'libraries', 'settings'];
// 헤드리스는 기본으로 스크롤바를 숨긴다. PC 브라우저처럼 자리를 차지하는 스크롤바를 보이게 해야 밀림을 잡는다
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', ignoreDefaultArgs: ['--hide-scrollbars'] });
let failed = 0;
// 폰 글자 크기를 키운 경우 (앱은 WebView 글자 확대 = 폰 설정을 따른다). TEXT_ZOOM=1.3 처럼
const ZOOM = Number(process.env.TEXT_ZOOM ?? '1');
for (const width of [360, 412, 1280]) {
  // 1280: PC 브라우저 (스크롤바가 자리를 차지함). 내용이 짧은 탭과 긴 탭을 오갈 때 본문·탭바가 옆으로 밀리면 안 된다
  const desktop = width > 800;
  const ctx = await browser.newContext({ viewport: { width, height: 800 }, deviceScaleFactor: desktop ? 1 : 2, isMobile: !desktop, hasTouch: !desktop, locale: 'ko-KR' });
  const page = await ctx.newPage();
  await page.goto(BASE);
  await page.evaluate(() => {
    localStorage.setItem('ll:v1:ui-preview', 'true');
    // 긴 서버 주소·주소 메모 (넓은 입력값이 밀림을 만드는지)
    const s = JSON.parse(localStorage.getItem('ll:v1:settings') ?? '{}');
    s.apiBase = 'https://library-loan.deciduous-carver.workers.dev/very/long/path/for/testing/overflow';
    localStorage.setItem('ll:v1:settings', JSON.stringify(s));
  });
  let nav0: string | null = null;
  // 두 바퀴 (오가며 바뀌는지)
  for (const tab of [...TABS, ...TABS.slice().reverse()]) {
    await page.goto(`${BASE}/#${tab}`);
    await page.waitForTimeout(400);
    if (ZOOM !== 1)
      // WebView 글자 확대 흉내: 모든 글자 크기를 ZOOM 배
      await page.evaluate(`(() => { const els = [...document.querySelectorAll('body, body *')].filter((e) => !e.dataset.zoomed); els.forEach((e) => (e.dataset.zoomed = '1')); const fs = els.map((e) => parseFloat(getComputedStyle(e).fontSize)); els.forEach((e, i) => (e.style.fontSize = fs[i] * ${ZOOM} + 'px')); })()`);
    const r = await page.evaluate(() => {
      const de = document.documentElement;
      const navBox = document.querySelector('.tabs')!.getBoundingClientRect();
      // 탭 하나하나의 위치·너비도 (굵은 글씨가 된 탭이 넓어져 옆 탭을 밀면 안 됨)
      const tabs = [...document.querySelectorAll('.tab')].map((t) => {
        const b = t.getBoundingClientRect();
        return `${Math.round(b.left)}+${Math.round(b.width)}`;
      });
      const main = document.querySelector('#view')!.getBoundingClientRect();
      const nav = { left: navBox.left, width: navBox.width, top: navBox.top, tabs: `${tabs.join(' ')} 본문 ${Math.round(main.left)}+${Math.round(main.width)}` };
      const over = [...document.querySelectorAll('body *')]
        .filter((e) => {
          const b = e.getBoundingClientRect();
          return b.width > 0 && b.right > de.clientWidth + 0.5 && !e.closest('.chips, dialog');
        })
        .slice(0, 5)
        .map((e) => `${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}「${(e.textContent ?? '').trim().slice(0, 14)}」(${e.parentElement?.className ?? ''}) → ${Math.round(e.getBoundingClientRect().right)}`);
      return { doc: de.scrollWidth, view: window.innerWidth, nav: `${Math.round(nav.left)},${Math.round(nav.width)},${Math.round(nav.top)} [${nav.tabs}]`, over };
    });
    nav0 ??= r.nav;
    const ok = r.doc <= r.view && r.nav === nav0 && !r.over.length;
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${width} ${tab.padEnd(9)} 문서 ${r.doc}/${r.view} 탭바 ${r.nav}${r.over.length ? ` 넘침 ${r.over.join(', ')}` : ''}`);
  }
  await ctx.close();
}

// 읽을 목록 책 · 책 정보 시트: 큰 버튼 아래 '다른 방법' 줄 (1개·3개·0개). 360·412, 글자 1·1.3·1.6배
// 가로 넘침 없음, 큰 버튼 높이·위치가 줄 유무와 상관없이 같음, 링크 터치 44px 이상, 0개면 줄 없음, 시트 아래 여백(--sab) 유지
for (const width of [360, 412]) {
  for (const zoom of [1, 1.3, 1.6]) {
    const ctx = await browser.newContext({ viewport: { width, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
    const page = await ctx.newPage();
    await seedOtherWays(page, BASE);
    let bigTop: number | null = null;
    for (const c of CASES) {
      await openCase(page, BASE, c.title);
      await page.addStyleTag({ content: ':root{--safe-area-inset-bottom:48px}' });
      if (zoom !== 1) await page.evaluate(`(() => { const els = [...document.querySelectorAll('#sheet, #sheet *')]; const fs = els.map((e) => parseFloat(getComputedStyle(e).fontSize)); els.forEach((e, i) => (e.style.fontSize = fs[i] * ${zoom} + 'px')); })()`);
      await page.waitForTimeout(150);
      const r = await page.evaluate(() => {
        const d = document.querySelector('#sheet') as HTMLElement;
        const body = d.querySelector('.sheet-body') as HTMLElement;
        const dw = d.getBoundingClientRect();
        const over = [...d.querySelectorAll('*')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && (b.right > dw.right + 0.5 || b.left < dw.left - 0.5); }).slice(0, 3).map((e) => `${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}`);
        const row = d.querySelector('.bi-other');
        const links = [...d.querySelectorAll('.bi-other button')].map((b) => Math.round(b.getBoundingClientRect().height));
        const big = d.querySelector('.bi-act .btn.primary') as HTMLElement | null;
        const pad = parseFloat(getComputedStyle(d).paddingBottom);
        return { over, row: !!row, links, bigH: big ? Math.round(big.getBoundingClientRect().height) : null, bigTop: big ? Math.round(big.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop) : null, hscroll: body.scrollWidth > body.clientWidth + 1, pad };
      });
      const wantRow = c.name !== '0';
      const problems = [
        r.over.length ? `넘침 ${r.over.join(',')}` : '',
        r.hscroll ? '가로 스크롤' : '',
        r.row !== wantRow ? `줄 ${r.row ? '있음' : '없음'}` : '',
        r.links.some((h) => h < 44) ? `링크 높이 ${r.links.join(',')}` : '',
        r.pad < 47 ? `아래 여백 ${r.pad}` : '',
        c.name === '1' && (!r.bigH || r.bigH < 48) ? `큰 버튼 ${r.bigH}` : '',
      ].filter(Boolean);
      if (c.name === '1') bigTop = r.bigTop;
      if (problems.length) failed++;
      console.log(`${problems.length ? 'FAIL' : 'ok  '} ${width} 글자x${zoom} 다른 방법 ${c.name}개 링크 ${r.links.length} 큰 버튼 ${r.bigH ?? '-'}px@${r.bigTop ?? '-'}${problems.length ? ` ${problems.join(' / ')}` : ''}`);
      await page.keyboard.press('Escape');
    }
    void bigTop;
    await ctx.close();
  }
}

// 도서관 목록: '오늘' 배지가 한 세로줄 (별 있는 목록 전체), 이름이 길면 줄바꿈(잘림·넘침 없음). 360·412, 글자 1·1.3·1.6배
for (const width of [360, 412]) {
  for (const zoom of [1, 1.3, 1.6]) {
    const ctx = await browser.newContext({ viewport: { width, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
    const page = await ctx.newPage();
    await page.goto(BASE);
    await page.evaluate(`localStorage.clear(); localStorage.setItem('ll:v1:settings', JSON.stringify({ myLibraryIds: ['anyang-bisan', 'anyang-keunsaem', 'uiwang-naeson', 'uiwang-global', 'anyang-station-smart', 'uiwang-jungang'] }))`);
    await page.goto(`${BASE}/#libraries`);
    await page.waitForTimeout(800);
    if (zoom !== 1) {
      await page.evaluate(`(() => { const els = [...document.querySelectorAll('#view, #view *')]; const fs = els.map((e) => parseFloat(getComputedStyle(e).fontSize)); els.forEach((e, i) => (e.style.fontSize = fs[i] * ${zoom} + 'px')); dispatchEvent(new Event('resize')); })()`);
      await page.waitForTimeout(100);
    }
    const r = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.lib-open')].filter((e) => !e.closest('details'));
      const lefts = rows.map((e) => Math.round(e.querySelector('.lib-badges')!.getBoundingClientRect().left));
      const chips = rows.filter((e) => e.querySelector('.open-chip')).length;
      const vw = document.documentElement.clientWidth;
      const over = [...document.querySelectorAll('.lib-open *')].filter((e) => e.getBoundingClientRect().right > vw + 0.5).length;
      return { spread: Math.max(...lefts) - Math.min(...lefts), rows: rows.length, chips, over, doc: document.documentElement.scrollWidth, vw };
    });
    const ok = r.spread <= 1 && !r.over && r.doc <= r.vw;
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${width} 글자x${zoom} 도서관 배지 줄 ${r.rows}개 배지 ${r.chips}개 세로 어긋남 ${r.spread}px 넘침 ${r.over}`);
    await ctx.close();
  }
}
await browser.close();
process.exit(failed ? 1 : 0);
