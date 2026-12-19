import { describe, expect, it } from 'vitest';
import { greetSlot, greetingText, seoulHour } from '../src/core/greeting.ts';

// 한국 시간 = UTC + 9
const kst = (hh: number, mm = 0) => new Date(Date.UTC(2026, 11, 19, hh - 9, mm));

describe('콩이 인사 시간대', () => {
  it('한국 시간으로 센다 (UTC 아님)', () => {
    expect(seoulHour(kst(0, 40))).toBe(0);
    expect(seoulHour(new Date('2026-12-19T15:40:00Z'))).toBe(0);
    expect(seoulHour(kst(23, 59))).toBe(23);
  });

  it('경계 시각', () => {
    expect([4, 5, 10, 11, 16, 17, 20, 21, 0].map(greetSlot)).toEqual(['night', 'morning', 'morning', 'day', 'day', 'evening', 'evening', 'night', 'night']);
  });

  it('밤 12시 40분엔 아침 인사가 아니다', () => {
    expect(greetingText('엄마', kst(0, 40))).toBe('엄마, 아직 안 잤어요? 푹 자요');
    expect(greetingText(null, kst(4, 59))).toBe('아직 안 잤어요? 푹 자요');
    expect(greetingText(null, kst(5, 0))).toBe('좋은 아침이에요');
    expect(greetingText('', kst(11, 0))).toBe('오늘은 어떤 책을 빌려 볼까요');
    expect(greetingText(null, kst(17, 0))).toBe('오늘 저녁엔 무슨 책을 읽을까요');
    expect(greetingText(null, kst(21, 0))).toBe('아직 안 잤어요? 푹 자요');
  });
});
