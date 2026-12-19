import { describe, expect, it } from 'vitest';
import { anyangSummary, autoInterloanTarget, markReadingVia, readingStatusLine, businessDaysBetween, deadlineRisk, loanRule, needsRecheck, nextRecheck, recheckDue, recheckLine } from '../src/core/loanrule.ts';
import type { LibraryHolding } from '../src/core/types.ts';
import type { ReadingItem } from '../src/core/schedule.ts';

const T = '2026-12-21'; // 월요일
const A = (state: LibraryHolding['state'], due: string | null = null): LibraryHolding => ({ libraryId: 'anyang-seoksu', state, earliestDue: due });
const U = (id: string, state: LibraryHolding['state']): LibraryHolding => ({ libraryId: id, state });
const NAESON = 'uiwang-naeson';
const BAEGUN = 'uiwang-baegun'; // 기기 없는 의왕 도서관

describe('날짜', () => {
  it('평일만 센다 (주말·휴관 제외)', () => {
    expect(businessDaysBetween('2026-12-21', '2026-12-26')).toBe(4); // 화~금
    expect(businessDaysBetween('2026-12-24', '2026-12-28')).toBe(1); // 금
    expect(businessDaysBetween('2026-12-21', '2026-12-26', (d) => d === '2026-12-25')).toBe(3);
  });
  it('수업일까지 남은 평일 5일 미만 빠듯, 3일 미만 늦음', () => {
    expect(deadlineRisk('2027-01-09', T)).toBe('ok');
    expect(deadlineRisk('2026-12-26', T)).toBe('tight');
    expect(deadlineRisk('2026-12-24', T)).toBe('late');
    expect(deadlineRisk(null, T)).toBeNull();
  });
  it('다시 확인: 반납예정일 다음 날, 없거나 지났으면 오늘', () => {
    expect(nextRecheck(T, '2026-12-23')).toBe('2026-12-24');
    expect(nextRecheck(T, null)).toBe(T);
    expect(nextRecheck(T, '2026-12-01')).toBe(T);
  });
  it('안양 상태 요약: 지난 반납예정일은 빼고 다가오는 날', () => {
    expect(anyangSummary([A('onLoan', '2026-12-01'), { libraryId: 'anyang-manan', state: 'onLoan', earliestDue: '2026-12-23' }], T)).toEqual({ state: 'onLoan', due: '2026-12-23' });
    expect(anyangSummary([A('notOwned')], T)).toEqual({ state: 'none', due: null });
  });
});

// 대출가능/대출중/없음 × 기기 도서관인지 × 읽을 목록인지 × 수업 마감
describe('대출 규칙 표', () => {
  const cases: Array<[string, LibraryHolding[], boolean, string | null, Partial<ReturnType<typeof loanRule>>]> = [
    // 직접 빌릴 책 (읽을 목록 아님)
    ['직접·내손 대출가능 → 무인예약', [A('notOwned'), U(NAESON, 'available')], false, null, { primary: 'unmanned', unmanned: [NAESON], reserve: [], watch: null }],
    ['직접·기기 없는 곳만 대출가능 → 버튼 없음', [A('notOwned'), U(BAEGUN, 'available')], false, null, { primary: 'none', unmanned: [], reserve: [], watch: null }],
    ['직접·의왕 대출중 → 예약', [A('notOwned'), U(NAESON, 'onLoan')], false, null, { primary: 'reserve', unmanned: [], reserve: [NAESON], watch: 'manual' }],
    ['직접·기기 없는 곳 대출중 → 예약', [A('notOwned'), U(BAEGUN, 'onLoan')], false, null, { primary: 'reserve', reserve: [BAEGUN] }],
    ['직접·어디에도 없음 → 버튼 없음', [A('notOwned')], false, null, { primary: 'none', unmanned: [], reserve: [], watch: null }],
    ['직접·안양 대출가능 → 상호대차', [A('available')], false, null, { primary: 'interloan', watch: null }],
    // 읽을 목록 책: 예약은 안 보임
    ['읽을·안양 대출가능 → 상호대차', [A('available'), U(NAESON, 'onLoan')], true, '2027-01-09', { primary: 'interloan', reserve: [], deadline: 'ok', watch: null }],
    ['읽을·안양 대출중 → 다시 확인(자동)', [A('onLoan', '2026-12-23'), U(NAESON, 'onLoan')], true, '2027-01-09', { primary: 'recheck', reserve: [], watch: 'auto', deadline: 'ok' }],
    ['읽을·안양 없음 → 할 일 없음', [A('notOwned')], true, null, { primary: 'none', reserve: [], watch: 'auto' }],
    ['읽을·안양 대출중·내손 대출가능·마감 빠듯 → 대안에 무인예약', [A('onLoan', '2026-12-23'), U(NAESON, 'available')], true, '2026-12-26', { primary: 'recheck', unmanned: [NAESON], deadline: 'tight', watch: 'auto' }],
    ['읽을·안양 대출중·마감 늦음', [A('onLoan', '2026-12-23')], true, '2026-12-24', { primary: 'recheck', deadline: 'late', alternatives: [] }],
  ];
  for (const [name, holdings, reading, needBy, want] of cases)
    it(name, () => {
      expect(loanRule({ holdings, reading, needBy, today: T })).toMatchObject(want);
    });

  it('대안: 받는 곳에 있으면 바로, 무인예약, 다른 곳 직접', () => {
    const r = loanRule({
      holdings: [A('onLoan', '2026-12-28'), { libraryId: 'anyang-manan', state: 'available' }, U(NAESON, 'available')],
      reading: true,
      needBy: '2026-12-24',
      today: T,
      pickupId: 'anyang-manan',
    });
    // 만안에 대출가능이면 안양 대출가능 → 상호대차가 할 일, 대안은 그대로 보여 준다
    expect(r.primary).toBe('interloan');
    expect(r.alternatives[0]).toMatch(/받는 곳.*가서 바로 빌리기/);
    expect(r.alternatives[1]).toMatch(/무인예약대출/);
  });
});

