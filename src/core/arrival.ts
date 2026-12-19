// 상호대차 도착 예상: 신청 다음 날부터 3~5 일(주말·받는 곳 정기 휴관일은 세지 않음)
// 도서관 안내의 "보통 3~5일"을 그대로 날짜로 바꾼 것일 뿐, 실제는 책 상태·운송에 따라 달라진다.
import { isRegularClosedDay, toIsoDate, weekdayName } from './libraries.ts';
import type { Library } from './types.ts';

export const ARRIVAL_DAYS = { min: 3, max: 5 };

function parse(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
}

/** 신청한 날(YYYY-MM-DD) → 도착 예상 첫날·끝날 */
export function arrivalWindow(requestedIso: string, pickup: Library | null | undefined, days = ARRIVAL_DAYS): { from: string; to: string } {
  const d = parse(requestedIso);
  let count = 0;
  let from = '';
  while (count < days.max) {
    d.setDate(d.getDate() + 1);
    const wd = d.getDay();
    if (wd === 0 || wd === 6) continue;
    if (pickup && isRegularClosedDay(pickup, d)) continue;
    count++;
    if (count === days.min) from = toIsoDate(d);
  }
  return { from, to: toIsoDate(d) };
}

const md = (iso: string) => {
  const d = parse(iso);
  return `${d.getMonth() + 1}/${d.getDate()}(${weekdayName(d.getDay())})`;
};

/** "보통 12/24(목)~12/28(월)쯤 도착" */
export function arrivalText(requestedIso: string, pickup: Library | null | undefined): string {
  const w = arrivalWindow(requestedIso, pickup);
  return `보통 ${md(w.from)}~${md(w.to)}쯤 도착`;
}

/** 좁은 자리용: "12/23~12/25 도착 예상" */
export function arrivalShort(requestedIso: string, pickup: Library | null | undefined): string {
  const w = arrivalWindow(requestedIso, pickup);
  const s = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
  return `${s(w.from)}~${s(w.to)} 도착 예상`;
}
