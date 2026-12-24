import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lockSafe, noticePayload, readyNowNotices } from '../src/core/notify.ts';
import { reasonOf, runErrorNotice, runMissedNotice, runNotice, type RunRow } from '../src/core/run-notice.ts';
import { planAutoApply } from '../src/core/autoapply.ts';
import { RULES } from '../src/core/quota.ts';
import { anyangClient } from '../src/sources/anyang.ts';
import { runWeekly, noticeForRun, saveAutoRun, saveFailedRun, weeklyMissed, type AutoRunInput, type AutoRunResult } from '../web/src/autorun.ts';
import { useHost } from '../web/src/library.ts';
import { MemoryStore, Repo } from '../web/src/storage.ts';
import type { Availability } from '../web/src/api.ts';
import type { LibraryHolding } from '../src/core/types.ts';

const D = '2026-12-22';
const n = (rows: RunRow[], over: object = {}) =>
  runNotice({ key: 'k', day: D, stamp: 's', rows, applied: rows.filter((r) => r.done === 'applied').map((r) => ({ title: r.title, who: '엄마', from: '석수도서관', to: '귀인동', arrival: null, kind: 'interloan' as const })), needLogin: [], target: 'autorun:x', ...over });

describe('자동 신청 결과 알림: 끝맺음마다 한 건', () => {
  it('대출 가능한 책 없음', () => {
    const r = n([{ title: '가', done: 'deferred', note: '모두 대출중' }, { title: '나', done: 'notice', note: '', code: 'none' }]);
    expect(r.title).toBe('상호대차 못 했어요 · 빌릴 수 있는 책이 없어요');
    expect(r.text).toBe('가 · 나\n빌릴 수 있게 되면 알려 드려요');
    expect(r.target).toBe('autorun:x');
  });
  it('모두 성공 / 일부만 성공', () => {
    expect(n([{ title: '가', done: 'applied', note: '' }])).toMatchObject({ title: '상호대차 신청됐어요', target: 'book:가', key: 'k' });
    const r = n([{ title: '가', done: 'applied', note: '' }, { title: '나', done: 'deferred', note: '' }]);
    expect(r.title).toBe('1권 신청, 1권은 못 했어요');
    expect(r.text).toContain('나: 빌릴 수 있는 책이 없어요');
  });
  it('로그인 실패는 그 계정 로그인으로, 사이트 문구는 넣지 않는다', () => {
    const r = n([{ title: '가', done: 'failed', note: '로그인 실패: hong1234 님 비밀번호 오류' }], { needLogin: [{ accountId: 'a1' }] });
    expect(r).toMatchObject({ title: '상호대차 못 했어요 · 로그인이 풀렸어요', target: 'login:a1' });
    expect(r.title + r.text).not.toContain('hong1234');
  });
  it('시간 초과·한도·연체·이미 신청·무인예약', () => {
    expect(reasonOf('SocketTimeoutException: timeout')).toBe('site');
    expect(reasonOf('UnknownHostException: x')).toBe('site');
    expect(reasonOf('상호대차는 1인 3권까지예요')).toBe('limit');
    expect(reasonOf('연체 중인 책이 1권 있어요')).toBe('blocked');
    expect(n([{ title: '가', done: 'skipped', note: '', code: 'already' }]).title).toBe('새로 신청할 책이 없어요 · 이미 신청했거나 빌린 책이에요');
    expect(n([{ title: '가', done: 'failed', note: '무인예약은 1인 3권까지예요', kind: 'unmanned' }]).title).toBe('무인예약 못 했어요 · 신청할 수 있는 권수가 찼어요');
    expect(runErrorNotice(D, '시간 초과').title).toContain('연결이 안 됐어요');
    expect(runMissedNotice(D, '2026-12-21').key).toBe('auto-missed:2026-12-21');
  });
  it('잠금 화면: 번호·메일은 가리고 책 제목은 그대로', () => {
    expect(lockSafe('회원 EM0000156205 · 010-1234-5678 · a.b@c.kr')).toBe('회원 ••• · ••• · •••');
    expect(lockSafe('1984 · 1/23 수업')).toBe('1984 · 1/23 수업');
    expect(noticePayload(runErrorNotice(D, '')).id).toBeGreaterThan(999);
  });
  it('대출가능해진 책 여러 권은 한 건', () => {
    expect(readyNowNotices([], D)).toBeNull();
    expect(readyNowNotices([{ title: '가', libraries: ['석수'] }, { title: '나', libraries: ['만안'] }], D)!.title).toBe('2권 지금 신청하세요');
  });
});

