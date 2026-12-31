// 스케줄 보기: 읽을 목록을 수업 토요일 기준 주로 묶고, 책마다 신청일·지금 단계를 붙인다. 순수 함수.
// 단계는 이미 가진 정보만 본다: 계정별 내 서재(대출·상호대차·예약), 이 폰의 신청 기록, 대출 이력.
import { localDay } from './libraries.ts';
import { sameTitle } from './same-book.ts';
import type { ApplyLogEntry, LibraryAccount } from './account.ts';
import type { HistoryEntry } from './history.ts';
import { applyDateFor, DEFAULT_LEAD_WEEKS, mondayOf, needPlan } from './needby.ts';
import type { Library } from './types.ts';
import type { ReadingItem } from './schedule.ts';
import { isSecondCopy, secondCopyInfo } from './twoweek.ts';

export type BookStage = 'before' | 'applied' | 'arrived' | 'loan' | 'returned';
export const STAGE_LABEL: Record<BookStage, string> = { before: '신청 전', applied: '신청됨', arrived: '도착', loan: '대출중', returned: '반납' };

function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + n)).toISOString().slice(0, 10);
}
/** 그 날이 든 주(월~일)의 토요일 */
export const saturdayOf = (iso: string) => addDays(mondayOf(iso), 5);

export interface StageInfo {
  stage: BookStage;
  /** 누구 계정 (별명) */
  who?: string | null;
  /** 반납예정일·찾아갈 기한·신청일·반납 확인일 중 그 단계에 맞는 날 */
  date?: string | null;
  /** 실제로 신청한 날 (신청한 책만, 모르면 없음) */
  requestedAt?: string | null;
}

export interface StageSources {
  accounts: Array<Pick<LibraryAccount, 'id' | 'nickname' | 'status'>>;
  applyLog: ApplyLogEntry[];
  history: HistoryEntry[];
}

const ARRIVED = /도착|비치|수령\s*대기|대출\s*대기|대출\s*가능|찾아\s*가/;

/** 이 책을 실제로 신청한 날 중 가장 늦은 날: 도서관 목록 + 이 폰의 신청 기록. until 뒤(다음 신청)나 두 달보다 전(지난번에 빌린 것)은 뺀다 */
function requestedOn(item: Pick<ReadingItem, 'title' | 'isbn13'>, src: StageSources, until: string | null | undefined): string | null {
  const same = (t: string) => sameTitle(t, item.title);
  const days = [
    ...src.accounts.flatMap((a) => [
      ...(a.status?.interloans ?? []).filter((x) => same(x.title) && !/취소|거절|반송|불가/.test(x.status ?? '')).map((x) => x.requestedAt),
      ...(a.status?.reservations ?? []).filter((x) => x.active && same(x.title)).map((x) => x.reservedAt),
    ]),
    ...src.applyLog.filter((e) => e.ok && (e.isbn13 && item.isbn13 ? e.isbn13 === item.isbn13 : same(e.title))).map((e) => localDay(e.at)),
  ].filter((d): d is string => !!d && (!until || (d <= until && d >= addDays(until, -60))));
  return days.sort().at(-1) ?? null;
}

/** 책 한 권의 지금 단계. 대출중 > 도착 > 신청됨(도서관 목록) > 반납 > 신청됨(이 폰 기록) > 신청 전 */
export function bookStage(item: Pick<ReadingItem, 'title' | 'isbn13'>, src: StageSources): StageInfo {
  const same = (t: string) => sameTitle(t, item.title);
  for (const a of src.accounts) {
    const l = a.status?.loans.find((x) => same(x.title));
    if (l) return { stage: 'loan', who: a.nickname, date: l.dueDate, requestedAt: requestedOn(item, src, l.loanDate ?? l.dueDate) };
  }
  for (const a of src.accounts) {
    const s = a.status;
    if (!s) continue;
    const i = s.interloans.find((x) => x.active && same(x.title) && ARRIVED.test(x.status ?? ''));
    if (i) return { stage: 'arrived', who: a.nickname, date: i.pickupBy ?? null, requestedAt: i.requestedAt };
    const r = s.reservations.find((x) => x.active && same(x.title) && (ARRIVED.test(x.status ?? '') || !!x.pickupBy));
    if (r) return { stage: 'arrived', who: a.nickname, date: r.pickupBy ?? null, requestedAt: r.reservedAt };
  }
  for (const a of src.accounts) {
    const s = a.status;
    if (!s) continue;
    const i = s.interloans.find((x) => x.active && same(x.title));
    if (i) return { stage: 'applied', who: a.nickname, date: i.requestedAt, requestedAt: i.requestedAt };
    const r = s.reservations.find((x) => x.active && same(x.title));
    if (r) return { stage: 'applied', who: a.nickname, date: r.reservedAt, requestedAt: r.reservedAt };
  }
  const name = (id: string) => src.accounts.find((a) => a.id === id)?.nickname ?? null;
  const ret = src.history.filter((e) => e.returnedAt && same(e.title)).sort((a, b) => (a.returnedAt! < b.returnedAt! ? 1 : -1))[0];
  const log = src.applyLog
    .filter((e) => e.ok && (e.isbn13 && item.isbn13 ? e.isbn13 === item.isbn13 : same(e.title)))
    .sort((a, b) => (a.at < b.at ? 1 : -1))[0];
  // 반납 뒤에 다시 신청했으면 신청됨
  if (log && (!ret || localDay(log.at) > ret.returnedAt!)) return { stage: 'applied', who: name(log.accountId), date: localDay(log.at), requestedAt: localDay(log.at) };
  if (ret) return { stage: 'returned', who: name(ret.accountId), date: ret.returnedAt, requestedAt: requestedOn(item, src, ret.loanDate ?? ret.returnedAt) };
  return { stage: 'before' };
}

