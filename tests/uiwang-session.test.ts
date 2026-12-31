// 의왕(www.uwlib.or.kr) 로그인·재로그인 회귀 테스트. 안양 통합로그인과 달리 자체 회원 로그인 + JSESSIONID(Path=/) 하나.
// 쿠키 저장소 하나와 두 도서관 서버를 흉내 낸다. 로그아웃 화면은 의왕 공개 응답(2026-12-24) 그대로, 로그인 뒤 화면은 가짜.
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryAccount } from '../src/core/account.ts';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });
vi.stubGlobal('navigator', { userAgent: 'test', onLine: true });

/** 앱 안 브라우저: 연 주소를 적고, 그 화면이 할 일을 한 뒤 닫힌다 */
const browser = vi.hoisted(() => ({ opened: [] as string[], visit: (_: string): void => {} }));
vi.mock('@capacitor/inappbrowser', () => {
  let on: Record<string, (e: { url?: string }) => void> = {};
  return {
    DefaultWebViewOptions: {},
    DefaultAndroidWebViewOptions: {},
    InAppBrowser: {
      addListener: async (name: string, fn: (e: { url?: string }) => void) => void (on[name] = fn),
      removeAllListeners: () => void (on = {}),
      close: async () => {},
      openInWebView: async ({ url }: { url: string }) => {
        browser.opened.push(url);
        browser.visit(url);
        on.browserClosed!({});
      },
    },
  };
});

const lib = await import('../web/src/library.ts');
const { runWeekly, saveAutoRun, noticeForRun } = await import('../web/src/autorun.ts');
const { MemoryStore, Repo } = await import('../web/src/storage.ts');
const { RULES } = await import('../src/core/quota.ts');
const { UW_PAGES } = await import('../src/sources/uiwang-loan.ts');

const fx = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
const HEAD = '<a href="/intro/program/memberLogout.do">로그아웃</a>';
/** 의왕이 로그아웃 상태에서 내 서재 대신 주는 화면 (HTTP 200) */
const UW_OUT = `<!DOCTYPE html><html lang="ko"><head><title>로그인</title></head><body>
<script>alert("로그인 후 이용이 가능합니다.");</script>
<form name="redirectForm" id="redirectForm" method="get" action="/intro/program/memberLogin.do" target="_top"><input type="hidden" name="returnUrl" value="L2p1bmdhbmc=" /></form>
<script>var frm = document.redirectForm; frm.submit();</script></body></html>`;

const UW = 'www.uwlib.or.kr';
const AY = 'lib.anyang.go.kr';
type Login = { ok: boolean; reason: string; message?: string; submitted?: boolean };
let jar = new Map<string, string>();
/** 서버가 아는 로그인: 호스트|쿠키 → 계정 */
let live = new Map<string, string>();
let vault = new Map<string, string>();
let logins: string[] = [];
let answers: Login[] = [];
let sent: string[] = [];
/** 내 서재 화면을 바꿔 끼운다 */
let page: ((url: string) => { status: number; body: string } | null) | null = null;
let reply = () => ({ status: 200, body: '<script>alert("신청이 완료되었습니다.");</script>' });
let token = 0;
const hostOf = (url: string) => new URL(url).host;
const nameOf = (id: string) => `이력책-${id}`;

lib.useHost({
  request: async ({ url, method }) => {
    const host = hostOf(url);
    if (!jar.has(host)) jar.set(host, `JSESSIONID=guest${++token}`); // 손님에게도 세션 쿠키를 준다
    const who = live.get(`${host}|${jar.get(host)}`);
    if (url.includes('collectionBookList')) return { status: 200, url, body: fx(who ? 'uiwang-collection-loggedin-available.html' : 'uiwang-collection-available.html') };
    if (method === 'POST') {
      sent.push(`${who ?? '손님'} ${new URL(url).pathname}`);
      return { url, ...(who ? reply() : { status: 200, body: UW_OUT }) };
    }
    const custom = page?.(url);
    if (custom) return { url, ...custom };
    if (!who) return { status: 200, url, body: UW_OUT };
    if (url.includes('unmannedApplyPop')) return { status: 200, url, body: fx('uiwang-unmanned-popup.html') };
    if (url.includes('loanStatusList')) return { status: 200, url, body: HEAD + fx('uiwang-shelf.html').replace('가상 도서 하나', nameOf(who)) };
    if (url.includes('myInfo')) return { status: 200, url, body: fx('membercard-uiwang.html') };
    return { status: 200, url, body: `${HEAD}<p>조회된 자료가 없습니다</p>` };
  },
  cookies: {
    get: async ({ url }) => ({ cookie: jar.get(hostOf(url)) ?? '' }),
    set: async ({ url, cookies }) => void jar.set(hostOf(url), cookies.join('; ')),
    clear: async () => jar.clear(),
    vaultGet: async ({ key }) => ({ value: vault.get(key) ?? null }),
    vaultSet: async ({ key, value }) => void vault.set(key, value),
    vaultRemove: async ({ key }) => void vault.delete(key),
  },
  login: async ({ accountId, startUrl }) => {
    const host = hostOf(startUrl);
    logins.push(`${accountId}${jar.size ? ' (옛 쿠키)' : ''}`);
    const r = answers.shift() ?? { ok: true, reason: 'ok', submitted: true };
    if (r.ok) {
      jar.set(host, `JSESSIONID=t${++token}`);
      live.set(`${host}|t`.replace(/t$/, jar.get(host)!), accountId);
    }
    return r;
  },
});

