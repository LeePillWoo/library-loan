// 수업일(책이 필요한 날) → 신청일·도착 예상·반납기한 예상.
// 가족 규칙(주인 결정): 수업일이 든 주(월요일 시작)에서 N주 전(기본 2주) 주의 신청 요일(기본 화요일)에 상호대차를 신청한다.
// 예: 수업 1/23(토) → 1/18 주 → 2주 전 1/4 주 → 화요일 1/5 신청(18일 전) → 3~5일 뒤 도착 → 14일 대출.
import { arrivalWindow } from './arrival.ts';
import type { Library } from './types.ts';

export const DEFAULT_LEAD_WEEKS = 2;

function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + n)).toISOString().slice(0, 10);
}
const dow = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
};
/** 그 날이 든 주의 월요일 */
export const mondayOf = (iso: string) => addDays(iso, -((dow(iso) + 6) % 7));

/** 수업일 → 신청일 (YYYY-MM-DD) */
export function applyDateFor(classDate: string, applyWeekday: number, leadWeeks = DEFAULT_LEAD_WEEKS): string {
  const monday = addDays(mondayOf(classDate), -7 * Math.max(0, leadWeeks));
  return addDays(monday, (applyWeekday + 6) % 7);
}

export interface NeedPlan {
  classDate: string;
  applyDate: string;
  /** 신청일이 오늘보다 앞 → 지금 바로 신청 */
  late: boolean;
  arrivalFrom: string;
  arrivalTo: string;
  /** 늦게 도착하면 이날까지 반납 (도착 끝날 + 대출일수) */
  dueBy: string;
  /** 도착 예상 끝날이 수업일보다 늦음 */
  arrivesLate: boolean;
  /** 반납기한이 수업일보다 앞 (일찍 도착하면 수업 전에 돌려줘야 함) */
  dueBeforeClass: boolean;
}

/** 수업일 기준 날짜 계획. 신청일이 지났으면 오늘 신청한다고 보고 도착·반납을 다시 계산 */
export function needPlan(classDate: string, todayIso: string, opts: { applyWeekday: number; leadWeeks?: number; loanDays?: number; pickup?: Library | null; /** 이미 정해 둔 신청일 (읽을 목록에 넣은 책은 그 신청 주를 따른다) */ applyDate?: string | null }): NeedPlan {
  const planned = opts.applyDate ?? applyDateFor(classDate, opts.applyWeekday, opts.leadWeeks ?? DEFAULT_LEAD_WEEKS);
  const late = planned < todayIso;
  const apply = late ? todayIso : planned;
  const w = arrivalWindow(apply, opts.pickup ?? null);
  const loan = opts.loanDays ?? 14;
  // 일찍 도착(from)해서 바로 빌리면 반납기한이 가장 이르다
  const earliestDue = addDays(w.from, loan);
  return {
    classDate,
    applyDate: planned,
    late,
    arrivalFrom: w.from,
    arrivalTo: w.to,
    dueBy: addDays(w.to, loan),
    arrivesLate: w.to > classDate,
    dueBeforeClass: earliestDue < classDate,
  };
}
