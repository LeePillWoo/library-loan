import { describe, expect, it } from 'vitest';
import { appliedNotice, bookTarget, holdUntil, lateNotice, pickupDeadlineNotice, readyNotice, readyNowNotice } from '../src/core/notify.ts';

const T = '2026-12-21';

describe('신청 성공 알림 (모든 경로 공통)', () => {
  it('한 권: 제목·누구·어디서→받는 곳·도착 예상', () => {
    const n = appliedNotice([{ title: '소년이 온다', who: '엄마', from: '석수도서관', to: '귀인동 작은도서관', arrival: '12/24~12/28 도착 예상', kind: 'interloan' }], T, 'x')!;
    expect(n.title).toBe('상호대차 신청됐어요');
    expect(n.text).toBe('소년이 온다 · 엄마 · 석수도서관 → 귀인동 작은도서관 · 12/24~12/28 도착 예상');
    expect(n.target).toBe('book:소년이 온다');
  });
  it('여러 권은 한 건으로 묶음', () => {
    const items = ['가', '나', '다'].map((t) => ({ title: t, who: '첫째', from: null, to: '귀인동', arrival: null, kind: 'interloan' as const }));
    const n = appliedNotice(items, T, 'x')!;
    expect(n.title).toBe('상호대차 3권 신청됐어요');
    expect(n.text.split('\n')).toHaveLength(3);
    expect(n.target).toBe('book:가|나|다');
    expect(appliedNotice([], T, 'x')).toBeNull();
  });
  it('섞이면 "신청"', () => {
    expect(appliedNotice([{ title: '가', who: 'a', from: null, to: null, arrival: null, kind: 'unmanned' }, { title: '나', who: 'a', from: null, to: null, arrival: null, kind: 'interloan' }], T, 'x')!.title).toBe('신청 2권 신청됐어요');
  });
});

describe('찾아갈 기한', () => {
  it('기한을 모르면 도착 다음 날부터 3일 (월요일 휴관 빼고)', () => {
    expect(holdUntil('2026-12-17')).toBe('2026-12-20'); // 목 → 금·토·일
    expect(holdUntil('2026-12-19')).toBe('2026-12-23'); // 토 → 일·(월 빼고)화·수
  });
  it('하루 전 알림, 무인예약은 당일', () => {
    const n = pickupDeadlineNotice('엄마', [{ title: '가', where: '귀인동', until: '2026-12-22', kind: 'interloan' }, { title: '나', where: null, until: '2026-12-25', kind: 'interloan' }], T)!;
    expect(n.title).toBe('엄마 · 내일(12/22)까지 찾아가세요');
    expect(n.text).toBe('가 · 귀인동');
    expect(pickupDeadlineNotice('엄마', [{ title: '다', where: '글로벌', until: T, kind: 'unmanned' }], T)!.title).toMatch(/오늘 17시까지 무인예약/);
    expect(pickupDeadlineNotice('엄마', [{ title: '다', where: null, until: '2026-12-30', kind: 'interloan' }], T)).toBeNull();
  });
  it('기기에 들어감 / 예약 도착', () => {
    expect(readyNotice('첫째', [{ title: '가', where: '글로벌도서관 1층 입구', until: '2026-12-22', kind: 'unmanned' }], T)!.text).toBe('가 · 글로벌도서관 1층 입구 · 12/22 17시까지');
    expect(readyNotice('첫째', [{ title: '가', where: '내손', until: '2026-12-24', kind: 'reservation' }], T)!.title).toBe('첫째 · 예약한 책이 도착했어요');
  });
});

describe('다시 확인 알림', () => {
  it('지금 신청하세요 / 늦어질 수 있어요', () => {
    expect(readyNowNotice('가', ['석수도서관'], T).text).toBe('가 · 석수도서관에 대출가능해졌어요');
    const n = lateNotice('가', '2026-12-26', ['의왕 내손 무인예약대출로 빌리기'], T);
    expect(n.title).toBe('늦어질 수 있어요 · 수업 12/26');
    expect(n.text).toContain('무인예약');
    expect(bookTarget(['a|b'])).toBe('book:a b');
  });
});