describe('다시 확인할 차례', () => {
  const applyDate = (week: string) => week.replace(/-(\d\d)$/, (_, d) => `-${String(Number(d) + 1).padStart(2, '0')}`); // 화요일
  it('신청일이 지났고 신청 안 된 읽을 목록 책', () => {
    expect(needsRecheck({ isbn13: '1', week: '2026-12-14' }, T, applyDate, false)).toBe(true);
    expect(needsRecheck({ isbn13: '1', week: '2026-12-21' }, T, applyDate, false)).toBe(false); // 이번 주 화요일 전
    expect(needsRecheck({ isbn13: '1', week: '2026-12-14' }, T, applyDate, true)).toBe(false); // 이미 신청
    expect(needsRecheck({ isbn13: '1', week: '2026-12-14', done: true }, T, applyDate, false)).toBe(false);
    expect(needsRecheck({ isbn13: null, week: '2026-12-14' }, T, applyDate, false)).toBe(false);
    expect(needsRecheck({ isbn13: '1', week: '2027-01-04', recheck: { state: 'onLoan', due: null, next: T, checkedAt: null } }, T, applyDate, false)).toBe(true);
  });
  it('반납예정일 전엔 묻지 않고, 하루 두 번까지', () => {
    const now = new Date('2026-12-21T03:00:00Z'); // 12시 KST
    expect(recheckDue({ state: 'onLoan', due: '2026-12-23', next: '2026-12-24', checkedAt: null }, now)).toBe(false);
    expect(recheckDue({ state: 'onLoan', due: null, next: T, checkedAt: '2026-12-20T20:00:00Z' }, now)).toBe(false);
    expect(recheckDue({ state: 'onLoan', due: null, next: T, checkedAt: '2026-12-20T10:00:00Z' }, now)).toBe(true);
  });
  it('카드 한 줄', () => {
    expect(recheckLine({ state: 'onLoan', due: '2026-12-23', next: '2026-12-24', checkedAt: null }, T)).toBe('대출중 · 12/23 반납예정 · 그 뒤 자동으로 다시 확인해요');
    expect(recheckLine({ state: 'onLoan', due: null, next: T, checkedAt: null }, T)).toBe('대출중 · 매일 다시 확인해요');
    expect(recheckLine(null, T)).toBeNull();
  });
});

describe('읽을 목록 책을 다른 방법으로 신청함 (via)', () => {
  const items: ReadingItem[] = [
    { id: '1', title: '샬롯의 거미줄', isbn13: '9788900000001', order: 0, recheck: { state: 'onLoan' as const, due: null, next: T, checkedAt: null } },
    { id: '2', title: '어린 왕자', isbn13: null, order: 1 },
    { id: '3', title: '샬롯의 거미줄', isbn13: '9788900000001', order: 2, done: true },
  ];
  const log = (p: Partial<{ title: string; isbn13: string | null; ok: boolean; test: boolean; kind: string }>) => ({ title: '샬롯의 거미줄', isbn13: '9788900000001', ok: true, test: false, kind: 'unmanned', at: '2026-12-21T09:00:00Z', ...p });
  it('무인예약 성공 → 그 책(안 읽은 것만)에 표시, 다시 확인 끝', () => {
    const out = markReadingVia(items, log({}))!;
    expect(out[0]).toMatchObject({ via: 'unmanned', viaAt: '2026-12-21', recheck: null });
    expect(out[2]!).not.toHaveProperty('via');
  });
  it('제목으로도 맞춤 (ISBN 없는 항목), 대출예약', () => {
    expect(markReadingVia(items, log({ title: '어린 왕자', isbn13: null, kind: 'reservation' }))![1]).toMatchObject({ via: 'reservation' });
  });
  it('상호대차·실패·같은 책 없음이면 그대로 (null)', () => {
    expect(markReadingVia(items, log({ kind: 'interloan' }))).toBeNull();
    expect(markReadingVia(items, log({ ok: false }))).toBeNull();
    expect(markReadingVia(items, log({ title: '다른 책', isbn13: '1' }))).toBeNull();
  });
  it('자동 상호대차·다시 확인에서 빠짐', () => {
    const it2 = markReadingVia(items, log({}))![0]!;
    expect(autoInterloanTarget(it2)).toBe(false);
    expect(autoInterloanTarget(items[1]!)).toBe(true);
    expect(needsRecheck(it2, T, () => '2000-01-01', false)).toBe(false);
  });
  it('카드 한 줄', () => {
    expect(readingStatusLine({ via: 'reservation', viaAt: '2026-12-21' }, T)).toBe('대출예약으로 신청함 (12/21) · 자동 상호대차 안 해요');
  });
});
