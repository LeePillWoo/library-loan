import { describe, expect, it } from 'vitest';
import { bookStage, needText, saturdayOf, stageCounts, weekPlan, type StageSources } from '../src/core/weekplan.ts';
import type { LibraryAccount, MyLibraryStatus } from '../src/core/account.ts';
import type { ReadingItem } from '../src/core/schedule.ts';

const status = (p: Partial<MyLibraryStatus>): MyLibraryStatus => ({ fetchedAt: '2026-12-19T00:00:00Z', loans: [], interloans: [], reservations: [], suspendedUntil: null, notes: [], ...p });
const acc = (id: string, nickname: string, s: Partial<MyLibraryStatus>): LibraryAccount => ({ id, nickname, status: status(s) });
const none: StageSources = { accounts: [], applyLog: [], history: [] };
const item = (p: Partial<ReadingItem>): ReadingItem => ({ id: p.title ?? 'x', title: 'x', order: 0, ...p });

describe('수업 토요일', () => {
  it('그 주 토요일', () => {
    expect(saturdayOf('2026-12-21')).toBe('2026-12-26');
    expect(saturdayOf('2026-12-26')).toBe('2026-12-26');
    expect(saturdayOf('2026-12-27')).toBe('2026-12-26');
  });
});

describe('책 단계', () => {
  it('대출중 > 도착 > 신청됨 > 반납 > 신청 전', () => {
    const t = { title: '마당을 나온 암탉' };
    expect(bookStage(t, none).stage).toBe('before');
    const applied = { ...none, applyLog: [{ accountId: 'a', title: '마당을 나온 암탉', at: '2026-12-08T10:00:00Z', ok: true, kind: 'interloan' as const }] };
    expect(bookStage(t, applied)).toMatchObject({ stage: 'applied', date: '2026-12-08' });
    const returned = { ...applied, history: [{ id: 'h', accountId: 'a', site: 'anyang' as const, title: '마당을 나온 암탉', library: null, loanDate: '2026-12-11', dueDate: '2026-12-25', returnedAt: '2026-12-18', seenAt: '2026-12-11' }] };
    expect(bookStage(t, returned)).toMatchObject({ stage: 'returned', date: '2026-12-18' });
    const onSite = { ...none, accounts: [acc('a', '첫째', { interloans: [{ title: '마당을 나온 암탉 : 개정판', from: null, to: null, requestedAt: '2026-12-08', status: '신청', active: true }] })] };
    expect(bookStage(t, onSite)).toMatchObject({ stage: 'applied', who: '첫째' });
    const arrived = { ...none, accounts: [acc('a', '첫째', { interloans: [{ title: '마당을 나온 암탉', from: null, to: null, requestedAt: '2026-12-08', status: '도착', active: true, pickupBy: '2026-12-20' }] })] };
    expect(bookStage(t, arrived)).toMatchObject({ stage: 'arrived', date: '2026-12-20' });
    const loan = { ...none, accounts: [acc('b', '엄마', {}), acc('a', '첫째', { loans: [{ title: '마당을 나온 암탉', library: null, loanDate: '2026-12-11', dueDate: '2026-12-25', overdueDays: 0, status: null }] })] };
    expect(bookStage(t, loan)).toMatchObject({ stage: 'loan', who: '첫째', date: '2026-12-25' });
  });
  it('반납 뒤 다시 신청했으면 신청됨', () => {
    const src: StageSources = {
      accounts: [],
      applyLog: [{ accountId: 'a', title: '책', at: '2026-12-19T10:00:00Z', ok: true, kind: 'interloan' }],
      history: [{ id: 'h', accountId: 'a', site: 'anyang', title: '책', library: null, loanDate: null, dueDate: null, returnedAt: '2026-12-01', seenAt: '2026-11-20' }],
    };
    expect(bookStage({ title: '책' }, src).stage).toBe('applied');
  });
});

describe('읽을 목록과 스케줄의 신청일', () => {
  // 2주 전으로 넣은 책 (수업 1/23 → 신청 주 1/4)
  const book = item({ title: '가', needBy: '2027-01-23', week: '2027-01-04' });
  const line = (leadWeeks: number, today = '2026-12-31', src = none, b = book) => needText(b, src, today, { applyWeekday: 2, leadWeeks });
  it("'몇 주 전'을 바꿔도 이미 넣은 책은 두 화면이 같은 날짜", () => {
    for (const lead of [1, 2, 3, 4]) {
      expect(weekPlan([book], none, '2026-12-31', { applyWeekday: 2, leadWeeks: lead })[0]!.books[0]!.applyDate).toBe('2027-01-05');
      expect(line(lead)).toContain('수업 1/23(토) · 신청 1/5(화)');
    }
    expect(line(3, '2027-01-06')).toContain('수업 1/23(토) · 지금 바로 신청');
    // 신청 주를 정하지 않은 책만 설정을 따른다
    expect(line(3, '2026-12-20', none, { ...book, week: null })).toContain('신청 12/29(화)');
  });
  it('이미 신청한 책에 지금 신청하라고 하지 않는다', () => {
    const src = { ...none, applyLog: [{ accountId: 'a', title: '가', at: '2027-01-05T01:00:00Z', ok: true, kind: 'interloan' as const }] };
    expect(line(2, '2027-01-06', src)).toBe('수업 1/23(토) · 신청됨');
  });
});

describe('주 목록', () => {
  const today = '2026-12-19';
  it('수업일 → 그 주 토요일, 읽을 주만 → N주 뒤 토요일(예상), 둘 다 없으면 맨 뒤', () => {
    const items = [
      item({ id: '1', title: '가', needBy: '2027-01-09', week: '2026-12-21', order: 0 }),
      item({ id: '2', title: '나', week: '2026-12-21', order: 1 }),
      item({ id: '3', title: '다', order: 2 }),
      item({ id: '4', title: '라', needBy: '2026-12-12', week: '2026-11-23', order: 3 }),
    ];
    const w = weekPlan(items, none, today, { applyWeekday: 2, leadWeeks: 2 });
    expect(w.map((x) => x.saturday)).toEqual(['2026-12-12', '2027-01-09', null]);
    expect(w[0]).toMatchObject({ past: true, current: false });
    expect(w[1]!.books.map((b) => b.item.id)).toEqual(['1', '2']);
    expect(w[1]!.estimated).toBe(false);
    // 신청일 = 읽을 주의 화요일
    expect(w[1]!.books[0]!.applyDate).toBe('2026-12-22');
    expect(w[1]!.books[0]!.late).toBe(false);
    // 지난 신청일인데 신청 전 → 늦음
    expect(w[0]!.books[0]).toMatchObject({ applyDate: '2026-11-24', late: true });
    expect(w[2]!.books[0]!.applyDate).toBeNull();
  });
  it('읽을 주가 없으면 수업일에서 신청일 계산, 이번 주 표시', () => {
    const w = weekPlan([item({ title: '가', needBy: '2026-12-19' })], none, today, { applyWeekday: 2 });
    expect(w[0]).toMatchObject({ saturday: '2026-12-19', current: true });
    expect(w[0]!.books[0]!.applyDate).toBe('2026-12-01');
    expect(stageCounts(w[0]!.books)).toMatchObject({ before: 1, applied: 0 });
  });
  it('읽을 주만 있는 주는 예상으로 표시', () => {
    const w = weekPlan([item({ title: '가', week: '2026-12-21' })], none, today, { applyWeekday: 2, leadWeeks: 2 });
    expect(w[0]).toMatchObject({ saturday: '2027-01-09', estimated: true });
  });
});
