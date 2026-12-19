// 책 정보 팝업(web/src/bookinfo.ts)에 들어갈 값 (순수 함수).
// 판 표시, 도서관별 상태 줄(대출가능/대출중·반납예정일/미소장·청구기호), 할 수 있는 일(상호대차·무인예약대출·대출예약·읽을 목록·직접 빌리기).
// 할 일 고르는 규칙은 검색 결과 화면과 같다: advice(규정) + loanRule(읽을 목록 책은 예약 숨김, 의왕 기기 도서관은 무인예약) + walkInGuide.
import { EDITION_WORDS } from './batch.ts';
import { libraryById } from './libraries.ts';
import { loanRule } from './loanrule.ts';
import { sortByMyLibraries } from './sort.ts';
import type { Advice, CopyRef, HoldingState, LibraryHolding } from './types.ts';
import { walkInGuide } from './walkin.ts';

/** 제목에 붙은 판·장정 표시 ("개정판", "2판", "리커버 에디션"). 없으면 null */
export function editionOf(title: string): string | null {
  const found = title.match(new RegExp(EDITION_WORDS.source, 'gi'));
  if (!found) return null;
  return [...new Set(found.map((w) => w.replace(/\s+/g, ' ').trim()))].join(' ') || null;
}

/** "출판사 · 2024 · 개정판" */
export function pubLine(b: { title: string; publisher: string | null; year: string | null }): string {
  return [b.publisher, b.year, editionOf(b.title)].filter(Boolean).join(' · ');
}

export type StatusTone = 'ok' | 'busy' | 'none';
export const STATUS_LABEL: Record<HoldingState, [string, StatusTone]> = {
  available: ['대출가능', 'ok'],
  onLoan: ['대출중', 'busy'],
  unavailable: ['대출불가', 'none'],
  notOwned: ['미소장', 'none'],
  unknown: ['확인 못 함', 'none'],
};

export interface StatusRow {
  libraryId: string;
  city: 'anyang' | 'uiwang';
  state: HoldingState;
  label: string;
  tone: StatusTone;
  /** "2/3권" (대출가능) / "3권" */
  count: string | null;
  /** 대출중일 때 가장 빠른 반납예정일 */
  due: string | null;
  overdue: boolean;
  waiting: number | null;
  /** 청구기호 (대출가능한 권 먼저) */
  callNo: string | null;
}

const cityOf = (id: string): 'anyang' | 'uiwang' => libraryById(id)?.city === 'uiwang' ? 'uiwang' : 'anyang';

export function callNoOf(items: CopyRef[] | undefined): string | null {
  return (items?.find((i) => i.state === 'available' && i.callNo) ?? items?.find((i) => i.callNo))?.callNo ?? null;
}

/**
 * 도서관별 상태 줄. 가진 곳은 모두, 안 가진 곳은 내 도서관만 '미소장'으로 (나머지는 hiddenNotOwned 개수만).
 * 순서: 안양 → 의왕, 각각 내 도서관 순서.
 */
export function statusRows(holdings: LibraryHolding[], myLibraryIds: string[], today: string): { rows: StatusRow[]; hiddenNotOwned: number } {
  const shown = holdings.filter((h) => h.state !== 'notOwned' || myLibraryIds.includes(h.libraryId));
  const sorted = [...sortByMyLibraries(shown.filter((h) => cityOf(h.libraryId) === 'anyang'), myLibraryIds, false), ...sortByMyLibraries(shown.filter((h) => cityOf(h.libraryId) === 'uiwang'), myLibraryIds, false)];
  // 같은 도시 안에서: 대출가능 → 대출중 → 나머지 (내 도서관 순서는 유지)
  const rank: Record<HoldingState, number> = { available: 0, onLoan: 1, unavailable: 2, unknown: 3, notOwned: 4 };
  const ordered = sorted
    .map((h, i) => ({ h, i }))
    .sort((a, b) => Number(cityOf(a.h.libraryId) === 'uiwang') - Number(cityOf(b.h.libraryId) === 'uiwang') || rank[a.h.state] - rank[b.h.state] || a.i - b.i)
    .map((x) => x.h);
  const rows = ordered.map((h): StatusRow => {
    const [label, tone] = STATUS_LABEL[h.state];
    const due = h.state === 'onLoan' ? (h.earliestDue ?? null) : null;
    return {
      libraryId: h.libraryId,
      city: cityOf(h.libraryId),
      state: h.state,
      label,
      tone,
      count: h.copies ? (h.state === 'available' ? `${h.availableCopies ?? h.copies}/${h.copies}권` : `${h.copies}권`) : null,
      due,
      overdue: !!due && due < today,
      waiting: h.state === 'onLoan' && h.waiting !== undefined ? h.waiting : null,
      callNo: h.state === 'notOwned' ? null : callNoOf(h.items),
    };
  });
  return { rows, hiddenNotOwned: holdings.length - shown.length };
}

