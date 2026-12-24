// 대출 규칙 (순수 함수). 주인 결정(2026-12):
// A. 직접 빌릴 책(읽을 목록 아님)
//    - 의왕 내손·글로벌에 대출가능 → 무인예약대출
//    - 대출중 → 앱 안 도서예약 (1인 2권). 안양 대출중 도서관도 칩을 누르면 앱 안 대출예약 (anyangReserve, 2026-12)
//    - 없음 → 버튼 없음
// B. 읽을 목록 책 (목표는 상호대차로 받는 곳에서 받기)
//    - 자동 신청·자동 재확인은 상호대차만 (예약 안 씀)
//    - 사람이 책 정보 시트를 열었을 때만 큰 버튼(상호대차) 아래 작은 '다른 방법' 줄: 무인예약대출·대출예약·직접 빌리러 가기 (가능한 것만)
//    - 무인예약대출·대출예약을 하면 그 책은 via 로 표시하고 자동 상호대차·다시 확인에서 뺀다 (중복 신청 방지)
//    - 신청일이 지났는데 안양에 대출가능이 없으면: 가장 빠른 반납예정일 다음 날부터 다시 확인 (반납예정일이 없거나 지났으면 매일).
//      백그라운드 하루 동기화(12시간마다 깸)에 얹는다 — 따로 사이트를 자주 묻지 않는다
//    - 대출가능이 되면: 자동 신청 켠 계정이면 바로 상호대차, 아니면 '지금 신청하세요' 알림
//    - 수업일까지 도착이 빠듯하면(주말·휴관 빼고 3~5일) 계속 시도하되 '늦어질 수 있어요' + 대안(의왕 무인예약, 직접 가기, 받는 곳에 있으면 바로 빌리기)
// '반납되면 알려줘' 목록과 합친다: 읽을 목록 책은 자동(다시 확인), 다른 책은 손으로 넣은 감시.
import { isRegularClosedDay, isTemporarilyClosed, libraryById, localDay } from './libraries.ts';
import type { LibraryHolding } from './types.ts';
import { titleKey } from './account.ts';
import { anyangReservableIds } from '../sources/anyang-reserve.ts';

export type AnyangState = 'available' | 'onLoan' | 'none';

const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
const addDays = (iso: string, n: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + n)).toISOString().slice(0, 10);
};
const dow = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
};

/** 의왕 무인예약 기기가 있는 도서관 */
export const UNMANNED_LIBRARY_IDS = ['uiwang-naeson', 'uiwang-global'];

/** 예약할 수 있는 의왕 도서관 (대출중, 작은도서관 제외) */
export function uwReservable(holdings: LibraryHolding[]): string[] {
  return holdings.filter((h) => libraryById(h.libraryId)?.city === 'uiwang' && h.state === 'onLoan' && libraryById(h.libraryId)?.kind !== 'small').map((h) => h.libraryId);
}

/** 안양 도서관들 상태 요약 + 가장 빠른 (오늘 이후) 반납예정일 */
export function anyangSummary(holdings: LibraryHolding[], today: string): { state: AnyangState; due: string | null } {
  const anyang = holdings.filter((h) => libraryById(h.libraryId)?.city === 'anyang');
  const now = new Date(`${today}T12:00:00`);
  if (anyang.some((h) => h.state === 'available' && (!libraryById(h.libraryId) || !isTemporarilyClosed(libraryById(h.libraryId)!, now)))) return { state: 'available', due: null };
  const dues = anyang.filter((h) => h.state === 'onLoan').map((h) => h.earliestDue).filter((d): d is string => !!d).sort();
  if (anyang.some((h) => h.state === 'onLoan')) return { state: 'onLoan', due: dues.find((d) => d >= today) ?? null };
  return { state: 'none', due: null };
}

/** from 다음 날부터 to 전날까지, 주말·휴관(closed)을 뺀 날 수 */
export function businessDaysBetween(from: string, to: string, closed: (iso: string) => boolean = () => false): number {
  let n = 0;
  for (let d = addDays(from, 1); d < to; d = addDays(d, 1)) {
    const w = dow(d);
    if (w !== 0 && w !== 6 && !closed(d)) n++;
  }
  return n;
}

export type DeadlineRisk = 'ok' | 'tight' | 'late';

/**
 * 수업일(needBy)까지 상호대차가 올 수 있는지. 보통 3~5일(주말·휴관 제외).
 * 남은 평일이 5일보다 적으면 빠듯(tight), 3일보다 적으면 늦음(late). 둘 다 '늦어질 수 있어요'로 알린다.
 */
