// 비밀번호가 바뀌었거나 변경이 필요한 계정 안내 배너 스크린샷 (412x915). 가짜 계정·가짜 값만 쓴다.
// 먼저 `MOCK=1 npm run dev` 를 띄운 뒤: npx tsx scripts/screenshots-login-problem.ts
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:8787';
const OUT = 'docs/screenshots';
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
const page = await ctx.newPage();

await page.goto(BASE);
await page.evaluate(`(() => {
  const set = (k, v) => localStorage.setItem('ll:v1:' + k, JSON.stringify(v));
  const now = new Date().toISOString();
  localStorage.setItem('ll:v1:ui-preview', 'true');
  const empty = { fetchedAt: now, suspendedUntil: null, notes: [], loans: [], interloans: [], reservations: [] };
  set('accounts', [
    { id: 'a1', nickname: '엄마', sessionState: 'ok', autoLogin: true, status: empty },
    { id: 'u1', nickname: '엄마(의왕)', site: 'uiwang', sessionState: 'expired', autoLogin: true, status: null,
      loginProblem: { kind: 'password_change', at: now, url: null } },
    { id: 'a2', nickname: '첫째', sessionState: 'expired', autoLogin: true, status: null,
      loginProblem: { kind: 'password', at: now, rule: 2 } },
    { id: 'a3', nickname: '둘째', sessionState: 'expired', autoLogin: true, status: null,
      loginProblem: { kind: 'consent', at: now, rule: 2 } },
  ]);
  const s = JSON.parse(localStorage.getItem('ll:v1:settings') || '{}');
  s.activeAccountId = 'a1';
  set('settings', s);
})()`);
await page.goto(`${BASE}/#records`);
await page.waitForSelector('.login-problem', { timeout: 15000 });
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/412x915-95-login-problem.png` });
// 로그인 관리 > 수정: 아이디·비밀번호 다시 넣기
await page.goto(`${BASE}/#settings?view=accounts`);
await page.click('[data-lb="edit"][data-id="a1"]');
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}/412x915-96-login-edit.png` });
await browser.close();
console.log('ok');
