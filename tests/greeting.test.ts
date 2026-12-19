import { describe, expect, it } from 'vitest';
import { greetSituations, greetSlot, greetingPool, inRange, pickGreeting, rememberGreeting, seoulHour, seoulParts, withName } from '../src/core/greeting.ts';
import { GREETINGS } from '../web/src/greetings.ts';

// 한국 시간 = UTC + 9
const kst = (y: number, m: number, d: number, hh: number, mm = 0) => new Date(Date.UTC(y, m - 1, d, hh - 9, mm));

describe('콩이 인사 시간대', () => {
  it('한국 시간으로 센다 (UTC 아님)', () => {
    expect(seoulHour(new Date('2026-12-19T15:40:00Z'))).toBe(0);
    expect(seoulParts(new Date('2026-12-19T15:40:00Z'))).toEqual({ date: '2026-12-20', hour: 0, weekday: 0 });
    expect(seoulHour(kst(2026, 12, 19, 23, 59))).toBe(23);
  });

  it('경계 시각', () => {
    expect([4, 5, 10, 11, 16, 17, 20, 21, 0].map(greetSlot)).toEqual(['night', 'morning', 'morning', 'day', 'day', 'evening', 'evening', 'night', 'night']);
  });

  it('밤 12시 40분엔 늦은 밤 문구만 (요일·계절 섞지 않음)', () => {
    const pool = greetingPool(GREETINGS, kst(2026, 12, 20, 0, 40));
    expect(pool).toEqual(GREETINGS.slot.night);
    expect(pool).not.toContain('좋은 아침이에요');
    expect(greetingPool(GREETINGS, kst(2026, 12, 15, 4, 59))).toEqual(GREETINGS.slot.night);
    expect(greetingPool(GREETINGS, kst(2026, 12, 15, 5, 0))).toContain('좋은 아침이에요');
    expect(greetingPool(GREETINGS, kst(2026, 12, 15, 11, 0))).toContain('오늘은 어떤 책을 빌려 볼까요');
    expect(greetingPool(GREETINGS, kst(2026, 12, 15, 17, 0))).toContain('오늘 저녁엔 무슨 책을 읽을까요');
    expect(greetingPool(GREETINGS, kst(2026, 12, 15, 21, 0))).toEqual(GREETINGS.slot.night);
  });

  it('요일·계절 문구가 섞인다', () => {
    const mon = greetingPool(GREETINGS, kst(2026, 12, 14, 9)); // 월요일
    expect(mon).toEqual(expect.arrayContaining(GREETINGS.weekday[1]!));
    expect(mon).not.toEqual(expect.arrayContaining(GREETINGS.weekday[5]!));
    expect(greetingPool(GREETINGS, kst(2026, 12, 18, 14))).toEqual(expect.arrayContaining(GREETINGS.weekday[5]!)); // 금요일
    expect(mon).toContain('손 시린 날엔 이불 속 책 읽기'); // 겨울
    expect(greetingPool(GREETINGS, kst(2027, 8, 2, 10))).toContain('여름방학, 읽고 싶던 책 다 읽어요');
  });

  it('명절이면 명절 문구, 상황이 있으면 상황이 먼저', () => {
    expect(greetingPool(GREETINGS, kst(2026, 12, 25, 10))).toContain('메리 크리스마스, 산타 책 받았어요?');
    expect(greetingPool(GREETINGS, kst(2027, 1, 1, 10))).toContain('새해 복 많이 받아요');
    expect(greetingPool(GREETINGS, kst(2026, 12, 25, 10), ['dueToday'])).toEqual(GREETINGS.situation.dueToday);
    expect(greetingPool(GREETINGS, kst(2026, 12, 20, 1), ['arrived'])).toEqual(GREETINGS.situation.arrived);
  });

  it('해를 넘는 기간', () => {
    expect(inRange('01-10', { from: '12-26', to: '02-20' })).toBe(true);
    expect(inRange('03-01', { from: '12-26', to: '02-20' })).toBe(false);
  });
});

describe('상황', () => {
  const base = { today: '2026-12-15', tomorrow: '2026-12-16', dueDates: [], arrived: 0, weekday: 2, applyWeekday: 2, booksThisWeek: 0, classDates: [] };
  it('앱이 아는 것만', () => {
    expect(greetSituations(base)).toEqual([]);
    expect(greetSituations({ ...base, dueDates: ['2026-12-15'], arrived: 1 })).toEqual(['dueToday', 'arrived']);
    expect(greetSituations({ ...base, dueDates: ['2026-12-16'] })).toEqual(['dueTomorrow']);
    expect(greetSituations({ ...base, booksThisWeek: 2 })).toEqual(['applyDay']);
    expect(greetSituations({ ...base, weekday: 6, classDates: ['2026-12-15'], booksThisWeek: 2 })).toEqual(['classDay']);
  });
});

describe('반복 방지', () => {
  it('최근 문구는 다시 안 고른다', () => {
    const pool = ['a', 'b', 'c'];
    for (let i = 0; i < 20; i++) expect(pickGreeting(pool, ['a', 'b'], Math.random)).toBe('c');
    // 다 최근이면 가장 오래전 것
    expect(pickGreeting(pool, ['c', 'a', 'b'])).toBe('b');
  });
  it('연속으로 열어도 같은 문구가 바로 다시 안 나온다', () => {
    let recent: string[] = [];
    let last = '';
    for (let i = 0; i < 200; i++) {
      const line = pickGreeting(GREETINGS.slot.morning, recent);
      // 최근 20개 안에 있던 문구는 안 나온다
      expect(recent).not.toContain(line);
      expect(line).not.toBe(last);
      recent = rememberGreeting(recent, line);
      last = line;
    }
    expect(recent).toHaveLength(20);
  });
});

describe('문구 데이터', () => {
  const all = [...Object.values(GREETINGS.slot).flat(), ...Object.values(GREETINGS.weekday).flat(), ...GREETINGS.season.flatMap((s) => s.lines), ...GREETINGS.holiday.flatMap((s) => s.lines), ...Object.values(GREETINGS.situation).flat()];
  it('시간대마다 40개 이상, 요일마다 8개 이상, 모두 250개 이상', () => {
    for (const lines of Object.values(GREETINGS.slot)) expect(lines.length).toBeGreaterThanOrEqual(40);
    expect(Object.keys(GREETINGS.weekday)).toHaveLength(7);
    for (const lines of Object.values(GREETINGS.weekday)) expect(lines.length).toBeGreaterThanOrEqual(8);
    for (const lines of Object.values(GREETINGS.situation)) expect(lines.length).toBeGreaterThanOrEqual(5);
    expect(all.length).toBeGreaterThanOrEqual(250);
  });
  it('같은 문구가 두 번 없다', () => {
    expect(new Set(all).size).toBe(all.length);
  });
  it('짧게(별명 붙여도 한 줄), 이모지·느낌표 없이', () => {
    for (const l of all) {
      expect(l.length).toBeLessThanOrEqual(24);
      expect(l).not.toMatch(/[!\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
    }
    expect(withName('엄마', '좋은 아침이에요')).toBe('엄마, 좋은 아침이에요');
  });
});