export interface PlanBook {
  item: ReadingItem;
  /** 수업일 (있을 때만) */
  classDate: string | null;
  /** 신청일 (신청 주의 신청 요일) */
  applyDate: string | null;
  /** 신청일이 지났는데 아직 신청 전 */
  late: boolean;
  stage: StageInfo;
}
export interface PlanWeek {
  /** 수업 토요일. null 이면 날짜 미정 */
  saturday: string | null;
  /** 수업일 없이 읽을 주만 있는 책으로 추정한 주 */
  estimated: boolean;
  books: PlanBook[];
  /** 이번 주(오늘이 든 주) */
  current: boolean;
  past: boolean;
}

export interface PlanOptions {
  applyWeekday: number;
  leadWeeks?: number;
  /** 다 읽은 책도 넣기 (기본 넣음, 지난 주 확인용) */
  includeDone?: boolean;
}

/**
 * 수업 토요일 기준 주 목록.
 * - 수업일(needBy) 있는 책: 그 주 토요일
 * - 읽을 주(신청 주)만 있는 책: 신청 주 + N주(기본 2주) 토요일로 추정
 * - 둘 다 없으면 '날짜 미정' (맨 뒤)
 */
export function weekPlan(items: ReadingItem[], src: StageSources, todayIso: string, opts: PlanOptions): PlanWeek[] {
  const lead = opts.leadWeeks || DEFAULT_LEAD_WEEKS;
  const thisSat = saturdayOf(todayIso);
  const map = new Map<string | null, { books: PlanBook[]; estimated: boolean }>();
  for (const item of [...items].sort((a, b) => a.order - b.order)) {
    if (item.done && opts.includeDone === false) continue;
    const classDate = item.needBy ?? null;
    let sat: string | null = null;
    let estimated = false;
    if (classDate) sat = saturdayOf(classDate);
    else if (item.week) {
      sat = addDays(saturdayOf(item.week), 7 * lead);
      estimated = true;
    }
    const applyDate = item.week ? addDays(mondayOf(item.week), (opts.applyWeekday + 6) % 7) : classDate ? applyDateFor(classDate, opts.applyWeekday, lead) : null;
    // 둘째 주 분은 같은 책 신청이 2건일 때만 첫 주 책과 다른 단계를 가진다
    const stage: StageInfo = isSecondCopy(item) && !secondCopyInfo(item, src.accounts, src.applyLog, todayIso).done ? { stage: 'before' } : bookStage(item, src);
    const book: PlanBook = { item, classDate, applyDate, stage, late: !item.done && stage.stage === 'before' && !!applyDate && applyDate < todayIso };
    const g = map.get(sat) ?? { books: [], estimated: true };
    g.books.push(book);
    g.estimated = g.estimated && estimated;
    map.set(sat, g);
  }
  const weeks = [...map.keys()].filter((k): k is string => k !== null).sort();
  const out: PlanWeek[] = weeks.map((s) => ({ saturday: s, estimated: map.get(s)!.estimated, books: map.get(s)!.books, current: s === thisSat, past: s < thisSat }));
  if (map.has(null)) out.push({ saturday: null, estimated: false, books: map.get(null)!.books, current: false, past: false });
  return out;
}

/**
 * 읽을 목록 한 줄: "수업 1/23(토) · 신청 1/5(화)", 신청일이 지났으면 "지금 바로 신청", 이미 신청했으면 지금 단계.
 * 신청일은 스케줄과 같은 weekPlan 값(책에 정해 둔 신청 주)이라 설정의 '몇 주 전'을 바꿔도 두 화면이 어긋나지 않는다.
 */
export function needText(item: ReadingItem, src: StageSources, todayIso: string, opts: PlanOptions & { pickup?: Library | null }): string {
  const day = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}(${'일월화수목금토'[new Date(`${iso}T00:00:00Z`).getUTCDay()]})`;
  const needBy = item.needBy;
  if (!needBy) return '';
  const { stage, applyDate } = weekPlan([item], src, todayIso, opts)[0]!.books[0]!;
  if (stage.stage !== 'before') return `수업 ${day(needBy)} · ${STAGE_LABEL[stage.stage]}`;
  const p = needPlan(needBy, todayIso, { ...opts, applyDate });
  return `수업 ${day(needBy)} · ${p.late ? '지금 바로 신청' : `신청 ${day(p.applyDate)}`}${p.dueBeforeClass ? ' · 반납기한이 수업보다 빠를 수 있어요' : ''}`;
}

/** 한 주 요약 칸: 단계별 권수 */
export function stageCounts(books: PlanBook[]): Record<BookStage, number> {
  const c: Record<BookStage, number> = { before: 0, applied: 0, arrived: 0, loan: 0, returned: 0 };
  for (const b of books) c[b.stage.stage]++;
  return c;
}

/** "12/26(토) 수업" 주 이름 */
export function satLabel(sat: string): string {
  return `${Number(sat.slice(5, 7))}/${Number(sat.slice(8, 10))}(토) 수업`;
}