let seq = 0;
const account = (site: 'anyang' | 'uiwang' = 'uiwang', id = `${site}${++seq}`): LibraryAccount => ({ id, nickname: '가짜', site, sessionState: 'ok', autoLogin: true });
const expireAll = () => live.clear();
const read = (a: LibraryAccount) => lib.withSession(a, () => lib.readMyLibrary(a, '2026-12-24'));
const caught = (p: Promise<unknown>) => p.then(() => null, (e) => e as InstanceType<typeof lib.SessionExpired>);

beforeEach(() => {
  vi.stubGlobal('setTimeout', (fn: () => void) => (queueMicrotask(fn), 0));
  mem.clear();
  jar = new Map();
  live = new Map();
  vault = new Map();
  logins = [];
  answers = [];
  sent = [];
  page = null;
  reply = () => ({ status: 200, body: '<script>alert("신청이 완료되었습니다.");</script>' });
  browser.opened = [];
  browser.visit = () => {};
  lib.resetActive();
});

describe('의왕 세션이 끊겼을 때 저장된 정보로 한 번에 다시 로그인하고 이어서 한다', () => {
  it('내 서재 읽기: 옛 쿠키 없이 로그인하고 새 세션을 보관한다', async () => {
    const a = account();
    await read(a);
    expireAll();
    logins = [];
    const r = await read(a);
    expect(r.status.loans[0]!.title).toBe(nameOf(a.id));
    expect(logins).toEqual([a.id]);
    expect(JSON.parse(vault.get(`cookies:${a.id}`)!)).toEqual({ 'https://www.uwlib.or.kr': [jar.get(UW)] });
    // 앱을 껐다 켠 것처럼: 보관함 쿠키만으로 이어진다
    jar.clear();
    lib.resetActive();
    logins = [];
    await read(a);
    expect(logins).toEqual([]);
  });

  it('회원증', async () => {
    const a = account();
    expect((await lib.withSession(a, () => lib.readMemberCard(a))).number).toBe('UW00001234');
    expect(logins).toHaveLength(1);
  });

  it('대출현황·반납연기 화면 열기: 여는 화면은 한 번뿐이고 이미 로그인돼 있다', async () => {
    const a = account();
    let who: string | undefined;
    browser.visit = () => void (who = live.get(`${UW}|${jar.get(UW)}`));
    await lib.openInApp(a, UW_PAGES.loans);
    expect(browser.opened).toEqual([UW_PAGES.loans]);
    expect(who).toBe(a.id);
    expect(logins).toHaveLength(1);
  });

  it('화면 열기: 다시 로그인이 안 되면 열지 않고 이유를 준다. 로그인이 필요 없는 화면은 묻지 않고 연다', async () => {
    const a = account();
    answers = [{ ok: false, reason: 'need_password' }];
    expect((await caught(lib.openInApp(a, UW_PAGES.loans)))!.autoLoginFailed).toContain('비밀번호');
    expect(browser.opened).toEqual([]);
    await lib.openInApp(a, UW_PAGES.unmannedGuideGlobal);
    expect(browser.opened).toEqual([UW_PAGES.unmannedGuideGlobal]);
    expect(logins).toHaveLength(1);
  });

  it('반납연기 준비, 무인예약 준비: 다시 로그인한 뒤 이어서 준비한다 (보내지는 않음)', async () => {
    const a = account();
    page = (url) => (url.includes('loanStatusList') && live.size ? { status: 200, body: fx('uiwang-actions-loans.html') } : null);
    const renew = await lib.withSession(a, () => lib.prepareAction(a, 'renew', '구름빵'));
    expect(renew.ok).toBe(true);
    expireAll();
    const prep = await lib.withSession(a, () => lib.prepareUnmanned(a, REF, 'MC'));
    expect(prep.ok).toBe(true);
    expect(logins).toHaveLength(2);
    expect(sent).toEqual([]);
  });
});