export function deadlineRisk(needBy: string | null | undefined, today: string, opt: { min?: number; max?: number; closed?: (iso: string) => boolean } = {}): DeadlineRisk | null {
  if (!needBy) return null;
  const days = businessDaysBetween(today, needBy, opt.closed);
  if (days < (opt.min ?? 3)) return 'late';
  if (days < (opt.max ?? 5)) return 'tight';
  return 'ok';
}

/** 받는 곳(작은도서관 등) 휴관 판정을 deadlineRisk 에 넘길 함수로 */
export function closedFor(pickupId: string | null): (iso: string) => boolean {
  const lib = pickupId ? libraryById(pickupId) : undefined;
  return (iso) => (lib ? isRegularClosedDay(lib, new Date(`${iso}T12:00:00`)) : false);
}

/** 다음에 다시 확인할 날: 반납예정일(오늘 이후) 다음 날, 없거나 지났으면 오늘(매일) */
export function nextRecheck(today: string, due: string | null): string {
  return due && due >= today ? addDays(due, 1) : today;
}

export interface Recheck {
  /** 마지막으로 본 안양 상태 */
  state: AnyangState;
  due: string | null;
  /** 이날부터 다시 본다 */
  next: string;
  checkedAt: string | null;
  /** 이미 보낸 알림 (같은 알림 반복 금지): 'ready:<날짜>', 'late:<수업일>' */
  sent?: string[];
}

/** 읽을 목록 카드에 보일 한 줄 */
export function recheckLine(r: Recheck | null | undefined, today: string): string | null {
  if (!r) return null;
  if (r.state === 'available') return '안양에 대출가능 · 지금 신청할 수 있어요';
  if (r.state === 'none') return '안양에 없어요 · 매일 다시 확인해요';
  if (r.due && r.due >= today) return `대출중 · ${md(r.due)} 반납예정 · 그 뒤 자동으로 다시 확인해요`;
  return '대출중 · 매일 다시 확인해요';
}

export interface LoanRuleInput {
  holdings: LibraryHolding[];
  /** 읽을 목록 책인지 (목표: 상호대차) */
  reading: boolean;
  needBy?: string | null;
  today: string;
  pickupId?: string | null;
}

export interface LoanRule {
  anyang: AnyangState;
  /** 할 일 하나 */
  primary: 'interloan' | 'unmanned' | 'reserve' | 'recheck' | 'none';
  /** 무인예약 칩을 버튼으로 (대출가능한 기기 도서관) */
  unmanned: string[];
  /** 예약 칩을 버튼으로 (대출중인 의왕 도서관). 읽을 목록 책은 비움 (책 정보 시트의 '다른 방법' 줄은 bookActions 가 따로 고름) */
  reserve: string[];
  /** 대출예약 칩을 버튼으로 (대출중인 안양 도서관, 예약 버튼 있는 권). 읽을 목록 책은 비움 (사람이 시트의 '다른 방법'에서만) */
  anyangReserve: string[];
  /** 반납되면: 읽을 목록 = 자동 다시 확인, 아니면 손으로 감시 */
  watch: 'auto' | 'manual' | null;
  deadline: DeadlineRisk | null;
  /** 늦어질 때 대안 (사람 말) */
  alternatives: string[];
}