export type BookActionKind = 'interloan' | 'unmanned' | 'reservation' | 'uwReserve' | 'walkIn' | 'addReading';

export interface BookAction {
  kind: BookActionKind;
  /** 책을 가져올(예약할·빌리러 갈) 도서관 */
  libraryId: string | null;
  /** 이 버튼이 이 책에서 할 일 하나인지 (가장 먼저, 진한 민트) */
  primary: boolean;
  /** 버튼 아래 작은 글 */
  note: string | null;
}

export interface ActionInput {
  advice: Advice;
  holdings: LibraryHolding[];
  pickupId: string;
  myLibraryIds: string[];
  today: string;
  /** 앱(APK)인지: 무인예약대출·의왕 예약은 앱에서만 */
  native: boolean;
  /** 읽을 목록(안 읽음)에 있는 책이면 그 수업일 */
  reading: { needBy: string | null } | null;
}

const byMine = (ids: string[], mine: string[]) => [...ids].sort((x, y) => (mine.indexOf(x) + 1 || 99) - (mine.indexOf(y) + 1 || 99));

/** 이 책에서 할 수 있는 일. 첫 번째가 primary (없을 수도 있음) */
export function bookActions(i: ActionInput): BookAction[] {
  const adv = i.advice;
  const rule = loanRule({ holdings: i.holdings, reading: !!i.reading, needBy: i.reading?.needBy ?? null, today: i.today, pickupId: i.pickupId });
  const out: BookAction[] = [];
  const add = (kind: BookActionKind, libraryId: string | null, note: string | null = null) => {
    if (!out.some((a) => a.kind === kind)) out.push({ kind, libraryId, primary: false, note });
  };
  if (adv.kind === 'walkIn') add('walkIn', adv.libraryId, '받는 곳에 있어서 상호대차가 필요 없어요');
  if (adv.kind === 'interloan') add('interloan', byMine(adv.sourceLibraryIds, i.myLibraryIds)[0] ?? null);
  if (i.native && rule.unmanned[0]) add('unmanned', rule.unmanned[0], '의왕 무인예약대출 기기에서 찾아요');
  // 읽을 목록 책은 예약하지 않는다 (반납예정일 뒤 다시 확인해서 상호대차)
  if (!i.reading) {
    if (adv.kind === 'reserveAtPickup') add('reservation', adv.pickupId, '대출중이라 예약해요');
    else if (adv.kind === 'reserveOrWatch' && !adv.watchOnly && adv.reservableLibraryIds.length) add('reservation', byMine(adv.reservableLibraryIds, i.myLibraryIds)[0]!, '대출중이라 예약해요');
    // 의왕 예약은 안양에서 빌릴 데가 없고 무인예약도 안 될 때만
    if (i.native && rule.reserve[0] && rule.anyang !== 'available' && !rule.unmanned.length) add('uwReserve', rule.reserve[0], '의왕 도서관에 예약해요');
  }
  // 직접 빌리러 가기: 안양·의왕에 대출가능한 곳이 있으면 (받는 곳이면 위에서 이미)
  const walk = walkInGuide(i.holdings, i.myLibraryIds, new Date(`${i.today}T12:00:00`));
  if ((walk.kind === 'anyang' || walk.kind === 'uiwang') && walk.libraryId) {
    const call = callNoOf(i.holdings.find((h) => h.libraryId === walk.libraryId)?.items);
    add('walkIn', walk.libraryId, walk.kind === 'uiwang' ? '안양 회원증이면 의왕 도서관에서 책이음 회원 등록을 먼저 해요' : call ? `청구기호 ${call}` : null);
  }
  if (!i.reading) add('addReading', null);
  if (out[0] && out[0].kind !== 'addReading') out[0].primary = true;
  return out;
}

/** 버튼 글 (도서관 이름은 화면이 넣어 줌) */
export function actionLabel(a: BookAction, libName: (id: string) => string): string {
  const name = a.libraryId ? libName(a.libraryId) : '';
  switch (a.kind) {
    case 'interloan':
      return `상호대차 신청 · ${name}`;
    case 'unmanned':
      return `무인예약대출 · ${name.replace(/^의왕\s*/, '')}`;
    case 'reservation':
      return `대출예약 · ${name}`;
    case 'uwReserve':
      return `의왕 예약 · ${name.replace(/^의왕\s*/, '')}`;
    case 'walkIn':
      return `직접 빌리러 가기 · ${name}`;
    case 'addReading':
      return '읽을 목록에 담기';
  }
}