const REF = { recKey: '1', bookKey: '1', publishFormCode: 'BO' } as never;
describe('의왕 자동 무인예약', () => {
  const reading = [{ id: 'r1', title: '가짜 책', authors: ['김가짜'], isbn13: '9780000000001', week: '2026-12-21', order: 1 }];
  const availability = async () => ({ book: { title: '가짜 책', authors: ['김가짜 지음'], isbn13: '9780000000001' }, advice: { kind: 'uiwangOnly', libraryIds: ['uiwang-global'], message: '' }, holdings: [{ libraryId: 'uiwang-global', state: 'available', uw: REF }] }) as never;
  const input = (accounts: LibraryAccount[], repo?: InstanceType<typeof Repo>) =>
    ({ today: '2026-12-22', accounts, autoSettings: Object.fromEntries(accounts.map((a) => [a.id, { enabled: true, maxPerRun: 5, whenAllOnLoan: 'defer' }])), reading, pickupId: 'anyang-pyeongchon', savedPickupId: null, myLibraryIds: [], applyLog: [], rules: RULES, apiBase: '', sending: repo && { has: (k: string) => repo.sending().some((s) => s.key === k), mark: (k: string) => repo.markSending(k) } }) as never;

  // 연체 책이 있으면 앱이 신청을 막으므로 빈 대출 목록으로
  beforeEach(() => {
    page = (url) => (url.includes('loanStatusList') && live.get(`${hostOf(url)}|${jar.get(hostOf(url))}`) ? { status: 200, body: `${HEAD}<p>대출중인 도서 : <b>0</b>건</p>` } : null);
  });

  it('풀려 있으면 다시 로그인 → 그 계정 이름으로 한 번만 보낸다 (안양 계정이 같이 있어도)', async () => {
    const [ay, uw] = [account('anyang'), account()];
    const r = await runWeekly(input([ay, uw]), availability);
    expect(r.rows.map((x) => x.done)).toEqual(['unmanned']);
    expect(sent).toEqual([`${uw.id} /unmanned/unmannedApplyProc.do`]);
    expect(logins).toHaveLength(2);
    expect(logins[1]).toBe(uw.id);
  });

  it('다시 로그인이 안 되면 보내지 않고 알림 한 건', async () => {
    const uw = account();
    answers = [{ ok: false, reason: 'alert', message: '로그인 정보가 올바르지 않거나 가입된 회원이 아닙니다.', submitted: true }];
    const r = await runWeekly(input([uw]), availability);
    expect(sent).toEqual([]);
    expect(logins).toHaveLength(1);
    const repo = new Repo(new MemoryStore());
    repo.saveAccounts([uw]);
    repo.saveReadingList(reading as never);
    saveAutoRun(repo, r);
    expect(repo.accounts()[0]!.loginProblem).toMatchObject({ kind: 'password' });
    expect(noticeForRun(r, [uw], 'anyang-pyeongchon', '2026-12-22', 'k')).toMatchObject({ title: '무인예약 못 했어요 · 로그인이 풀렸어요', target: `login:${uw.id}` });
  });

  it('도서관이 답하지 않아 로그인을 못 했으면 비밀번호 문제처럼 알리지 않는다', async () => {
    const uw = account();
    answers = Array.from({ length: 9 }, () => ({ ok: false, reason: 'site_timeout' }));
    const r = await runWeekly(input([uw]), availability);
    expect(sent).toEqual([]);
    expect(r.rows[0]).toMatchObject({ done: 'failed', code: 'site' });
  });

  it.each([['응답 없음', () => { throw new Error('SocketTimeoutException'); }], ['서버 오류', () => ({ status: 500, body: '' })], ['빈 응답', () => ({ status: 200, body: '' })]])('보낸 뒤 %s: 실패가 아니라 모름으로 남기고 또 보내지 않는다', async (_, fn) => {
    const uw = account();
    const repo = new Repo(new MemoryStore());
    repo.saveAccounts([uw]);
    repo.saveReadingList(reading as never);
    const go = () => runWeekly({ ...(input([uw]) as object), sending: { has: (k: string) => repo.sending().some((s) => s.key === k), mark: (k: string) => repo.markSending(k) } } as never, availability);
    reply = fn as never;
    const r = await go();
    expect(r.rows[0]).toMatchObject({ done: 'failed', unsure: true });
    saveAutoRun(repo, r);
    expect(repo.sending()).toHaveLength(1);
    await go();
    expect(sent).toHaveLength(1);
  });

  it('보내는 순간 풀렸으면 또 보내지 않는다', async () => {
    const uw = account();
    reply = () => ({ status: 200, body: UW_OUT });
    const r = await runWeekly(input([uw]), availability);
    expect(sent).toHaveLength(1);
    expect(r.rows[0]!.done).toBe('failed');
  });
});

