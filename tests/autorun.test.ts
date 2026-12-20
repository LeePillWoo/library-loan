import { describe, expect, it } from 'vitest';
import { saveAutoRun, weeklyMissed, type AutoRunResult } from '../web/src/autorun.ts';
import { MemoryStore, Repo } from '../web/src/storage.ts';

// 2026-12-16 은 수요일(신청 요일 3), 그 주 월요일은 12-14
function setup() {
  const repo = new Repo(new MemoryStore());
  repo.saveAccounts([{ id: 'a1', nickname: '엄마', sessionState: 'ok' }]);
  repo.saveSettings({ autoApply: { a1: { enabled: true, maxPerRun: 2, whenAllOnLoan: 'reserve' } } as never });
  repo.saveReadingList([{ id: 'r1', title: '가짜 책', isbn13: '9780000000001', week: '2026-12-14', order: 1 }]);
  return repo;
}
const run = (over: Partial<AutoRunResult> = {}): AutoRunResult => ({ week: '2026-12-14', ranAt: '2026-12-16T00:00:00Z', test: false, summary: '', rows: [], statuses: {}, needLogin: [], ...over });

it('자동 신청 중 만료된 계정의 알림은 다시 로그인하면 지운다', () => {
  const repo = setup();
  saveAutoRun(repo, run({ needLogin: [{ accountId: 'a1', reason: '만료' }] }));
  const notice = { key: 'login:a1:2026-12-16', target: 'login:a1', at: '2026-12-16', title: '로그인', text: '만료' };
  repo.addNotices([notice]);
  expect(repo.notices()).toEqual([notice]);
  repo.updateAccount('a1', { sessionState: 'ok' });
  repo.updateAccount('a1', { sessionState: 'expired' });
  expect(repo.notices()).toEqual([]);
});

describe('놓친 주간 자동 신청', () => {
  it('신청 요일 이후인데 실행 기록이 없으면 놓친 것', () => {
    const repo = setup();
    expect(weeklyMissed(repo, '2026-12-16', 3)).toBe(true);
    expect(weeklyMissed(repo, '2026-12-17', 3)).toBe(true);
  });
  it('신청 요일 전이면 아직 아님', () => {
    expect(weeklyMissed(setup(), '2026-12-15', 3)).toBe(false);
  });
  it('실제 실행 기록이 있으면 아님, 시험 실행은 기록으로 치지 않음', () => {
    const repo = setup();
    repo.addAutoRun(run({ test: true }));
    expect(weeklyMissed(repo, '2026-12-16', 3)).toBe(true);
    repo.addAutoRun(run());
    expect(weeklyMissed(repo, '2026-12-16', 3)).toBe(false);
  });
  it('자동 신청을 켠 계정이 없으면 아님', () => {
    const repo = setup();
    repo.saveSettings({ autoApply: {} });
    expect(weeklyMissed(repo, '2026-12-16', 3)).toBe(false);
  });
});

describe('실행 결과 저장', () => {
  it('신청 기록을 남기고 넘긴 책은 다음 주로', () => {
    const repo = setup();
    saveAutoRun(repo, run({ rows: [{ itemId: 'r1', title: '가짜 책', isbn13: '9780000000001', done: 'deferred', note: '다음 주로', deferTo: '2026-12-21' }] }));
    expect(repo.readingList()[0]!.week).toBe('2026-12-21');
    saveAutoRun(repo, run({ rows: [{ itemId: 'r1', title: '가짜 책', isbn13: '9780000000001', done: 'applied', note: '신청함', accountId: 'a1', libraryName: '석수도서관' }] }));
    expect(repo.applyLog()[0]).toMatchObject({ accountName: '엄마', ok: true, kind: 'interloan' });
  });
  it('안 된 책은 다음 신청일 주로 넘겨 다시 시도 (설정으로 끌 수 있음)', () => {
    const repo = setup();
    const r = run({ rows: [{ itemId: 'r1', title: '가짜 책', isbn13: '9780000000001', done: 'failed', note: '로그인이 풀렸어요', accountId: 'a1' }] });
    saveAutoRun(repo, r);
    expect(r.rows[0]!.retryTo).toBe(repo.readingList()[0]!.week);
    expect(repo.readingList()[0]!.week! > r.week).toBe(true);
    const repo2 = setup();
    repo2.saveSettings({ retryFailed: false });
    const before = repo2.readingList()[0]!.week;
    saveAutoRun(repo2, run({ rows: [{ itemId: 'r1', title: '가짜 책', isbn13: null, done: 'failed', note: 'x', accountId: 'a1' }] }));
    expect(repo2.readingList()[0]!.week).toBe(before);
  });
});
