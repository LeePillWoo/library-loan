import { describe, expect, it } from 'vitest';
import { addBusinessDays, computeQuota, recordDates, type LoanRecord } from '../src/core/quota.ts';
import { groupByWeek, moveItem, weekLabel, weekStart, type ReadingItem } from '../src/core/schedule.ts';
import { sortByMyLibraries } from '../src/core/sort.ts';

const rec = (kind: LoanRecord['kind'], status: LoanRecord['status']): LoanRecord => ({
  id: Math.random().toString(36),
  kind,
  status,
  title: 't',
  libraryId: 'anyang-seoksu',
  requestedAt: '2026-12-18',
});

describe('computeQuota', () => {
  it('아무것도 없으면 상호대차 3, 예약 2', () => {
    expect(computeQuota([], 0)).toMatchObject({ interloanLeft: 3, reservationLeft: 2 });
  });
  it('이미 4권 빌렸으면 상호대차 1권만 (대출 한도 5권에 포함)', () => {
    expect(computeQuota([], 4).interloanLeft).toBe(1);
  });
  it('진행 중 상호대차는 두 한도 모두에서 빠진다', () => {
    const q = computeQuota([rec('interloan', 'requested'), rec('interloan', 'arrived')], 2);
    expect(q.interloanLeft).toBe(1); // min(3-2, 5-2-2)
  });
  it('대출로 넘어간/취소된 기록은 진행 중이 아니다', () => {
    const q = computeQuota([rec('interloan', 'borrowed'), rec('interloan', 'cancelled'), rec('reservation', 'requested')], 0);
    expect(q).toMatchObject({ activeInterloans: 0, interloanLeft: 3, reservationLeft: 1 });
  });
  it('한도가 차면 0 과 경고', () => {
    const q = computeQuota([], 5);
    expect(q.interloanLeft).toBe(0);
    expect(q.warnings.length).toBeGreaterThan(0);
  });
});

describe('날짜', () => {
  it('영업일 3~5일 (주말 제외): 금요일 신청 → 수~금 도착', () => {
    expect(addBusinessDays('2026-12-18', 3)).toBe('2026-12-23');
    expect(addBusinessDays('2026-12-18', 5)).toBe('2026-12-25');
  });
  it('대출일 + 14일 = 반납 기한', () => {
    const r = { ...rec('interloan', 'borrowed'), borrowedAt: '2026-12-20' };
    expect(recordDates(r).dueDate).toBe('2027-01-03');
  });
});

describe('주차 스케줄', () => {
  const items: ReadingItem[] = [
    { id: 'a', title: 'A', order: 0, week: '2026-12-23' },
    { id: 'b', title: 'B', order: 1, week: '2026-12-21' },
    { id: 'c', title: 'C', order: 2, week: null },
    { id: 'd', title: 'D', order: 3, week: '2026-12-14' },
  ];
  it('주 시작은 월요일', () => {
    expect(weekStart('2026-12-20')).toBe('2026-12-14'); // 일요일 → 그 주 월요일
    expect(weekStart('2026-12-21')).toBe('2026-12-21');
  });
  it('주 이름', () => {
    expect(weekLabel('2026-12-14')).toBe('12월 2째 주 (12/14~12/20)');
  });
  it('주별 묶기: 날짜순, 날짜 미정은 마지막', () => {
    const g = groupByWeek(items);
    expect(g.map((x) => x.week)).toEqual(['2026-12-14', '2026-12-21', null]);
    expect(g[1]!.items.map((i) => i.id)).toEqual(['a', 'b']);
  });
  it('같은 주 안에서 순서 바꾸기', () => {
    const moved = moveItem(items, 'b', -1);
    expect(groupByWeek(moved)[1]!.items.map((i) => i.id)).toEqual(['b', 'a']);
    expect(moveItem(items, 'd', -1)).toBe(items); // 그 주 맨 위라 그대로
  });
});

describe('내 도서관 정렬', () => {
  const rows = [{ libraryId: 'x' }, { libraryId: 'y' }, { libraryId: 'z' }];
  it('고른 순서대로, 나머지는 뒤에', () => {
    expect(sortByMyLibraries(rows, ['z', 'x'], false).map((r) => r.libraryId)).toEqual(['z', 'x', 'y']);
  });
  it('내 도서관만', () => {
    expect(sortByMyLibraries(rows, ['z'], true).map((r) => r.libraryId)).toEqual(['z']);
  });
  it('고른 게 없으면 전체 그대로', () => {
    expect(sortByMyLibraries(rows, [], true)).toEqual(rows);
  });
});
