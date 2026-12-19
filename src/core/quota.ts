import rulesJson from '../../config/rules.json' with { type: 'json' };
import { toIsoDate } from './libraries.ts';

export const RULES = {
  interloanMax: rulesJson.interloanMax,
  loanMax: rulesJson.loanMax,
  reservationMax: rulesJson.reservationMax,
  loanDays: rulesJson.loanDays,
  deliveryDaysMin: rulesJson.deliveryDaysMin,
  deliveryDaysMax: rulesJson.deliveryDaysMax,
};
export type Rules = typeof RULES;

export type RecordKind = 'interloan' | 'reservation';
export type RecordStatus = 'requested' | 'arrived' | 'borrowed' | 'returned' | 'cancelled';

/** 사용자가 "신청함"으로 남긴 기록. 앱은 신청을 대신하지 않으므로 기록도 사용자가 한다. */
export interface LoanRecord {
  id: string;
  kind: RecordKind;
  title: string;
  isbn13?: string | null;
  /** 책이 있던 도서관 (예약이면 예약한 도서관) */
  libraryId: string;
  /** 상호대차 수령처 */
  pickupId?: string | null;
  status: RecordStatus;
  requestedAt: string; // YYYY-MM-DD
  /** 도착 문자에 적힌 수령 기한 (사용자 입력) */
  pickupDeadline?: string | null;
  borrowedAt?: string | null;
  note?: string | null;
}

const ACTIVE: RecordStatus[] = ['requested', 'arrived'];

export interface Quota {
  loansNow: number;
  activeInterloans: number;
  activeReservations: number;
  interloanLeft: number;
  reservationLeft: number;
  warnings: string[];
}

/**
 * 남은 권수 계산.
 * - 상호대차: 1인 3권 이하, 그리고 대출 한도 5권에 포함 (이미 4권 빌렸으면 1권만)
 * - 예약: 1인 2권
 * loansNow 는 지금 빌리고 있는 책 수 (사용자 입력, 상호대차로 받아 빌린 책 포함).
 */
export function computeQuota(records: LoanRecord[], loansNow: number, rules: Rules = RULES): Quota {
  const loans = Math.max(0, Math.floor(loansNow || 0));
  const activeInterloans = records.filter((r) => r.kind === 'interloan' && ACTIVE.includes(r.status)).length;
  const activeReservations = records.filter((r) => r.kind === 'reservation' && ACTIVE.includes(r.status)).length;
  const interloanLeft = Math.max(
    0,
    Math.min(rules.interloanMax - activeInterloans, rules.loanMax - loans - activeInterloans),
  );
  const reservationLeft = Math.max(0, rules.reservationMax - activeReservations);
  const warnings: string[] = [];
  if (loans + activeInterloans >= rules.loanMax) warnings.push(`대출 한도 ${rules.loanMax}권이 찼어요 (대출 ${loans} + 상호대차 진행 ${activeInterloans})`);
  if (activeInterloans >= rules.interloanMax) warnings.push(`상호대차는 1인 ${rules.interloanMax}권까지예요`);
  if (activeReservations >= rules.reservationMax) warnings.push(`예약은 1인 ${rules.reservationMax}권까지예요`);
  return { loansNow: loans, activeInterloans, activeReservations, interloanLeft, reservationLeft, warnings };
}

/** 주말을 빼고 영업일 n일 뒤 (휴관일은 모름 → 화면에 '휴관일은 더 걸림' 표시) */
export function addBusinessDays(iso: string, n: number): string {
  const d = parseIso(iso);
  let left = n;
  while (left > 0) {
    d.setDate(d.getDate() + 1);
    const w = d.getDay();
    if (w !== 0 && w !== 6) left--;
  }
  return toIsoDate(d);
}

export function addDays(iso: string, n: number): string {
  const d = parseIso(iso);
  d.setDate(d.getDate() + n);
  return toIsoDate(d);
}

export function parseIso(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1);
}

/** 기록 한 건의 날짜 정보: 도착 예상, 수령 기한, 반납 기한 */
export function recordDates(r: LoanRecord, rules: Rules = RULES) {
  return {
    arrivalFrom: r.kind === 'interloan' ? addBusinessDays(r.requestedAt, rules.deliveryDaysMin) : null,
    arrivalTo: r.kind === 'interloan' ? addBusinessDays(r.requestedAt, rules.deliveryDaysMax) : null,
    pickupDeadline: r.pickupDeadline ?? null,
    dueDate: r.borrowedAt ? addDays(r.borrowedAt, rules.loanDays) : null,
  };
}
