import { describe, expect, it } from 'vitest';
import { booksForWeek, routineDateThisWeek, routineLine, routinePhase, routineTitle } from '../src/core/routine.ts';
import type { ReadingItem } from '../src/core/schedule.ts';

const WED = 3;

describe('주간 신청 루틴 (기본 수요일)', () => {
  it('이번 주 수요일 날짜', () => {
    expect(routineDateThisWeek('2026-12-19', WED)).toBe('2026-12-16'); // 토요일 → 그 주 수요일
    expect(routineDateThisWeek('2026-12-21', WED)).toBe('2026-12-23'); // 월요일
    expect(routineDateThisWeek('2026-12-27', WED)).toBe('2026-12-23'); // 일요일도 같은 주
  });
  it('전·당일·후', () => {
    expect(routinePhase('2026-12-22', WED)).toBe('before');
    expect(routinePhase('2026-12-23', WED)).toBe('today');
    expect(routinePhase('2026-12-24', WED)).toBe('after');
    expect(routineTitle('2026-12-23', WED)).toContain('오늘은 신청하는 날');
    expect(routineTitle('2026-12-21', 5)).toBe('이번 주 금요일(12/25) 신청');
  });
  it('이번 주 책: 이번 주로 정한 안 읽은 책, 순서대로', () => {
    const items: ReadingItem[] = [
      { id: 'a', title: 'A', order: 2, week: '2026-12-21' },
      { id: 'b', title: 'B', order: 1, week: '2026-12-24' },
      { id: 'c', title: 'C', order: 0, week: '2026-12-21', done: true },
      { id: 'd', title: 'D', order: 3, week: '2026-12-28' },
      { id: 'e', title: 'E', order: 4, week: null },
    ];
    expect(booksForWeek(items, '2026-12-23').map((i) => i.id)).toEqual(['b', 'a']);
  });
  it('한 줄 요약', () => {
    expect(routineLine({ kind: 'interloan', sourceLibraryIds: [], pickupId: 'x', message: '' }).tone).toBe('go');
    expect(routineLine({ kind: 'reserveOrWatch', reservableLibraryIds: [], watchOnly: false, expectedDate: '2026-12-30', message: '' }).text).toContain('12/30');
    expect(routineLine({ kind: 'uiwangOnly', libraryIds: [], expectedDate: null, message: '' }).text).toContain('의왕');
  });
});
