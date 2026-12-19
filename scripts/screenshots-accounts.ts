// 로그인 관리 화면 스크린샷 (412x915). 계정은 모두 가짜(이름·상태만), 아이디 일부도 지어낸 값.
// 먼저 `MOCK=1 npm run dev` 를 띄운 뒤: npx tsx scripts/screenshots-accounts.ts → docs/screenshots/412x915-login-*.png
import { chromium } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:8787';
const OUT = 'docs/screenshots';
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
const page = await ctx.newPage();
await page.goto(`${BASE}/#settings`);
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const t1 = ago(12);
const t2 = ago(60 * 3);
const t3 = ago(60 * 26);
const t4 = ago(60 * 24 * 4);
const data: Record<string, unknown> = {
  'ui-preview': true,
  accounts: [
    { id: 'a1', nickname: '엄마', sessionState: 'ok', autoLogin: true, loginCheckedAt: t1 },
    { id: 'a2', nickname: '첫째', sessionState: 'expired', autoLogin: true, loginProblem: { kind: 'password', at: t2 }, loginFail: '도서관이 로그인을 거절했어요: 비밀번호를 확인해 주세요', loginCheckedAt: t2 },
    { id: 'u2', nickname: '첫째', site: 'uiwang', sessionState: 'expired', autoLogin: true, loginFail: '3번 다시 해 봤지만 안 됐어요 (30초 안에 끝나지 않았어요)', loginCheckedAt: t3 },
    { id: 'a3', nickname: '둘째', sessionState: 'ok', autoLogin: false, loginCheckedAt: t4 },
  ],
  'purple-accounts': [
    { id: 'p1', nickname: '첫째', autoLogin: true, lastFetchedAt: t1, lastCount: 6 },
    { id: 'p2', nickname: '첫째', autoLogin: false, lastFetchedAt: t4, lastError: '퍼플 아이디나 비밀번호가 맞지 않아요', loginIssue: 'needPassword' },
  ],
  students: [{ id: 's1', nickname: '첫째', accountId: 'a2', lastCheckedAt: t3, hash: null }],
  'family-avatars': [
    { ids: ['a1'], icon: '엄마' },
    { ids: ['a2', 'u2', 'p1', 'p2', 's1'], icon: '' },
  ],
};
await page.evaluate((d) => {
  for (const k of Object.keys(d)) localStorage.setItem('ll:v1:' + k, JSON.stringify(d[k]));
}, data);
await page.reload();
await page.waitForTimeout(500);
await page.evaluate(() => window.scrollTo(0, 0));
await page.waitForTimeout(200);
await page.screenshot({ path: `${OUT}/412x915-login-card.png` });
await page.goto(`${BASE}/#settings?view=accounts`);
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}/412x915-login-manage.png` });
await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
await page.waitForTimeout(200);
await page.screenshot({ path: `${OUT}/412x915-login-manage-2.png` });
// 길게 눌러 끌기: 첫째 카드를 들어 올려 위로 끄는 중
await page.evaluate(() => window.scrollTo(0, 0));
await page.waitForTimeout(200);
const head = await page.locator('[data-sort-id="a2"] .lb-head').boundingBox();
if (head) {
  const x = head.x + 120;
  const y = head.y + head.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(600);
  await page.mouse.move(x, y - 120, { steps: 8 });
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${OUT}/412x915-login-drag.png` });
  await page.mouse.up();
  await page.waitForTimeout(300);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${OUT}/412x915-login-moved.png` });
}
// 계정 수정
await page.click('[data-lb="edit"][data-id="a1"]');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/412x915-login-edit.png` });
await browser.close();
