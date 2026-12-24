// 첫 화면 콩이 인사 고르기 (순수 함수). 문구는 web/src/greetings.ts (데이터만).
// 시간은 한국 시간(Asia/Seoul) 기준: 폰 시간대가 달라도 한국 시간으로 인사한다.
// 05~11 아침 · 11~17 낮 · 17~21 저녁 · 21~05 늦은 밤
// 고르는 순서: 앱이 아는 상황(오늘 반납·도착·신청일·수업일) → 명절 → 시간대 + 요일 + 계절 문구에서 랜덤.
// 늦은 밤엔 요일·계절·명절 문구를 쓰지 않는다(자라는 말이 먼저). 최근에 보여 준 문구(20개)는 다시 고르지 않는다.
export type GreetSlot = 'morning' | 'day' | 'evening' | 'night';
export type GreetSituation = 'dueToday' | 'dueTomorrow' | 'arrived' | 'applyDay' | 'classDay';

export interface DateRangeLines {
  /** 'MM-DD' (from > to 이면 해를 넘김) */
  from: string;
  to: string;
  lines: string[];
}

export interface GreetingData {
  slot: Record<GreetSlot, string[]>;
  weekday: Record<number, string[]>;
  season: DateRangeLines[];
  holiday: DateRangeLines[];
  situation: Record<GreetSituation, string[]>;
}

const SEOUL = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', weekday: 'short' });
const WD: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** 한국 시간의 날짜·시·요일 */
export function seoulParts(d: Date = new Date()): { date: string; hour: number; weekday: number } {
  const p = Object.fromEntries(SEOUL.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24, weekday: WD[p.weekday ?? ''] ?? d.getDay() };
}

/** 한국 날짜의 낮 12시. 서버(Workers)는 UTC 라 한국 오전 9시 전엔 '오늘'이 하루 늦다 → 날짜로 판단하는 곳에 이걸 넘긴다 */
export const seoulNoon = (d: Date = new Date()) => new Date(`${seoulParts(d).date}T12:00:00`);

/** 한국 시간의 시(0~23) */
export const seoulHour = (d: Date = new Date()) => seoulParts(d).hour;

export function greetSlot(hour: number): GreetSlot {
  if (hour >= 5 && hour < 11) return 'morning';
  if (hour >= 11 && hour < 17) return 'day';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
}

/** 'MM-DD' 가 범위 안인지 (해를 넘는 범위 포함) */
export function inRange(md: string, r: { from: string; to: string }): boolean {
  return r.from <= r.to ? md >= r.from && md <= r.to : md >= r.from || md <= r.to;
}

/** 지금 쓸 수 있는 문구 묶음. 앞 묶음이 비어 있지 않으면 그것만 쓴다 */
export function greetingPool(data: GreetingData, d: Date, situations: GreetSituation[] = []): string[] {
  const sit = situations.flatMap((s) => data.situation[s] ?? []);
  if (sit.length) return sit;
  const { date, hour, weekday } = seoulParts(d);
  const slot = greetSlot(hour);
  if (slot === 'night') return data.slot.night;
  const md = date.slice(5);
  const holiday = data.holiday.filter((h) => inRange(md, h)).flatMap((h) => h.lines);
  if (holiday.length) return holiday;
  return [...data.slot[slot], ...(data.weekday[weekday] ?? []), ...data.season.filter((s) => inRange(md, s)).flatMap((s) => s.lines)];
}

/**
 * 하나 고르기. recent(최근 보여 준 것, 최신 먼저)에 있는 문구는 빼고 랜덤.
 * 묶음이 다 최근이면 가장 오래전에 보여 준 것.
 */
export function pickGreeting(pool: string[], recent: string[] = [], rand: () => number = Math.random): string {
  if (!pool.length) return '';
  const fresh = pool.filter((x) => !recent.includes(x));
  if (fresh.length) return fresh[Math.min(fresh.length - 1, Math.floor(rand() * fresh.length))]!;
  return [...pool].sort((a, b) => recent.indexOf(b) - recent.indexOf(a))[0]!;
}

/** 최근 목록에 넣기 (최신 먼저, keep 개. 기본 최근 20개는 다시 안 고른다) */
export const rememberGreeting = (recent: string[], line: string, keep = 20) => [line, ...recent.filter((x) => x !== line)].slice(0, keep);

/** 앱이 아는 상황 (오늘 반납·내일 반납·도착한 책·신청 요일에 이번 주 책·오늘 수업 책) */
export function greetSituations(o: { today: string; tomorrow: string; dueDates: string[]; arrived: number; weekday: number; applyWeekday: number; booksThisWeek: number; classDates: string[] }): GreetSituation[] {
  const out: GreetSituation[] = [];
  if (o.dueDates.includes(o.today)) out.push('dueToday');
  else if (o.dueDates.includes(o.tomorrow)) out.push('dueTomorrow');
  if (o.arrived > 0) out.push('arrived');
  if (o.classDates.includes(o.today)) out.push('classDay');
  if (o.weekday === o.applyWeekday && o.booksThisWeek > 0) out.push('applyDay');
  return out;
}

/** 인사 한 줄 (별명이 있으면 앞에) */
export const withName = (who: string | null | undefined, line: string) => `${who ? `${who}, ` : ''}${line}`;
