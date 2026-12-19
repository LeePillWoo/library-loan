// 학원 커리큘럼의 책 없는 주 (가짜 응답)
import { describe, expect, it } from 'vitest';
import { academyGaps, DEFAULT_GAP_REASON, emptyWeekReason, gapNote, mergeGapWeeks, upcomingGaps } from '../src/core/academy-gaps.ts';
import { academyWeeks } from '../src/core/academy.ts';

const row = (classDate: string, title: string, itemId = '7', extra: Record<string, unknown> = {}) => ({ result: { title, classDate, year: '2027', itemId, ...extra } });

describe('책 없는 주', () => {
  it('itemId 0 행은 책 목록에선 빠지고 빈 칸으로 이유와 함께 남는다', () => {
    const data = {
      crcl: [row('0109', '가짜 책 하나'), row('0116', '레벨 테스트', '0'), row('0123', '가짜 책 둘'), row('0130', '', '0', { className: '설 연휴 휴강' })],
    };
    expect(academyWeeks(data).map((w) => w.classDate)).toEqual(['2027-01-09', '2027-01-23']);
    expect(academyGaps(data)).toEqual([
      { classDate: '2027-01-16', label: '테스트 주간', reason: '이번 주는 테스트 주간이라 책이 없어요' },
      // 반 이름 칸에서도 이유를 찾는다 (휴강이 먼저 맞음)
      { classDate: '2027-01-30', label: '휴강', reason: '이번 주는 휴강이라 책이 없어요' },
    ]);
  });
  it('이유 뽑기: 아는 말 → 정해진 문장, 모르는 말 → 괄호로, 아무것도 없으면 기본 문장', () => {
    expect(emptyWeekReason({ title: '방학' }).reason).toBe('이번 주는 방학이라 책이 없어요');
    expect(emptyWeekReason({ title: '도서 미정' }).label).toBe('책 미정');
    expect(emptyWeekReason({ title: '독서 골든벨' })).toEqual({ label: '독서 골든벨', reason: '이번 주는 책이 없어요 (독서 골든벨)' });
    expect(emptyWeekReason({ title: '', imgURL: 'https://example.invalid/test.png' }).reason).toBe(DEFAULT_GAP_REASON);
  });
  it('응답에 아예 없는 주(같은 과정 안, 3주 이하)도 빈 칸, 그 주에 책이 있으면 빈 칸 아님', () => {
    const data = { crcl: [row('0109', '가짜 책 하나'), row('0123', '가짜 책 둘'), row('0123', '시험', '0'), row('0320', '가짜 책 셋')] };
    expect(academyGaps(data)).toEqual([{ classDate: '2027-01-16', label: '책 없음', reason: DEFAULT_GAP_REASON }]);
  });
  it('다음 과정(주차만 있는 행)도 날짜를 계산한다', () => {
    const data = { nextYear: '2027', nextStartDate: '0306', crcl: [{ result: { title: '가짜 책', weekDate: '1', itemId: '3' } }, { result: { title: '테스트', weekDate: '2', itemId: '0' } }] };
    expect(academyGaps(data).map((g) => g.classDate)).toEqual(['2027-03-13']);
  });
  it('오류 응답이면 빈 칸 없음, 지난 주는 빼고, 짧은 글', () => {
    expect(academyGaps({ error: 'error2' })).toEqual([]);
    const gaps = [
      { classDate: '2026-12-12', label: '휴강', reason: '' },
      { classDate: '2026-12-26', label: '테스트 주간', reason: '' },
      { classDate: '2027-01-09', label: '휴강', reason: '' },
    ];
    expect(upcomingGaps(gaps, '2026-12-19').length).toBe(2);
    expect(gapNote(upcomingGaps(gaps, '2026-12-19'))).toBe('책 없는 주: 12/26 테스트 주간, 1/9 휴강');
    expect(gapNote([])).toBe('');
  });
  it('스케줄: 없는 수업 주를 0권으로 끼워 넣는다 (날짜순, 미정은 맨 뒤)', () => {
    const w = (saturday: string | null) => ({ saturday, books: [1], current: false, past: false, estimated: false });
    const out = mergeGapWeeks([w('2027-01-09'), w(null)], ['2027-01-16', '2027-01-09', '2027-01-02'], '2026-12-30');
    expect(out.map((x) => [x.saturday, x.books.length])).toEqual([
      ['2027-01-02', 0],
      ['2027-01-09', 1],
      ['2027-01-16', 0],
      [null, 1],
    ]);
    expect(out[0]!.current).toBe(true);
  });
});
