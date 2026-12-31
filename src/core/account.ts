// 도서관 계정(가족 여러 명)별 내 서재 상태 → 남은 권수·신청 막기·중복 경고. 순수 함수.
import { sameTitle } from './same-book.ts';
import type { LoginProblem } from './login-failure.ts';
import type { InterloanItem, LoanItem, ReservationItem } from '../sources/anyang-mypage.ts';
import { RULES, type Rules } from './quota.ts';

/** 계정이 어느 도서관 것인지 화면에 쓰는 글자 */
export const siteName = (a: Pick<LibraryAccount, 'site'>): '안양' | '의왕' => (a.site === 'uiwang' ? '의왕' : '안양');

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

/**
 * 이번에 못 읽은 칸(unreadable)은 0건이 아니라 지난번 내용을 그대로 둔다.
 * 비워 두면 도착 알림이 다시 오고, 이미 신청한 책을 못 알아보고, 남은 권수가 많게 나온다.
 */
export function keepUnreadable(prev: MyLibraryStatus | null | undefined, next: MyLibraryStatus): MyLibraryStatus {
  const out = { ...next };
  for (const k of next.unreadable ?? []) if (!next[k].length && prev?.[k]?.length) Object.assign(out, { [k]: prev[k] });
  return out;
}

/** 목록을 못 읽었고 지난번 내용도 없음 → 권수를 모른다 ('0권'·'없음'이라고 하지 않는다) */
export const unreadList = (st: MyLibraryStatus, key: 'loans' | 'interloans' | 'reservations') => !!st.unreadable?.includes(key) && !st[key].length;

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
  /** 무인예약대출 (의왕만. 안양은 0) */
  activeUnmanned: number;
  unmannedLeft: number;
  unmannedBlocks: string[];
  /** 대출 한도가 찬 도서관 이름 (의왕: 도서관마다 한도. 대출 + 진행 중 무인예약) */
  fullLibraries: string[];
}

/** 의왕 무인예약 줄이 아직 진행 중인지 (취소·대출 끝난 건 빼고) */
const unmannedActive = (r: ReservationItem) => r.active && !/취소|거절|반려|미수령|만료|대출완료|대출됨|수령완료/.test(r.status ?? '');

/**
 * 규정(config/rules.json):
 * - 안양: 상호대차 1인 3권 이하, 대출 한도 5권에 포함 (대출 + 진행 중 상호대차 ≤ 5), 예약 1인 2권
 * - 의왕(rules.site 'uiwang'): 도서관마다 1인 5권, 예약 1인 2권(무인예약 줄은 빼고), 무인예약 1인 3권, 상호대차는 앱에서 안 함
 * - 연체 중이거나 대출 정지면 신청 불가
 */
