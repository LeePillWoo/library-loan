// 매일 확인(auto-entry.ts mode=daily)의 반납·도착 알림: 빠지거나 두 번 가지 않는지. 가짜 호스트로 실제 코드를 그대로 돌린다 (도서관 요청 없음).
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import type { LibraryAccount } from '../src/core/account.ts';
import { noticeName } from '../src/core/notify.ts';
import { LocalStorageStore, Repo } from '../web/src/storage.ts';

const oldTz = process.env.TZ;
beforeAll(() => void (process.env.TZ = 'Asia/Seoul'));
afterAll(() => {
  if (oldTz === undefined) delete process.env.TZ;
  else process.env.TZ = oldTz;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type Phone = Map<string, string>;
/** 폰에 저장된 것(mem)으로 매일 확인을 한 번 돌리고, 뜬 폰 알림을 돌려준다 */
async function daily(now: string, mem: Phone, seed?: (r: Repo) => void) {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) });
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
    key: (i: number) => [...mem.keys()][i] ?? null,
    get length() {
      return mem.size;
    },
  });
  const repo = new Repo(new LocalStorageStore());
  // 몇 시간 전에 앱이나 주간 실행이 내 서재를 읽어 둔 상태
  repo.saveSettings({ lastSyncAt: new Date(Date.parse(now) - 3 * 3600_000).toISOString() });
  seed?.(repo);
  const posted: { id: number; title: string; text: string }[] = [];
  let done!: (v: unknown) => void;
  const finished = new Promise((r) => (done = r));
  vi.stubGlobal('location', { search: '?mode=daily' });
  vi.stubGlobal('window', { LIBRARY_LOAN_API: 'https://api.example', AutoHost: { postNotice: (j: string) => posted.push(JSON.parse(j)), setInterruptNotice() {}, finish: (j: string) => done(JSON.parse(j)) } });
  vi.resetModules();
  await import('../web/src/auto-entry.ts');
  expect(await finished).toEqual({ ok: true });
  vi.useRealTimers();
  return posted;
}

const account = (id: string, nickname: string, status: object, more = {}) =>
  ({ id, nickname, sessionState: 'ok', status: { fetchedAt: '2026-12-31T00:00:00Z', loans: [], interloans: [], reservations: [], suspendedUntil: null, notes: [], ...status }, ...more }) as unknown as LibraryAccount;
const loan = (title: string, dueDate: string) => ({ title, library: '석수도서관', loanDate: '2026-12-20', dueDate, overdueDays: 0, status: '대출중' });
const interloan = (title: string, status: string) => ({ title, from: '석수도서관', to: '귀인동', requestedAt: '2026-12-28', status, active: true });

it('별명이 같은 두 계정(안양·의왕)도 반납 알림을 각각 한 번씩', async () => {
  const phone: Phone = new Map();
  const seed = (r: Repo) => r.saveAccounts([account('a', '엄마', { loans: [loan('가짜 하나', '2027-01-01')] }), account('u', '엄마', { loans: [loan('가짜 둘', '2027-01-01')] }, { site: 'uiwang' })]);
  const p = await daily('2026-12-31T10:00:00+09:00', phone, seed);
  expect(p.map((n) => [n.title, n.text])).toEqual([
    ['엄마 · 반납 내일이에요', '가짜 하나 (1/1까지)'],
    ['엄마 · 반납 내일이에요', '가짜 둘 (1/1까지)'],
  ]);
  expect(new Set(p.map((n) => n.id)).size).toBe(2);
  expect(await daily('2026-12-31T22:00:00+09:00', phone)).toEqual([]);
});

it('알림 열쇠 이름: 별명이 하나뿐이면 예전 그대로, 순서를 바꿔도 같다', () => {
  const a = { id: 'a', nickname: '엄마' };
  const u = { id: 'u', nickname: '엄마' };
  const c = { id: 'c', nickname: '첫째' };
  expect([a, u, c].map((x) => noticeName(x, [a, u, c]))).toEqual(['엄마', '엄마#u', '첫째']);
  expect([a, u, c].map((x) => noticeName(x, [c, u, a]))).toEqual(['엄마', '엄마#u', '첫째']);
});

it('앱이 먼저 읽어 간 도착도 매일 확인이 한 번 알린다 (이미 알린 책은 다시 안 알림)', async () => {
  const phone: Phone = new Map();
  const arrivedStatus = { interloans: [interloan('도착한 책', '도착'), interloan('오는 중', '이동중')], reservations: [{ title: '예약 책', library: '만안도서관', reservedAt: '2026-12-20', status: '도착', active: true }] };
  const p = await daily('2026-12-31T18:00:00+09:00', phone, (r) => r.saveAccounts([account('a', '엄마', arrivedStatus)]));
  expect(p.map((n) => n.title)).toEqual(['엄마 · 상호대차 도착했어요', '엄마 · 예약한 책이 도착했어요']);
  expect(p[0]!.text).toBe('도착한 책 → 귀인동에서 빌리세요');
  expect(await daily('2027-01-01T06:00:00+09:00', phone)).toEqual([]);
  // 나중에 한 권 더 도착하면 그 책만
  const q = await daily('2027-01-01T18:00:00+09:00', phone, (r) => r.saveAccounts([account('a', '엄마', { ...arrivedStatus, interloans: [interloan('도착한 책', '도착'), interloan('오는 중', '도착')] })]));
  expect(q.filter((n) => n.title.includes('상호대차')).map((n) => n.text)).toEqual(['오는 중 → 귀인동에서 빌리세요']);
});

it('도착 알림을 꺼 두면 알리지 않는다', async () => {
  const p = await daily('2026-12-31T18:00:00+09:00', new Map(), (r) => {
    r.saveSettings({ notify: { ...r.settings().notify, arrival: false } });
    r.saveAccounts([account('a', '엄마', { interloans: [interloan('도착한 책', '도착')] })]);
  });
  expect(p).toEqual([]);
});
