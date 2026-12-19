// 갤럭시 세로 화면 크기로 스크린샷 찍기 (설치된 Edge/Chrome 사용, 브라우저 다운로드 없음).
// 먼저 `npm run dev` 로 서버를 띄운 뒤: npm run screenshots  → docs/screenshots/*.png
// 아이콘 PNG(web/public/icon-192.png, icon-512.png)도 icon.svg 로부터 함께 만든다.
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium, type Page } from 'playwright-core';

const BASE = process.env.BASE_URL ?? 'http://localhost:8787';
const OUT = 'docs/screenshots';
const SIZES = [
  { name: '360x800', width: 360, height: 800 },
  { name: '412x915', width: 412, height: 915 },
];

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
mkdirSync(OUT, { recursive: true });

// 아이콘 PNG
const svg = readFileSync('web/public/icon.svg', 'utf8');
for (const px of [192, 512]) {
  const p = await browser.newPage({ viewport: { width: px, height: px } });
  await p.setContent(`<style>html,body{margin:0}svg{width:${px}px;height:${px}px;display:block}</style>${svg}`);
  await p.screenshot({ path: `web/public/icon-${px}.png`, omitBackground: true });
  await p.close();
}

async function seed(page: Page) {
  // 화면 확인용 샘플 데이터 (개인정보 아님)
  // tsx 가 함수에 __name 을 끼워 넣어 브라우저에서 깨지므로 문자열로 넘긴다
  await page.evaluate(`(() => {
    const set = (k, v) => localStorage.setItem('ll:v1:' + k, JSON.stringify(v));
    const mon = (d) => {
      const x = new Date(d);
      x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
      return x.toISOString().slice(0, 10);
    };
    const now = new Date();
    const next = new Date(now.getTime() + 7 * 864e5);
    set('settings', { myLibraryIds: ['anyang-hogye', 'anyang-bisan', 'anyang-gwanyang', 'anyang-beolmal', 'anyang-seoksu', 'anyang-manan', 'anyang-samdeok', 'anyang-bakdal', 'anyang-keunsaem'], onlyMyLibraries: true, loansNow: 2 });
    set('reading', [
      { id: 'r1', title: '소년이 온다', isbn13: '9788936434120', week: mon(now), order: 0 },
      { id: 'r5', title: '혼모노', week: mon(now), order: 1 },
      { id: 'r2', title: '작별하지 않는다', isbn13: '9788954682152', week: mon(now), order: 5, done: true },
      { id: 'r3', title: '불편한 편의점', isbn13: '9791161571188', week: mon(next), order: 2 },
      { id: 'r4', title: '세이노의 가르침', week: null, order: 3, memo: '천천히' },
    ]);
    const iso = (d) => d.toISOString().slice(0, 10);
    set('records', [
      { id: 'k1', kind: 'interloan', title: '채식주의자', libraryId: 'anyang-seoksu', pickupId: 'anyang-small-56', status: 'requested', requestedAt: iso(new Date(now.getTime() - 864e5)) },
      { id: 'k2', kind: 'reservation', title: '소년이 온다', libraryId: 'anyang-manan', status: 'requested', requestedAt: iso(now) },
      { id: 'k3', kind: 'interloan', title: '불편한 편의점', libraryId: 'anyang-hogye', pickupId: 'anyang-small-56', status: 'borrowed', requestedAt: iso(new Date(now.getTime() - 10 * 864e5)), borrowedAt: iso(new Date(now.getTime() - 5 * 864e5)) },
    ]);
    // 앱(APK) 화면 미리보기: 가짜 가족 계정 (이름·책은 예시, 실제 계정 아님)
    if (${JSON.stringify(process.env.PREVIEW_NATIVE !== '0')}) {
      localStorage.setItem('ll:v1:ui-preview', 'true');
      const t = (n) => iso(new Date(now.getTime() + n * 864e5));
      set('accounts', [
        { id: 'a1', nickname: '엄마', sessionState: 'ok', autoLogin: true, status: { fetchedAt: now.toISOString(), suspendedUntil: null, notes: [],
          loans: [{ title: '불편한 편의점', library: '호계도서관', loanDate: t(-5), dueDate: t(9), overdueDays: 0, status: '대출중' }],
          interloans: [{ title: '채식주의자', from: '석수도서관', to: '귀인동(꿈드림)작은도서관', requestedAt: t(-1), status: '신청중', active: true }],
          reservations: [] } },
        { id: 'a2', nickname: '첫째', sessionState: 'ok', status: { fetchedAt: now.toISOString(), suspendedUntil: null, notes: [],
          loans: [], interloans: [{ title: '혼모노', from: '만안도서관', to: '귀인동(꿈드림)작은도서관', requestedAt: t(-2), status: '발송', active: true }], reservations: [] } },
        { id: 'a3', nickname: '아빠', sessionState: 'expired' },
      ]);
      const s = JSON.parse(localStorage.getItem('ll:v1:settings'));
      s.activeAccountId = 'a1';
      s.testMode = true;
      // 자동 신청 켠 계정 + 알림함 (가짜)
      s.autoApply = { a1: { enabled: true, maxPerRun: 2, whenAllOnLoan: 'reserve', member: null } };
      set('notices', [
        { key: 'due:1', at: iso(now), title: '엄마 · 반납 3일 전', text: '불편한 편의점 (호계도서관)', target: 'library' },
        { key: 'arr:1', at: t(-1), title: '첫째 · 상호대차 도착했어요', text: '혼모노: 귀인동(꿈드림)작은도서관에서 빌려요', target: 'library', read: true },
      ]);
      set('settings', s);
    }
  })()`);
}

