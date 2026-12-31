// 세션이 끊겼을 때 다시 로그인 → 이어서 신청. 네이티브 쪽은 가짜(useHost)로, 실제 사이트에는 묻지 않는다.
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryAccount } from '../src/core/account.ts';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });
vi.stubGlobal('navigator', { userAgent: 'test', onLine: true });

const lib = await import('../web/src/library.ts');
const { sendAnyangReserve } = await import('../web/src/anyang-reserve-client.ts');
const { holdUnsure, noticeForRun, runWeekly, saveAutoRun } = await import('../web/src/autorun.ts');
const { MemoryStore, Repo } = await import('../web/src/storage.ts');
const { RULES } = await import('../src/core/quota.ts');

const IN = '<html><a href="/memberLogout.do">로그아웃</a><p>대출중인 도서가 없습니다</p></html>';
const OUT = '<html><script>alert("로그인 후 이용이 가능합니다.");</script></html>';
const POPUP = readFileSync(new URL('./fixtures/apply-popup-anyang.html', import.meta.url), 'utf8');
type Login = { ok: boolean; reason: string; message?: string; submitted?: boolean };

let alive = false;
let status = 200;
let logins: Login[] = [];
let loginCalls = 0;
let clears = 0;
let sets: string[] = [];
let gets: string[] = [];
let posts: string[] = [];
/** 신청 화면을 열 때 한 번 로그인이 끊긴다 */
let dropAtPopup = false;
let shelf = IN;
let postReply = () => ({ status: 200, body: JSON.stringify({ result: true, msg: '예약이 완료되었습니다.' }) });
const vault = new Map<string, string>();

lib.useHost({
  request: async (o) => {
    if (o.method === 'POST') {
      posts.push(o.url);
      return { url: o.url, ...postReply() };
    }
    if (o.url.includes('mutualLoanApplyPop')) {
      if (dropAtPopup) dropAtPopup = alive = false;
      return { status, url: o.url, body: alive ? POPUP : OUT };
    }
    return { status, url: o.url, body: alive ? shelf : OUT };
  },
  cookies: {
    get: async ({ url }) => (gets.push(url), { cookie: alive ? 'JSESSIONID=fake' : '' }),
    set: async ({ url }) => void sets.push(url),
    clear: async () => void clears++,
    vaultGet: async ({ key }) => ({ value: vault.get(key) ?? null }),
    vaultSet: async ({ key, value }) => void vault.set(key, value),
    vaultRemove: async ({ key }) => void vault.delete(key),
  },
  login: async () => {
    loginCalls++;
    const r = logins.shift() ?? { ok: true, reason: 'ok', submitted: true };
    if (r.ok) alive = true;
    return r;
  },
});

let seq = 0;
const account = (): LibraryAccount => ({ id: `acc${++seq}`, nickname: '가짜', sessionState: 'ok', autoLogin: true });
const caught = (p: Promise<unknown>) => p.then(() => null, (e) => e as InstanceType<typeof lib.SessionExpired>);

beforeEach(() => {
  // 요청 사이 0.8초·재시도 쉬는 시간을 기다리지 않는다
  vi.stubGlobal('setTimeout', (fn: () => void) => (queueMicrotask(fn), 0));
  mem.clear();
  vault.clear();
  alive = false;
  status = 200;
  logins = [];
  loginCalls = clears = 0;
  sets = [];
  gets = [];
  posts = [];
  dropAtPopup = false;
  shelf = IN;
  postReply = () => ({ status: 200, body: JSON.stringify({ result: true, msg: '예약이 완료되었습니다.' }) });
});

