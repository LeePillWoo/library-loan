// 한국 시간 오전 9시 전에는 UTC 날짜가 하루 전이다. 저장한 시각에서 날짜를 꺼내는 곳이 폰 날짜로 읽는지 본다.
// 백그라운드(auto-entry.ts)는 가짜 호스트·가짜 서버 응답으로 실제 코드를 그대로 돌린다 (도서관 요청 없음).
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { localDay, localStamp } from '../src/core/libraries.ts';
import { markReadingVia } from '../src/core/loanrule.ts';
import { setMark } from '../src/core/read-tags.ts';
import type { ReadingItem } from '../src/core/schedule.ts';
import { secondCopyInfo } from '../src/core/twoweek.ts';
import type { LibraryHolding } from '../src/core/types.ts';
import { bookStage } from '../src/core/weekplan.ts';
import { mockHoldings, mockLibInfo, UW_SAMPLE_ISBN } from '../src/sources/mock.ts';
import { saveAutoRun } from '../web/src/autorun.ts';
import { LocalStorageStore, MemoryStore, Repo } from '../web/src/storage.ts';

const oldTz = process.env.TZ;
beforeAll(() => {
  process.env.TZ = 'Asia/Seoul';
  expect(new Date('2026-12-21T15:30:00Z').getHours()).toBe(0);
});
afterAll(() => {
  if (oldTz === undefined) delete process.env.TZ;
  else process.env.TZ = oldTz;
});

/** 2026-12-21 은 월요일 */
const TIMES = ['00:30', '08:59', '09:00'];
const at = (day: string, time: string) => new Date(`${day}T${time}:00+09:00`).toISOString();
const ISBN = '9780000000001';
const onLoan = (libraryId: string, earliestDue: string): LibraryHolding => ({ libraryId, state: 'onLoan', earliestDue });

describe.each(TIMES)('한국 시간 %s', (time) => {
  it('시각에서 꺼낸 날짜는 폰 날짜', () => {
    expect(localDay(at('2026-12-22', time))).toBe('2026-12-22');
    expect(localDay('2026-12-22')).toBe('2026-12-22');
    expect(localStamp(at('2026-12-22', time))).toBe(`2026-12-22 ${time}:00`);
  });

  it('읽음 체크한 날은 폰 날짜, 이미 저장된 날짜는 그대로', () => {
    const book = { title: '구름빵' };
    const now = at('2026-12-22', time);
    const s = setMark({ marks: [], tags: [] }, book, { read: true }, now);
    expect(s.marks[0]!.readAt).toBe('2026-12-22');
    const old = { marks: [{ ...s.marks[0]!, readAt: '2026-12-01' }], tags: [] };
    expect(setMark(old, book, { tags: ['딸'] }, now).marks[0]).toMatchObject({ readAt: '2026-12-01', tags: ['딸'] });
    expect(setMark(old, book, { read: true }, now).marks[0]!.readAt).toBe('2026-12-01');
  });

  it.each(['Asia/Seoul', 'UTC'])('샘플 데이터(MOCK=1)의 오늘·반납예정일도 한국 날짜 (서버 시간대 %s)', async (tz) => {
    process.env.TZ = tz;
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(at('2026-12-22', time)) });
    try {
      expect(mockLibInfo().libs['anyang-seoksu']!.off![0]![0]).toBe('2026-12-22');
      const h = await mockHoldings.lookup({ id: 'uiwang-global' } as never, UW_SAMPLE_ISBN);
      expect(h.earliestDue).toBe('2026-12-31');
    } finally {
      vi.useRealTimers();
      process.env.TZ = 'Asia/Seoul';
    }
  });

  it('자동 신청에서 못 받은 책: 어제가 반납예정일이던 권이 아니라 앞으로 올 반납예정일로 다시 확인', () => {
    const repo = new Repo(new MemoryStore());
    repo.saveReadingList([{ id: 'r1', title: '가', isbn13: ISBN, week: '2026-12-21', order: 1 }]);
    const holdings = { r1: [onLoan('anyang-seoksu', '2026-12-21'), onLoan('anyang-manan', '2026-12-28')] };
    saveAutoRun(repo, { week: '2026-12-21', ranAt: at('2026-12-22', time), test: false, summary: '', rows: [{ itemId: 'r1', title: '가', isbn13: ISBN, done: 'deferred', note: '' }], statuses: {}, needLogin: [] }, { holdings });
    expect(repo.readingList()[0]!.recheck).toMatchObject({ due: '2026-12-28', next: '2026-12-29' });
  });

  it('신청 기록: 무인예약한 날, 반납 다음 날 다시 신청, 120일 경계', () => {
    const item = { id: 'r1', title: '가나다라', isbn13: ISBN, order: 1 } as ReadingItem;
    const e = { title: '가나다라', isbn13: ISBN, ok: true, at: at('2026-12-22', time) };
    expect(markReadingVia([item], { ...e, kind: 'unmanned' })![0]!.viaAt).toBe('2026-12-22');
    const stage = bookStage(item, { accounts: [], history: [{ title: '가나다라', isbn13: ISBN, accountId: 'a', returnedAt: '2026-12-21' }], applyLog: [{ ...e, accountId: 'a' }] } as never);
    expect(stage).toMatchObject({ stage: 'applied', date: '2026-12-22' });
    expect(secondCopyInfo({ title: '가나다라' }, [], [{ ...e, at: at('2026-08-24', time) }], '2026-12-22').first).toBe(true);
  });

  it('책 이력: 같은 날 같은 일은 한 줄', () => {
    const repo = new Repo(new MemoryStore());
    const ev = (t: string) => ({ key: 'k', title: '가', at: at('2026-12-22', t), kind: 'apply' as const, text: '신청' });
    repo.addBookEvents([ev(time)]);
    repo.addBookEvents([ev('21:00')]);
    expect(repo.bookEvents('k')).toHaveLength(1);
  });
});