describe('의왕 로그인 풀림 판정', () => {
  it('빈 목록은 로그인 풀림이 아니다', async () => {
    const a = account();
    page = () => (live.size ? { status: 200, body: `${HEAD}<p>대출중인 도서 : <b>0</b>건</p><p>조회된 자료가 없습니다</p>` } : null);
    await read(a);
    logins = [];
    const r = await read(a);
    expect(r.status.loans).toEqual([]);
    expect(r.status.unreadable).toEqual([]);
    expect(logins).toEqual([]);
  });

  it('로그아웃 화면은 빈 목록이 아니다', async () => {
    const a = account();
    answers = [{ ok: false, reason: 'need_password' }];
    expect(await caught(read(a))).toBeInstanceOf(lib.SessionExpired);
  });

  it.each([404, 500])('사이트 오류 화면(%i)은 로그인 풀림이 아니다: 비밀번호를 보내지 않는다', async (status) => {
    page = () => ({ status, body: '찾으시려는 페이지의 주소가 잘못 입력되었거나' });
    const e = await caught(read(account()));
    expect(e).not.toBeInstanceOf(lib.SessionExpired);
    expect(logins).toEqual([]);
  });

  it('http 로 이동하라는 응답은 같은 주소를 https 로 잇고, 도서관 밖으로는 가지 않는다', () => {
    expect(lib.secureRedirect(302, 'http://www.uwlib.or.kr/intro/index.do', 'https://www.uwlib.or.kr/')).toBe('https://www.uwlib.or.kr/intro/index.do');
    expect(lib.secureRedirect(302, 'http://uwlib.or.kr/intro/index.do', 'https://uwlib.or.kr/')).toBe('https://www.uwlib.or.kr/intro/index.do');
    expect(lib.secureRedirect(302, '/jungang/index.do', 'https://www.uwlib.or.kr/')).toBe('https://www.uwlib.or.kr/jungang/index.do');
    expect(lib.secureRedirect(302, 'http://example.org/', 'https://www.uwlib.or.kr/')).toBeNull();
    expect(lib.secureRedirect(200, 'http://www.uwlib.or.kr/', 'https://www.uwlib.or.kr/')).toBeNull();
    expect(lib.secureRedirect(302, null, 'https://www.uwlib.or.kr/')).toBeNull();
  });
});

describe('한 폰에 안양·의왕 계정 여럿', () => {
  const four = () => [account('anyang', 'ay1'), account('uiwang', 'uw1'), account('anyang', 'ay2'), account('uiwang', 'uw2')];
  const orders = [[0, 1, 2, 3], [3, 2, 1, 0], [1, 3, 0, 2], [2, 0, 3, 1]];
  const book = (r: Awaited<ReturnType<typeof read>>) => r.status.loans.map((l) => l.title);

  it.each(orders)('순서 %i%i%i%i: 자기 대출만 읽고, 두 번째부터는 아무도 다시 로그인하지 않는다', async (...order) => {
    const list = four();
    for (const i of order) await read(list[i]!);
    expect(logins).toHaveLength(4);
    logins = [];
    for (const i of [...order, ...[...order].reverse()]) expect(book(await read(list[i]!))).toContain(nameOf(list[i]!.id));
    expect(logins).toEqual([]);
  });

  it('동시에 불러도 섞이지 않는다', async () => {
    const list = four();
    const all = await Promise.all(list.map(read));
    all.forEach((r, i) => expect(book(r)).toContain(nameOf(list[i]!.id)));
    expect(logins).toHaveLength(4);
  });

  it('의왕만 풀리고 다시 로그인이 실패해도 안양과 다른 의왕 계정은 그대로', async () => {
    const list = four();
    for (const a of list) await read(a);
    for (const [k, who] of live) if (who === 'uw1') live.delete(k);
    logins = [];
    answers = [{ ok: false, reason: 'need_password' }];
    expect(await caught(read(list[1]!))).toBeInstanceOf(lib.SessionExpired);
    for (const i of [0, 2, 3]) expect(book(await read(list[i]!))).toContain(nameOf(list[i]!.id));
    expect(logins).toHaveLength(1);
  });

  it('로그인 없이 연 의왕 화면에서 다른 사람이 로그인해도, 다음 읽기는 원래 계정으로', async () => {
    const [, uw1, , uw2] = four();
    await read(uw2!);
    const other = jar.get(UW)!;
    await read(uw1!);
    browser.visit = () => void jar.set(UW, other);
    await lib.openPlainInApp('https://www.uwlib.or.kr/intro/index.do');
    expect(book(await read(uw1!))).toContain(nameOf('uw1'));
  });
});