export function loanRule(i: LoanRuleInput): LoanRule {
  const a = anyangSummary(i.holdings, i.today);
  const uw = i.holdings.filter((h) => libraryById(h.libraryId)?.city === 'uiwang');
  const unmanned = uw.filter((h) => h.state === 'available' && UNMANNED_LIBRARY_IDS.includes(h.libraryId)).map((h) => h.libraryId);
  const reserve = i.reading ? [] : uwReservable(i.holdings);
  const anyangReserve = i.reading ? [] : anyangReservableIds(i.holdings);
  const deadline = i.reading ? deadlineRisk(i.needBy, i.today, { closed: closedFor(i.pickupId ?? null) }) : null;
  let primary: LoanRule['primary'];
  if (i.reading) primary = a.state === 'available' ? 'interloan' : a.state === 'onLoan' ? 'recheck' : 'none';
  else primary = unmanned.length ? 'unmanned' : a.state === 'available' ? 'interloan' : reserve.length ? 'reserve' : 'none';
  const watch: LoanRule['watch'] = a.state === 'available' && !unmanned.length ? null : i.reading ? 'auto' : a.state === 'onLoan' || uw.some((h) => h.state === 'onLoan') ? 'manual' : null;
  const alternatives: string[] = [];
  if (i.reading && (deadline === 'tight' || deadline === 'late' || (a.state !== 'available' && i.needBy))) {
    const name = (id: string) => libraryById(id)?.name.replace(/^의왕\s*/, '') ?? id;
    if (i.pickupId && i.holdings.some((h) => h.libraryId === i.pickupId && h.state === 'available')) alternatives.push(`받는 곳(${libraryById(i.pickupId)?.name ?? ''})에 있어요 · 가서 바로 빌리기`);
    if (unmanned.length) alternatives.push(`의왕 ${unmanned.map(name).join('·')} 무인예약대출로 빌리기`);
    const walk = i.holdings.filter((h) => h.state === 'available' && h.libraryId !== i.pickupId && !UNMANNED_LIBRARY_IDS.includes(h.libraryId));
    if (walk.length) alternatives.push(`${walk.slice(0, 2).map((h) => libraryById(h.libraryId)?.name ?? h.libraryId).join(', ')}에 가서 직접 빌리기`);
  }
  return { anyang: a.state, primary, unmanned, reserve, anyangReserve, watch, deadline, alternatives };
}

/** 이 책을 다시 확인할 차례인지: 읽을 목록·ISBN 있음·안 읽음·판 고르기 아님·아직 신청 안 됨, 그리고 (신청일이 지났거나 이미 다시 확인 중) */
export function needsRecheck(
  item: { isbn13?: string | null; done?: boolean; needsChoice?: string | null; week?: string | null; recheck?: Recheck | null; via?: ReadingVia | null },
  today: string,
  applyDateOfWeek: (week: string) => string,
  applied: boolean,
): boolean {
  if (applied || item.done || !item.isbn13 || item.needsChoice || item.via) return false;
  if (item.recheck) return true;
  return !!item.week && applyDateOfWeek(item.week) < today;
}

/** 지금 물어볼 차례인지 (next 가 오늘 이전이고, 10시간 안에 본 적 없음) */
export function recheckDue(r: Recheck | null | undefined, now: Date): boolean {
  if (!r) return true;
  const today = new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
  if (r.next > today) return false;
  return !r.checkedAt || now.getTime() - Date.parse(r.checkedAt) > 10 * 3600_000;
}

// ---------- 읽을 목록 책을 상호대차 말고 다른 방법으로 받기로 했을 때 ----------

/** 사람이 고른 다른 방법 (무인예약대출·대출예약). 있으면 자동 상호대차·다시 확인 대상이 아니다 */
export type ReadingVia = 'unmanned' | 'reservation';

/** 자동 상호대차(주간 자동 신청) 대상인지 */
export const autoInterloanTarget = (item: { via?: ReadingVia | null }) => !item.via;

/**
 * 신청 성공 기록(무인예약·대출예약)이 생기면 같은 책(ISBN 또는 제목)인 안 읽은 읽을 목록 항목에 방법을 적는다.
 * 바뀐 게 없으면 null. 다시 확인(recheck)은 끝낸다.
 */
export function markReadingVia<T extends { title: string; isbn13?: string | null; done?: boolean; via?: ReadingVia | null; viaAt?: string | null; recheck?: Recheck | null }>(
  items: T[],
  e: { title: string; isbn13?: string | null; ok: boolean; test?: boolean; kind: string; at: string },
): T[] | null {
  if (!e.ok || e.test || (e.kind !== 'unmanned' && e.kind !== 'reservation')) return null;
  const via = e.kind as ReadingVia;
  const key = titleKey(e.title);
  let changed = false;
  const out = items.map((i) => {
    if (i.done || i.via === via) return i;
    const same = (e.isbn13 && i.isbn13 === e.isbn13) || (!!key && titleKey(i.title) === key);
    if (!same) return i;
    changed = true;
    return { ...i, via, viaAt: localDay(e.at), recheck: null };
  });
  return changed ? out : null;
}

/** 읽을 목록 카드 한 줄: 다른 방법으로 받기로 했으면 그 말, 아니면 다시 확인 줄 */
export function readingStatusLine(i: { via?: ReadingVia | null; viaAt?: string | null; recheck?: Recheck | null }, today: string): string | null {
  if (i.via) return `${i.via === 'unmanned' ? '무인예약대출로' : '대출예약으로'} 신청함${i.viaAt ? ` (${md(i.viaAt)})` : ''} · 자동 상호대차 안 해요`;
  return recheckLine(i.recheck, today);
}