describe('백그라운드 다시 확인 (auto-entry.ts)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function runDaily(now: string, seed: (repo: Repo) => void, holdings: LibraryHolding[]) {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) });
    const mem = new Map<string, string>();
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
    seed(repo);
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(String(url));
      // 물어본 책과 같은 도서관 책의 소장으로 답한다
      const q = new URL(String(url)).searchParams;
      return new Response(JSON.stringify({ book: { title: q.get('title'), authors: [q.get('authors') ?? ''], isbn13: q.get('isbn') }, holdings, advice: { kind: 'wishBook', message: '' } }));
    });
    let done!: (v: { ok: boolean; error?: string }) => void;
    const finished = new Promise<{ ok: boolean; error?: string }>((r) => (done = r));
    vi.stubGlobal('location', { search: '?mode=daily' });
    vi.stubGlobal('window', { LIBRARY_LOAN_API: 'https://api.example', AutoHost: { postNotice() {}, setInterruptNotice() {}, finish: (j: string) => done(JSON.parse(j)) } });
    vi.resetModules();
    await import('../web/src/auto-entry.ts');
    expect(await finished).toEqual({ ok: true });
    return { repo, asked };
  }
  const applied = (title: string, when: string) => ({ id: when, accountId: 'a', accountName: '엄마', title, isbn13: ISBN, at: when, ok: true, kind: 'interloan' as const, libraryName: '석수도서관', pickupName: null, message: '', test: false });

  it('첫 주 도서관에만 있으면 이어 읽기 안내를 저장하고, 다음부터는 묻지 않는다', async () => {
    const second: ReadingItem = { id: 'p2', title: '두 주 책', authors: ['김가짜'], isbn13: ISBN, week: '2026-12-14', order: 1, needBy: '2027-01-09', pair: { otherId: 'p1', part: 2 } };
    const seed = (list: ReadingItem[]) => (repo: Repo) => {
      repo.saveReadingList(list);
      repo.addApplyLog(applied('두 주 책', at('2026-12-15', '10:00')));
    };
    const only: LibraryHolding[] = [{ libraryId: 'anyang-seoksu', state: 'onLoan', earliestDue: '2026-12-30' }];
    const a = await runDaily(at('2026-12-22', '10:00'), seed([second]), only);
    expect(a.asked).toHaveLength(1);
    const saved = a.repo.readingList();
    expect(saved[0]!.flag).toMatch(/^둘째 주는 첫 주 책을 이어 읽어요/);
    const b = await runDaily(at('2026-12-23', '10:00'), seed(saved), only);
    expect(b.asked).toHaveLength(0);
    expect(b.repo.readingList()[0]!.flag).toBe(saved[0]!.flag);
  });

  it('다시 확인이 다른 책에 붙어 있던 안내는 건드리지 않는다', async () => {
    const { repo } = await runDaily(at('2026-12-22', '10:00'), (r) => r.saveReadingList([{ id: 'r1', title: '가', authors: ['김가짜'], isbn13: ISBN, week: '2026-12-14', order: 1, flag: '확인해 주세요' }]), [onLoan('anyang-seoksu', '2026-12-30')]);
    expect(repo.readingList()[0]).toMatchObject({ flag: '확인해 주세요', recheck: { due: '2026-12-30' } });
  });

  it.each(TIMES)('월요일 %s 에 신청한 이번 주 책은 다시 확인하지 않는다', async (time) => {
    const { asked } = await runDaily(at('2026-12-23', '10:00'), (r) => {
      r.saveReadingList([{ id: 'r1', title: '가', isbn13: ISBN, week: '2026-12-21', order: 1 }]);
      r.addApplyLog(applied('가', at('2026-12-21', time)));
    }, [onLoan('anyang-seoksu', '2026-12-30')]);
    expect(asked).toHaveLength(0);
  });
});