for (const size of SIZES.filter((s) => !process.env.ONLY || s.name === process.env.ONLY)) {
  const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/#search`);
  await seed(page);
  await page.reload();
  await page.waitForTimeout(800);
  // 주간 신청 카드: 이번 주 책 확인 (실제 도서관 조회)
  await page.click('[data-act="routine-check"]');
  await page.waitForSelector('.rline.go, .rline.wait, .rline.none, .rline.error', { timeout: 60000 });
  await page.waitForTimeout(500);
  await page.waitForFunction('!document.querySelector(\'[data-act="routine-check"][disabled]\')', null, { timeout: 60000 });
  await page.screenshot({ path: `${OUT}/${size.name}-1-home.png`, fullPage: true });

  await page.fill('input[name=q]', '소년이 온다');
  await page.click('button[type=submit]');
  // 샘플(MOCK) 모드에선 제목 검색 후보가 없을 수 있다
  if (await page.waitForSelector('[data-pick]', { timeout: 15000 }).catch(() => null)) await page.screenshot({ path: `${OUT}/${size.name}-2-candidates.png` });

  await page.fill('input[name=q]', '9788936434120');
  await page.click('button[type=submit]');
  await page.waitForSelector('.lib-list', { timeout: 30000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${size.name}-3-status.png` });
  // 다른 도서관을 고르면 하단 버튼이 바뀐다
  const picks = await page.$$('[data-select]');
  if (picks.length > 1) await picks[1]!.click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${OUT}/${size.name}-3b-status-full.png`, fullPage: true });
  // 신청 확인 시트 (시험 모드, 실제로 보내지 않음. 미리보기라 누르지도 않음)
  await page.click('[data-act="apply"]');
  await page.waitForSelector('#sheet[open]');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${size.name}-3c-confirm.png` });
  await page.keyboard.press('Escape');

  for (const [tab, n] of [['reading', 4], ['records', 5], ['libraries', 6], ['settings', 7]] as const) {
    await page.click(`a[href="#${tab}"]`);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/${size.name}-${n}-${tab}.png`, fullPage: true });
    if (tab === 'reading') {
      await page.click('[data-act="batch-paste"]');
      await page.waitForSelector('#sheet[open]');
      await page.fill('#sheet textarea', '소년이 온다\n작별하지 않는다 - 한강\n9791161571188');
      await page.waitForTimeout(200);
      await page.screenshot({ path: `${OUT}/${size.name}-4b-batch.png` });
      await page.keyboard.press('Escape');
    }
    if (tab === 'records') {
      // 로그인 안내·자동 로그인 시트 (가짜 계정 '아빠', 로그인 필요 상태)
      await page.click('[data-acc="pick"][data-id="a3"]');
      await page.waitForTimeout(200);
      await page.click('[data-acc="login"]');
      await page.waitForSelector('#sheet[open]');
      await page.waitForTimeout(200);
      await page.screenshot({ path: `${OUT}/${size.name}-5b-login.png` });
      await page.keyboard.press('Escape');
      await page.click('[data-acc="auto-on"]');
      await page.waitForSelector('#sheet[open]');
      await page.waitForTimeout(200);
      await page.screenshot({ path: `${OUT}/${size.name}-5c-auto-login.png` });
      await page.keyboard.press('Escape');
      await page.click('[data-acc="pick"][data-id="a1"]');
    }
  }
  await ctx.close();
}

await browser.close();
console.log(`스크린샷 저장: ${OUT}`);
