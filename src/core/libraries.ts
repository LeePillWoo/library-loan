import librariesJson from '../../config/libraries.json' with { type: 'json' };
import type { Library } from './types.ts';

export const LIBRARIES: Library[] = librariesJson.libraries as Library[];

export function libraryById(id: string, libs: Library[] = LIBRARIES): Library | undefined {
  return libs.find((l) => l.id === id);
}

/** 임시휴관 중인지. until 이 연도("2027")나 날짜("2027-03-01")면 그 전까지 휴관으로 본다. */
export function isTemporarilyClosed(lib: Library, today: Date = new Date()): boolean {
  const c = lib.temporaryClosure;
  if (!c) return false;
  const day = toIsoDate(today);
  if (c.from && day < c.from) return false;
  if (!c.until) return true;
  // "2027" → 2027-01-01 이전까지 휴관
  const until = /^\d{4}$/.test(c.until) ? `${c.until}-01-01` : c.until;
  return day < until;
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

/** 해당 날짜가 정기 휴관일인지 ("월", "금" 같은 요일 표기만 해석) */
export function isRegularClosedDay(lib: Library, date: Date): boolean {
  if (!lib.closedDays) return false;
  return lib.closedDays.includes(WEEKDAYS[date.getDay()]!);
}

/** 수령처로 쓸 수 있는지: 안양시 소속, 스마트도서관 아님, 휴관 아님 */
export function pickupProblem(lib: Library, today: Date = new Date()): string | null {
  if (lib.city !== 'anyang') return '안양시 도서관만 상호대차 수령처가 될 수 있어요';
  if (lib.pickup === false) return '수령처로 쓸 수 없는 도서관이에요';
  if (isTemporarilyClosed(lib, today)) return `휴관 중이에요 (${lib.temporaryClosure?.note ?? ''})`;
  return null;
}

export function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
