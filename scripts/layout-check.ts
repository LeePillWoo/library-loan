// 탭을 오갈 때 화면이 옆으로 밀리지 않는지 (360·412px 폰, 1280px PC 브라우저 = 세로 스크롤바가 있는 경우). 먼저 `MOCK=1 npm run dev` 를 띄운 뒤: npm run layout-check
// 모든 탭에서 문서 너비 = 화면 너비, 탭바 위치·크기가 같아야 한다. 넘치는 요소는 이름을 찍는다.
import { chromium } from 'playwright-core';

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
await browser.close();
process.exit(failed ? 1 : 0);
