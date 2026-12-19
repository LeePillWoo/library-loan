// 도서관 계정(가족 여러 명)별 내 서재 상태 → 남은 권수·신청 막기·중복 경고. 순수 함수.
import type { LoginProblem } from './login-failure.ts';
import type { InterloanItem, LoanItem, ReservationItem } from '../sources/anyang-mypage.ts';
import { RULES, type Rules } from './quota.ts';

/** 폰에 저장하는 계정. 비밀번호는 없다 (로그인은 도서관 화면에서 직접, 세션 쿠키만 보관) */
export interface LibraryAccount {
  id: string;
  /** 앱에서만 보이는 이름 (예: 엄마, 첫째) */
  nickname: string;
  /** 마지막으로 세션이 살아 있음을 확인한 시각 */
  sessionCheckedAt?: string | null;
  sessionState?: 'none' | 'ok' | 'expired';
  /** 이 폰에 로그인 정보를 암호화해 두고 세션이 끊기면 자동으로 다시 로그인 (사용자가 켰을 때만. 값 자체는 여기 없음) */
  autoLogin?: boolean;
  /** 마지막으로 읽은 내 서재 */
  status?: MyLibraryStatus | null;
  /** 어느 도서관 회원 계정인지 (없으면 안양). 의왕은 의왕시 도서관 자체 회원 */
  site?: 'anyang' | 'uiwang';
  /** 자동 로그인이 비밀번호 틀림·정기 변경·보안문자로 막힘 (사람이 다시 로그인하면 지움). src/core/login-failure.ts */
  loginProblem?: LoginProblem | null;
  /** 마지막 로그인 실패 한 줄 (비밀번호·아이디 없음) */
  loginFail?: string | null;
  /** 로그인 상태를 마지막으로 확인한 시각 (살아 있든 풀렸든) */
  loginCheckedAt?: string | null;
}

export interface MyLibraryStatus {
  fetchedAt: string;
  loans: LoanItem[];
  interloans: InterloanItem[];
  reservations: ReservationItem[];
  suspendedUntil: string | null;
  notes: string[];
  /** 화면은 받았는데 목록을 읽지 못한 칸 (0건과 구분) */
  unreadable?: Array<'loans' | 'interloans' | 'reservations'>;
}

export interface AccountQuota {
  loans: number;
  overdue: LoanItem[];
  activeInterloans: number;
  activeReservations: number;
  interloanLeft: number;
  reservationLeft: number;
  /** 상호대차 신청을 막는 이유 (비어 있으면 신청 가능) */
  interloanBlocks: string[];
  reservationBlocks: string[];
}

/**
 * 규정(config/rules.json):
 * - 상호대차 1인 3권 이하, 대출 한도 5권에 포함 (대출 + 진행 중 상호대차 ≤ 5)
 * - 예약 1인 2권
 * - 연체 중이거나 대출 정지면 신청 불가
 */
export function accountQuota(s: MyLibraryStatus, todayIso: string, rules: Rules = RULES): AccountQuota {
  const loans = s.loans.length;
  const overdue = s.loans.filter((l) => l.overdueDays > 0 || (l.dueDate != null && l.dueDate < todayIso));
  const activeInterloans = s.interloans.filter((i) => i.active).length;
  const activeReservations = s.reservations.filter((r) => r.active).length;
  const interloanLeft = Math.max(0, Math.min(rules.interloanMax - activeInterloans, rules.loanMax - loans - activeInterloans));
  const reservationLeft = Math.max(0, rules.reservationMax - activeReservations);
  const common: string[] = [];
  if (s.suspendedUntil && s.suspendedUntil >= todayIso)
    common.push(s.suspendedUntil.startsWith('9999') ? '대출 정지 중이에요' : `대출 정지 중이에요 (${s.suspendedUntil}까지)`);
  if (overdue.length) common.push(`연체 중인 책이 ${overdue.length}권 있어요 (${overdue[0]!.title}${overdue.length > 1 ? ' 외' : ''})`);
  const interloanBlocks = [...common];
  if (activeInterloans >= rules.interloanMax) interloanBlocks.push(`상호대차는 1인 ${rules.interloanMax}권까지예요 (진행 ${activeInterloans}권)`);
  else if (loans + activeInterloans >= rules.loanMax) interloanBlocks.push(`대출 한도 ${rules.loanMax}권이 찼어요 (대출 ${loans} + 상호대차 ${activeInterloans})`);
  const reservationBlocks = [...common];
  if (activeReservations >= rules.reservationMax) reservationBlocks.push(`예약은 1인 ${rules.reservationMax}권까지예요`);
  return { loans, overdue, activeInterloans, activeReservations, interloanLeft, reservationLeft, interloanBlocks, reservationBlocks };
}