describe('대출 가능 판정', () => {
  const copy = (interloan: boolean) => ({ bookKey: 'k', regNo: 'E', state: 'available' as const, dueDate: null, callNo: null, interloan, reserve: false });
  it('상호대차 버튼이 있는 도서관을 먼저 고른다', () => {
    const st = { fetchedAt: '', loans: [], interloans: [], reservations: [], suspendedUntil: null, notes: [] };
    const a = { id: 'a', nickname: 'a', sessionState: 'ok' as const, status: st };
    const h = (libraryId: string, il: boolean): LibraryHolding => ({ libraryId, state: 'available', items: [copy(il)] });
    const rows = planAutoApply([{ itemId: '1', title: '가', isbn13: '9780000000001', advice: { kind: 'interloan', sourceLibraryIds: ['anyang-manan', 'anyang-seoksu'], pickupId: 'p', message: '' }, holdings: [h('anyang-manan', false), h('anyang-seoksu', true)] }], [{ account: a, status: st, settings: { enabled: true, maxPerRun: 2, whenAllOnLoan: 'defer' } }], [a], [], RULES, D, ['anyang-manan']);
    expect(rows[0]!.action).toMatchObject({ kind: 'interloan', libraryId: 'anyang-seoksu' });
  });
  it('점검·오류 화면은 0권이 아니라 조회 실패', async () => {
    const c = anyangClient(async () => new Response('<html>시스템 점검 중</html>'));
    await expect(c.search('x')).rejects.toThrow('못 읽었어요');
    await expect(c.holdings({ speciesKey: '1', pubFormCode: 'MO' })).rejects.toThrow('못 읽었어요');
    const empty = anyangClient(async () => new Response('검색결과 총 <span id="totalCnt"> 0</span>'));
    expect((await empty.search('x')).items).toEqual([]);
  });
});

describe('실행 끝까지 (도서관 요청 없음, 가짜 응답)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
    useHost({
      request: async () => {
        throw new Error('SocketTimeoutException: timeout');
      },
      cookies: { get: async () => ({ cookie: '' }), set: async () => {}, clear: async () => {}, vaultGet: async () => ({ value: null }), vaultSet: async () => {}, vaultRemove: async () => {} },
      login: async () => ({ ok: false, reason: 'no_credentials' }),
    } as never);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const input = (): AutoRunInput => ({
    today: D,
    accounts: [{ id: 'a1', nickname: '엄마', sessionState: 'ok' }],
    autoSettings: { a1: { enabled: true, maxPerRun: 2, whenAllOnLoan: 'defer' } },
    reading: [{ id: 'r1', title: '가', isbn13: '9780000000001', confirmedIsbn: '9780000000001', week: '2026-12-21', order: 1 }],
    pickupId: 'p', savedPickupId: null, myLibraryIds: [], applyLog: [], rules: RULES, apiBase: '',
  });
  const run = async (av: Partial<Availability>) => {
    const p = runWeekly(input(), async () => av as Availability);
    await vi.runAllTimersAsync();
    return p;
  };
  it('안양 조회 실패를 "안양·의왕에 없어요"로 말하지 않는다', async () => {
    const r = await run({ advice: { kind: 'wishBook', message: '' }, holdings: [{ libraryId: 'anyang-seoksu', state: 'unknown' }] });
    expect(r.rows[0]).toMatchObject({ done: 'failed', code: 'site' });
    expect(noticeForRun(r, [], 'p', D, 'k').title).toContain('도서관 사이트에 연결이 안 됐어요');
  });
  it('내 서재를 못 읽은 것을 "권수를 다 썼어요"로 말하지 않는다', async () => {
    const r = await run({ book: { title: '가', authors: [], publisher: null, isbn13: '9780000000001', isbn10: null, thumbnail: null, year: null }, advice: { kind: 'interloan', sourceLibraryIds: ['anyang-seoksu'], pickupId: 'p', message: '' }, holdings: [{ libraryId: 'anyang-seoksu', state: 'available', items: [copyOf()] }] });
    expect(r.rows[0]!.done).toBe('failed');
    expect(['site', 'login']).toContain(r.rows[0]!.code);
    expect(r.rows[0]!.note).not.toContain('권수');
  });
  const copyOf = () => ({ bookKey: 'k', regNo: 'E', state: 'available' as const, dueDate: null, callNo: null, interloan: true, reserve: false });
});

describe('실행 기록', () => {
  const setup = () => {
    const repo = new Repo(new MemoryStore());
    repo.saveAccounts([{ id: 'a1', nickname: '엄마', sessionState: 'ok' }]);
    repo.saveSettings({ autoApply: { a1: { enabled: true, maxPerRun: 2, whenAllOnLoan: 'defer' } } } as never);
    repo.saveReadingList([{ id: 'r1', title: '가', isbn13: '9780000000001', confirmedIsbn: '9780000000001', week: '2026-12-21', order: 1 }]);
    return repo;
  };
  it('중간에 멈춘 실행은 기록에 남고, 이번 주 신청은 아직인 것으로 본다', () => {
    const repo = setup();
    saveFailedRun(repo, D, '멈춤');
    expect(repo.autoRuns<AutoRunResult>()[0]!.summary).toBe('멈춤');
    expect(weeklyMissed(repo, D, 2)).toBe(true);
  });
  it('다음 시도 날짜까지 기록하고 소장 현황은 두지 않는다', () => {
    const repo = setup();
    saveAutoRun(repo, { week: '2026-12-21', ranAt: `${D}T00:00:00Z`, test: false, summary: '', rows: [{ itemId: 'r1', title: '가', isbn13: null, done: 'failed', note: 'x' }], statuses: {}, needLogin: [], holdings: { r1: [] } });
    expect(repo.autoRuns<AutoRunResult>()[0]).toMatchObject({ rows: [{ retryTo: '2026-12-28' }] });
    expect(repo.autoRuns<AutoRunResult>()[0]!.holdings).toBeUndefined();
  });
  it('무인예약으로 받기로 한 책만 있으면 놓친 것이 아니다', () => {
    const repo = setup();
    repo.saveReadingList([{ id: 'r1', title: '가', isbn13: '9780000000001', confirmedIsbn: '9780000000001', week: '2026-12-21', order: 1, via: 'unmanned' }]);
    expect(weeklyMissed(repo, D, 2)).toBe(false);
  });
});