export function accountQuota(s: MyLibraryStatus, todayIso: string, rules: Rules = RULES): AccountQuota {
  const uw = rules.site === 'uiwang';
  const loans = s.loans.length;
  const overdue = s.loans.filter((l) => l.overdueDays > 0 || (l.dueDate != null && l.dueDate < todayIso));
  const activeInterloans = s.interloans.filter((i) => i.active).length;
  const activeReservations = s.reservations.filter((r) => r.active && !(uw && r.unmanned)).length;
  const unmannedRows = uw ? s.reservations.filter((r) => r.unmanned && unmannedActive(r)) : [];
  const activeUnmanned = unmannedRows.length;
  const common: string[] = [];
  if (s.suspendedUntil && s.suspendedUntil >= todayIso)
    common.push(s.suspendedUntil.startsWith('9999') ? '대출 정지 중이에요' : `대출 정지 중이에요 (${s.suspendedUntil}까지)`);
  if (overdue.length) common.push(`연체 중인 책이 ${overdue.length}권 있어요 (${overdue[0]!.title}${overdue.length > 1 ? ' 외' : ''})`);
  const reservationLeft = Math.max(0, rules.reservationMax - activeReservations);
  const reservationBlocks = [...common];
  if (activeReservations >= rules.reservationMax) reservationBlocks.push(`예약은 1인 ${rules.reservationMax}권까지예요`);

  if (uw) {
    // 도서관마다 한도: 그 도서관 대출 + 진행 중 무인예약(기기에서 빌리면 대출이 된다)
    const per = new Map<string, number>();
    for (const l of s.loans) if (l.library) per.set(l.library, (per.get(l.library) ?? 0) + 1);
    for (const r of unmannedRows) if (r.library) per.set(r.library, (per.get(r.library) ?? 0) + 1);
    const fullLibraries = [...per].filter(([, n]) => n >= rules.loanMax).map(([k]) => k);
    const max = rules.unmannedMax ?? 0;
    const unmannedBlocks = [...common];
    if (activeUnmanned >= max) unmannedBlocks.push(`무인예약은 1인 ${max}권까지예요 (지금 ${activeUnmanned}권)`);
    return {
      loans,
      overdue,
      activeInterloans: 0,
      activeReservations,
      interloanLeft: 0,
      reservationLeft,
      interloanBlocks: ['의왕 계정은 앱에서 상호대차를 하지 않아요'],
      reservationBlocks,
      activeUnmanned,
      unmannedLeft: Math.max(0, max - activeUnmanned),
      unmannedBlocks,
      fullLibraries,
    };
  }

  const interloanLeft = Math.max(0, Math.min(rules.interloanMax - activeInterloans, rules.loanMax - loans - activeInterloans));
  const interloanBlocks = [...common];
  if (activeInterloans >= rules.interloanMax) interloanBlocks.push(`상호대차는 1인 ${rules.interloanMax}권까지예요 (진행 ${activeInterloans}권)`);
  else if (loans + activeInterloans >= rules.loanMax) interloanBlocks.push(`대출 한도 ${rules.loanMax}권이 찼어요 (대출 ${loans} + 상호대차 ${activeInterloans})`);
  return {
    loans,
    overdue,
    activeInterloans,
    activeReservations,
    interloanLeft,
    reservationLeft,
    interloanBlocks,
    reservationBlocks,
    activeUnmanned: 0,
    unmannedLeft: 0,
    unmannedBlocks: [],
    fullLibraries: loans + activeInterloans >= rules.loanMax ? ['안양시 도서관'] : [],
  };
}

/** 그 도서관 대출 한도가 찼는지 (의왕 도서관 이름은 '내손도서관'·'내손글마루'처럼 달라서 앞 두 글자로도 맞춘다) */
export function libraryFull(q: AccountQuota, libraryName: string | null | undefined): string | null {
  if (!libraryName) return null;
  const short = (s: string) => s.replace(/\s/g, '').replace(/(시립|공공)?(도서관|책마루|글마루|책고운|글고운|빛고운)$/, '');
  const hit = q.fullLibraries.find((n) => n === libraryName || (short(n).length >= 2 && short(n) === short(libraryName)));
  return hit ? `${hit} 대출 한도가 찼어요` : null;
}

export interface RenewInfo {
  /** 연장할 수 없는 이유 (null 이면 홈페이지 버튼이 있을 때 연장 가능) */
  block: string | null;
  /** 연장하면 바뀌는 반납예정일 (renewDays 를 알 때만) */
  newDue: string | null;
}

/**
 * 반납연기(대출 연장) 미리 보기. 실제로 되는지는 홈페이지 버튼이 정한다(예약자 있음 등은 화면만 안다).
 * 의왕: 권당 1회 7일(반납예정일부터), 대출 당일·연체·다른 사람이 예약한 책은 안 됨.
 */
export function renewInfo(l: LoanItem, todayIso: string, rules: Rules = RULES): RenewInfo {
  const plus = (iso: string, n: number) => {
    const d = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10) + n));
    return d.toISOString().slice(0, 10);
  };
  const newDue = l.dueDate && rules.renewDays ? plus(l.dueDate, rules.renewDays) : null;
  let block: string | null = null;
  if (l.overdueDays > 0 || (l.dueDate != null && l.dueDate < todayIso)) block = '연체 중이라 연장할 수 없어요';
  else if (rules.noRenewOnLoanDay && l.loanDate === todayIso) block = '빌린 날에는 연장할 수 없어요';
  else if (rules.renewMax === 1 && /연기|연장/.test(l.status ?? '')) block = '이미 한 번 연장했어요';
  else if (/예약/.test(l.status ?? '')) block = '다른 사람이 예약한 책이라 연장할 수 없어요';
  return { block, newDue };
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
  const same = (t: string) => sameTitle(book.title, t);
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