describe('세션이 끊겼을 때', () => {
  it('저장된 정보로 다시 로그인해 이어서 읽고, 통합로그인 쿠키를 /sso/ 에서 읽어 보관한다', async () => {
    const a = account();
    const r = await lib.withSession(a, () => lib.readMyLibrary(a, '2026-12-24'));
    expect(r.status.loans).toEqual([]);
    expect(loginCalls).toBe(1);
    expect(gets).toContain('https://newsso.anyang.go.kr/sso/');
    expect(Object.keys(JSON.parse(vault.get(`cookies:${a.id}`)!))).toContain('https://newsso.anyang.go.kr/sso/');
  });

  it('잠깐의 오류는 쿠키를 비우고 다시, 최대 3번', async () => {
    const a = account();
    logins = [{ ok: false, reason: 'alert', message: '세션이 만료되었습니다.', submitted: true }];
    await lib.withSession(a, () => lib.readMyLibrary(a, '2026-12-24'));
    expect(loginCalls).toBe(2);

    alive = false;
    loginCalls = 0;
    logins = Array.from({ length: 9 }, () => ({ ok: false, reason: 'timeout', submitted: true }));
    const e = await caught(lib.withSession(a, () => lib.readMyLibrary(a, '2026-12-24')));
    expect(e?.autoLoginFailed).toContain('3번 다시 해 봤지만');
    expect(loginCalls).toBe(3);
    expect(lib.loginNeedsInput(a)).toBe(false);
  });

  it('비밀번호가 틀리면 한 번만 보내고, 새로 넣을 때까지 다시 시도하지 않는다', async () => {
    const a = account();
    logins = [{ ok: false, reason: 'alert', message: '아이디 또는 비밀번호가 일치하지 않습니다.', submitted: true }];
    const e = await caught(lib.withSession(a, () => lib.readMyLibrary(a, '2026-12-24')));
    expect(e?.loginProblem).toMatchObject({ kind: 'password', rule: 3 });
    // 옛 계정 값(문제 표시 없음)으로 불러도 멈춰 있다
    await caught(lib.withSession(a, () => lib.readMyLibrary(a, '2026-12-24')));
    expect(loginCalls).toBe(1);
    expect(lib.loginNeedsInput(a)).toBe(true);
    lib.allowAutoLogin(a.id);
    await lib.withSession(a, () => lib.readMyLibrary(a, '2026-12-24'));
    expect(loginCalls).toBe(2);
  });

  it('멈춘 이유는 다음 로그인이 다른 까닭으로 실패해도 남는다', async () => {
    const a = account();
    logins = [{ ok: false, reason: 'alert', message: '아이디 또는 비밀번호가 일치하지 않습니다.', submitted: true }, { ok: false, reason: 'timeout', submitted: true }];
    await caught(lib.withSession(a, () => lib.readMyLibrary(a, '2026-12-24')));
    // 사람이 로그인을 눌렀는데 시간이 초과됨
    await lib.autoLogin(a.id);
    expect(lib.loginStopOf(a)).toMatchObject({ kind: 'password', rule: 3 });
    await caught(lib.withSession(a, () => lib.readMyLibrary(a, '2026-12-24')));
    expect(loginCalls).toBe(2);
    // 로그인이 되면 이유도 횟수도 지운다
    await lib.autoLogin(a.id);
    expect(lib.loginStopOf(a)).toBeNull();
  });

  it('예전 규칙으로 적힌 이유는 남아 있어도 전처럼 다시 해 본다', async () => {
    const a = account();
    mem.set('ll:v1:login-stops', JSON.stringify({ [a.id]: { rejects: 1, problem: { kind: 'password', at: '2026-12-01T00:00:00Z', rule: 2 } } }));
    logins = [{ ok: false, reason: 'timeout', submitted: true }];
    await lib.autoLogin(a.id);
    expect(lib.loginStopOf(a)).toBeNull();
    await lib.withSession(a, () => lib.readMyLibrary(a, '2026-12-24'));
    expect(loginCalls).toBe(2);
  });

  it('이유 모를 거절이 3번 이어지면 멈춘다 (따로따로 불러도)', async () => {
    const a = account();
    logins = Array.from({ length: 9 }, () => ({ ok: false, reason: 'login_failed', message: '경로 view', submitted: true }));
    for (let i = 0; i < 5; i++) await caught(lib.withSession(a, () => lib.readMyLibrary(a, '2026-12-24')));
    expect(loginCalls).toBe(3);
    expect(lib.loginStopOf(a)?.kind).toBe('password');
  });

  it('도서관 서버 오류는 로그인 풀림이 아니다 (비밀번호를 보내지 않는다)', async () => {
    const a = account();
    status = 503;
    const e = await caught(lib.withSession(a, () => lib.readMyLibrary(a, '2026-12-24')));
    expect(e).not.toBeInstanceOf(lib.SessionExpired);
    expect(loginCalls).toBe(0);
  });
});