/** 비교용 제목 (공백·부제·문장부호 무시) */
export function titleKey(s: string): string {
  return s
    .split(/\s[:=/]\s|\s-\s/)[0]!
    .replace(/\[[^\]]*\]|\([^)]*\)/g, '')
    .replace(/[\s·.,:;!?'"\-]/g, '')
    .toLowerCase();
}

export interface ApplyLogEntry {
  accountId: string;
  title: string;
  isbn13?: string | null;
  at: string;
  ok: boolean;
  kind: 'interloan' | 'reservation' | 'unmanned';
}

/**
 * 다른 가족 계정이 같은 책을 이미 신청했는지.
 * 내 서재(진행 중 상호대차·예약·대출)와 이 폰의 신청 기록 둘 다 본다.
 */
export function duplicateWarnings(
  book: { title: string; isbn13?: string | null },
  accountId: string,
  accounts: LibraryAccount[],
  log: ApplyLogEntry[] = [],
): string[] {
  const key = titleKey(book.title);
  const same = (t: string) => {
    const k = titleKey(t);
    return !!k && (k === key || (k.length >= 4 && key.length >= 4 && (k.startsWith(key) || key.startsWith(k))));
  };
  const out: string[] = [];
  for (const a of accounts) {
    const who = a.id === accountId ? '이 계정' : a.nickname;
    const s = a.status;
    if (s) {
      if (s.interloans.some((i) => i.active && same(i.title))) out.push(`${who}: 이미 상호대차 신청한 책이에요`);
      else if (s.reservations.some((r) => r.active && same(r.title))) out.push(`${who}: 이미 예약한 책이에요`);
      else if (s.loans.some((l) => same(l.title))) out.push(`${who}: 지금 빌려 읽는 중이에요`);
      else if (log.some((e) => e.ok && e.accountId === a.id && (e.isbn13 && book.isbn13 ? e.isbn13 === book.isbn13 : same(e.title))))
        out.push(`${who}: 이 앱으로 신청한 기록이 있어요`);
    } else if (log.some((e) => e.ok && e.accountId === a.id && (e.isbn13 && book.isbn13 ? e.isbn13 === book.isbn13 : same(e.title)))) {
      out.push(`${who}: 이 앱으로 신청한 기록이 있어요`);
    }
  }
  return out;
}

/** 두 날짜(YYYY-MM-DD) 사이 일수 (b - a) */
export function daysBetween(a: string, b: string): number {
  const p = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  return Math.round((p(b) - p(a)) / 864e5);
}

/** "D-3", 오늘이면 "오늘", 지났으면 "연체 n일" */
export function dLabel(todayIso: string, dueIso: string): string {
  const n = daysBetween(todayIso, dueIso);
  return n > 0 ? `D-${n}` : n === 0 ? '오늘' : `연체 ${-n}일`;
}

export interface HomeSummary {
  loans: number;
  /** 가장 가까운 반납예정일 */
  nearestDue: string | null;
  /** 오는 중(상호대차 진행) 권수와 그중 도착해 수령 대기인 권수 */
  incoming: number;
  arrived: number;
  /** 도착 전인 것 중 가장 이른 신청일 (도착 예상 계산용) */
  earliestRequest: string | null;
  reservations: number;
}

/** 홈 요약 타일용: 내 서재에서 읽어 온 값 기준 */
export function homeSummary(st: MyLibraryStatus): HomeSummary {
  const dues = st.loans.map((l) => l.dueDate).filter((d): d is string => !!d).sort();
  const active = st.interloans.filter((i) => i.active);
  const arrived = active.filter((i) => /도착|수령\s*대기|비치/.test(i.status ?? '')).length;
  const pending = active.filter((i) => !/도착|수령\s*대기|비치/.test(i.status ?? ''));
  const reqs = pending.map((i) => i.requestedAt).filter((d): d is string => !!d).sort();
  return {
    loans: st.loans.length,
    nearestDue: dues[0] ?? null,
    incoming: active.length,
    arrived,
    earliestRequest: reqs[0] ?? null,
    reservations: st.reservations.filter((r) => r.active).length,
  };
}