describe('신청은 한 번만', () => {
  const copy = { bookKey: '1', regNo: 'FAKE1' };

  it('예약: 보내기 전에 로그인을 확인해 다시 로그인하고 한 번 보낸다', async () => {
    const r = await sendAnyangReserve(account(), copy);
    expect(r.ok).toBe(true);
    expect(loginCalls).toBe(1);
    expect(posts).toHaveLength(1);
  });

  it('예약: 로그인이 안 되면 보내지 않는다', async () => {
    logins = [{ ok: false, reason: 'need_password' }];
    expect(await caught(sendAnyangReserve(account(), copy))).toBeInstanceOf(lib.SessionExpired);
    expect(posts).toHaveLength(0);
  });

  it('예약: 보낸 응답이 로그인 안내여도 또 보내지 않는다', async () => {
    alive = true;
    postReply = () => ({ status: 200, body: OUT });
    expect(await caught(sendAnyangReserve(account(), copy))).toBeInstanceOf(lib.SessionExpired);
    expect(posts).toHaveLength(1);
  });

  const PICKUP = 'anyang-small-56';
  const reading = [1, 2].map((n) => ({ id: `r${n}`, title: `가짜 책 ${n}`, isbn13: `978000000000${n}`, authors: ['김가짜'], week: '2026-12-21', order: n }));
  const availability = async (q: { isbn: string; title: string }) => ({ book: { title: q.title, authors: ['김가짜 지음'], isbn13: q.isbn }, advice: { kind: 'interloan', sourceLibraryIds: ['anyang-seoksu'], message: '' }, holdings: [{ libraryId: 'anyang-seoksu', state: 'available', items: [{ ...copy, state: 'available', interloan: true }] }] }) as never;
  const input = (a: LibraryAccount, sending?: { has: (k: string) => boolean; mark: (k: string) => void; unknown?: (k: string) => boolean }) =>
    ({ today: '2026-12-22', accounts: [a], autoSettings: { [a.id]: { enabled: true, maxPerRun: 5, whenAllOnLoan: 'defer' } }, reading, pickupId: 'anyang-pyeongchon', savedPickupId: null, myLibraryIds: [], applyLog: [], rules: RULES, apiBase: '', sending }) as never;

  it('자동 신청: 로그인이 안 되면 보내지 않고 책마다 이유를 남긴다. 로그인은 되풀이하지 않는다', async () => {
    const a = account();
    logins = [{ ok: false, reason: 'alert', message: '비밀번호가 일치하지 않습니다.', submitted: true }];
    const r = await runWeekly(input(a), availability);
    expect(posts).toHaveLength(0);
    expect(loginCalls).toBe(1);
    expect(r.rows.map((x) => x.done)).toEqual(['failed', 'failed']);
    expect(r.rows[0]!.note).toContain('비밀번호');
    const repo = new Repo(new MemoryStore());
    repo.saveAccounts([a]);
    repo.saveReadingList(reading as never);
    saveAutoRun(repo, r);
    expect(repo.accounts()[0]).toMatchObject({ sessionState: 'expired', loginProblem: { kind: 'password' } });
  });

  const store = (a: LibraryAccount) => {
    const repo = new Repo(new MemoryStore());
    repo.saveAccounts([a]);
    repo.saveReadingList(reading as never);
    return repo;
  };
  const applyInput = (a: LibraryAccount, repo: InstanceType<typeof Repo>) => ({ ...(input(a, { has: (k) => repo.sending().some((s) => s.key === k), mark: (k) => repo.markSending(k), unknown: (k) => repo.unknownSends().some((s) => s.key === k) }) as object), pickupId: PICKUP }) as never;

  it.each([['실행 전에 풀림', false], ['신청 화면을 열 때 풀림', true]])('자동 신청: %s → 다시 로그인 → 책마다 한 번만 신청, 알림 한 건', async (_, atPopup) => {
    const a = account();
    const repo = store(a);
    alive = dropAtPopup = atPopup;
    postReply = () => ({ status: 200, body: JSON.stringify({ result: true, msg: '신청이 완료되었습니다.' }) });
    const r = await runWeekly(applyInput(a, repo), availability);
    expect(r.rows.map((x) => x.done)).toEqual(['applied', 'applied']);
    expect(loginCalls).toBe(1);
    expect(posts).toHaveLength(2);
    expect(r.needLogin).toEqual([]);
    saveAutoRun(repo, r);
    expect(repo.accounts()[0]!.sessionState).toBe('ok');
    expect(repo.accounts()[0]!.loginProblem ?? null).toBeNull();
    expect(repo.sending()).toHaveLength(0);
    expect(noticeForRun(r, [a], PICKUP, '2026-12-22', 'k').title).toContain('신청됐어요');
  });

  it('자동 신청: 다시 로그인이 안 되면 신청하지 않고, 알림 한 건이 그 계정 로그인으로 이어진다', async () => {
    const a = account();
    const repo = store(a);
    logins = [{ ok: false, reason: 'alert', message: '비밀번호가 일치하지 않습니다.', submitted: true }];
    const r = await runWeekly(applyInput(a, repo), availability);
    expect(posts).toHaveLength(0);
    saveAutoRun(repo, r);
    expect(repo.accounts()[0]!.loginProblem).toMatchObject({ kind: 'password' });
    expect(noticeForRun(r, [a], PICKUP, '2026-12-22', 'k')).toMatchObject({ title: '상호대차 못 했어요 · 로그인이 풀렸어요', target: `login:${a.id}` });
  });

  it('자동 신청: 보낸 뒤 응답을 못 받으면 또 보내지 않고, 내 서재에서 확인하라고 알린다', async () => {
    const a = account();
    const repo = store(a);
    alive = true;
    postReply = () => {
      throw new Error('SocketTimeoutException');
    };
    const r = await runWeekly(applyInput(a, repo), availability);
    expect(posts).toHaveLength(2);
    saveAutoRun(repo, r);
    expect(repo.sending()).toHaveLength(2);
    expect(noticeForRun(r, [a], PICKUP, '2026-12-22', 'k').text).toContain('신청됐는지');
    await runWeekly(applyInput(a, repo), availability);
    expect(posts).toHaveLength(2);
  });

  it('자동 신청: 모르는 문구면 실패가 아니라 확인 필요로 남기고 또 보내지 않는다', async () => {
    const a = account();
    const repo = store(a);
    alive = true;
    postReply = () => ({ status: 200, body: JSON.stringify({ msg: '담당자에게 전달됩니다.' }) });
    const r = await runWeekly(applyInput(a, repo), availability);
    expect(posts).toHaveLength(2);
    expect(r.rows.every((x) => x.unsure && x.note.includes('신청됐는지'))).toBe(true);
    saveAutoRun(repo, r);
    expect(repo.applyLog().every((l) => !l.ok && l.unsure)).toBe(true);
    await runWeekly(applyInput(a, repo), availability);
    expect(posts).toHaveLength(2);
  });

  it('손으로 신청한 결과를 모르면 자동 신청이 이어서 보내지 않는다', async () => {
    const a = account();
    const repo = store(a);
    alive = true;
    postReply = () => ({ status: 200, body: JSON.stringify({ result: true, msg: '신청이 완료되었습니다.' }) });
    holdUnsure(repo, { title: repo.readingList()[0]!.title, isbn13: null });
    const r = await runWeekly(applyInput(a, repo), availability);
    expect(posts).toHaveLength(1);
    expect(r.rows[0]!.note).toContain('또 보내지 않았어요');
  });

  describe('결과를 모르는 신청이 있을 때', () => {
    /** 한 번 보내고 응답을 못 받은 상태 */
    const unsureOnce = async () => {
      const a = account();
      const repo = store(a);
      alive = true;
      postReply = () => {
        throw new Error('SocketTimeoutException');
      };
      saveAutoRun(repo, await runWeekly(applyInput(a, repo), availability));
      expect(posts).toHaveLength(2);
      postReply = () => ({ status: 200, body: JSON.stringify({ result: true, msg: '신청이 완료되었습니다.' }) });
      return { a, repo };
    };
    const later = (repo: InstanceType<typeof Repo>, hours: number) => {
      const raw = (repo as unknown as { store: { get: (k: string) => { key: string; at: string }[]; set: (k: string, v: unknown) => void } }).store;
      raw.set('auto-sending', raw.get('auto-sending').map((s) => ({ ...s, at: new Date(Date.now() - hours * 3600_000).toISOString() })));
    };

    it('다음 실행이 로그인·소장 확인에서 막혀도 표시를 지우지 않는다 (그다음 실행이 두 번 보내지 않게)', async () => {
      const { a, repo } = await unsureOnce();
      saveAutoRun(repo, await runWeekly(applyInput(a, repo), async () => Promise.reject(new Error('조회 실패'))));
      expect(repo.sending()).toHaveLength(2);
      alive = false;
      logins = [{ ok: false, reason: 'need_password' }];
      saveAutoRun(repo, await runWeekly(applyInput(a, repo), availability));
      expect(repo.sending()).toHaveLength(2);
      alive = true;
      await runWeekly(applyInput(a, repo), availability);
      expect(posts).toHaveLength(2);
    });

    it('하루가 지나도 상호대차 목록을 못 읽으면 또 보내지 않고, 읽었는데 없으면 다시 보낸다', async () => {
      const { a, repo } = await unsureOnce();
      later(repo, 25);
      shelf = IN.replace('대출중인 도서가 없습니다', '');
      const r = await runWeekly(applyInput(a, repo), availability);
      expect(r.statuses[a.id]!.unreadable).toContain('interloans');
      expect(posts).toHaveLength(2);
      expect(r.rows.every((x) => x.note.includes('또 보내지 않았어요'))).toBe(true);
      shelf = IN;
      await runWeekly(applyInput(a, repo), availability);
      expect(posts).toHaveLength(4);
    });
  });

  it('예약: 보낸 뒤 응답을 못 받으면 실패가 아니라 모름', async () => {
    alive = true;
    postReply = () => {
      throw new Error('SocketTimeoutException');
    };
    expect(await sendAnyangReserve(account(), copy)).toMatchObject({ ok: false, why: 'unsure' });
    expect(posts).toHaveLength(1);
  });

  it('자동 신청: 결과를 모르는 지난 신청이 있으면 또 보내지 않는다', async () => {
    alive = true;
    const r = await runWeekly(input(account(), { has: () => true, mark: () => {} }), availability);
    expect(posts).toHaveLength(0);
    expect(r.rows.every((x) => x.done === 'failed' && x.note.includes('또 보내지 않았어요'))).toBe(true);
  });

  it('보내는 중 표시는 결과를 저장하면 지우고, 결과를 모르면 하루 남긴다', () => {
    const repo = new Repo(new MemoryStore());
    repo.markSending('r1|가짜책1');
    expect(repo.sending()).toHaveLength(1);
    expect(repo.sending(Date.now() + 25 * 3600_000)).toHaveLength(0);
    repo.clearSending('r1|가짜책1');
    expect(repo.sending()).toHaveLength(0);
  });
});
