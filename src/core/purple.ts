// 퍼플아카데미 추천도서: "그 책이 어느 도서관에 있는지" (순수 함수).
// 퍼플 책은 상호대차·자동 신청·다시 확인 대상이 아니다. 안양 모든 도서관 + 의왕 글로벌도서관을 같이 찾아 소장 정보만 보여 준다.
// 화면은 web/src/purple-ui.ts, 가져오기·소장 찾기는 web/src/purple-sync.ts (앱 버튼·매주 월요일 백그라운드 공용).
import { compareAuthors, identicalTitle, titleFinder } from './same-book.ts';
import { libraryById } from './libraries.ts';
import type { HoldingState, LibraryHolding } from './types.ts';
import type { PurpleBook } from '../sources/purple.ts';

/** 퍼플 책을 찾는 의왕 도서관 (안양은 모두) */
export const PURPLE_UIWANG_IDS = ['uiwang-global'];

/** 한 도서관의 소장 (퍼플 화면용으로 줄인 것) */
export interface PurpleHolding {
  libraryId: string;
  state: HoldingState;
  /** 대출중이면 가장 빠른 반납예정일 */
  due: string | null;
  callNos: string[];
  /** 고른 책과 ISBN 이 다른 판의 소장 */
  otherEdition?: boolean;
}

export interface PurpleEntry {
  book: PurpleBook;
  /** 도서관 검색에서 고른 책 (없으면 null) */
  match: PurpleMatch | null;
  /** found 소장 확인함(없을 수도) · none 도서관 검색에 없음 · error 확인 실패 · pending 아직 */
  status: 'found' | 'none' | 'error' | 'pending';
  /** 가진 도서관만 (미소장·조회 실패 빼고) */
  holdings: PurpleHolding[];
  note?: string | null;
  /** 못 찾았을 때 '비슷한 책 찾기'에 먼저 보여 줄 후보 (ISBN 있는 것만, 몇 권) */
  suggestions?: PurpleSuggestion[];
}

export interface PurpleMatch {
  isbn13: string | null;
  title: string;
  authors: string[];
  /** 같은 책의 다른 ISBN (첫 ISBN 에 대출가능이 없으면 이것도 본다) */
  alt?: string[];
  /** 사람이 '비슷한 책 찾기'에서 고름 */
  picked?: boolean;
  /** 같은 책의 여러 판 (자동으로 찾을 때 확실한 후보가 둘 이상이면, 최대 4). '판 고르기'에 보여 준다 */
  editions?: PurpleSuggestion[];
  /** 사람이 '판 고르기'에서 정함: 'one' 이 판만 · 'any' 모든 판 합쳐 보기 */
  edition?: 'one' | 'any';
}

/** '판 고르기'를 보여 줄지: 판이 둘 이상일 때 */
export function editionChoices(m: PurpleMatch | null | undefined): PurpleSuggestion[] {
  const list = m?.editions ?? [];
  return list.length > 1 ? list : [];
}

/** 퍼플 카드의 판 한 줄: "판 3개" / "모든 판 3개 합쳐 봐요" / "고른 판 창비 2019" */
export function editionNote(m: PurpleMatch | null | undefined): string | null {
  const list = editionChoices(m);
  if (!list.length) return null;
  if (m!.edition === 'any') return `모든 판 ${list.length}개 합쳐 봐요`;
  if (m!.edition === 'one') {
    const e = list.find((x) => x.isbn13 === m!.isbn13);
    const line = e ? [e.publisher, e.year].filter(Boolean).join(' ') : '';
    return `고른 판${line ? ` ${line}` : ''}`;
  }
  return `판 ${list.length}개`;
}

/** 판 고르기 결과 → 저장할 match (purple-picks 에 kplbn 으로 기억). 'one' 이면 그 판만(다른 판 안 봄), 'any' 면 고른 판 먼저 + 다른 판 모두 alt */
export function chooseEdition(m: PurpleMatch, isbn13: string, mode: 'one' | 'any'): PurpleMatch {
  const eds = m.editions ?? [];
  const e = eds.find((x) => x.isbn13 === isbn13);
  const others = eds.map((x) => x.isbn13).filter((x) => x !== isbn13);
  return {
    isbn13,
    title: e?.title ?? m.title,
    authors: e?.authors.length ? e.authors : m.authors,
    ...(mode === 'any' && others.length ? { alt: others } : {}),
    editions: eds,
    edition: mode,
  };
}

export interface PurpleSuggestion {
  isbn13: string;
  title: string;
  authors: string[];
  publisher: string | null;
  year: string | null;
  /** 도서관 목록 표지 (없으면 콩이) */
  thumbnail?: string | null;
}

export interface PurpleWeek {
  accountId: string;
  /** 추천 주 월요일 */
  week: string;
  fetchedAt: string;
  entries: PurpleEntry[];
}

const stateRank = (s: HoldingState) => (s === 'available' ? 0 : s === 'onLoan' ? 1 : 2);

/** 도서관 탭 즐겨찾기(내 도서관, 내 순서)를 먼저, 나머지는 대출가능 → 대출중 → 이름 순 */
export function sortHoldings(hs: PurpleHolding[], myIds: string[] = []): PurpleHolding[] {
  const fav = (id: string) => (myIds.includes(id) ? myIds.indexOf(id) : 1e6);
  return [...hs].sort((a, b) => fav(a.libraryId) - fav(b.libraryId) || stateRank(a.state) - stateRank(b.state) || libName(a.libraryId).localeCompare(libName(b.libraryId), 'ko'));
}

/** 퍼플 범위(안양 전체 + 의왕 글로벌)이고 가진 도서관만 */
export function purpleHoldings(all: LibraryHolding[], myIds: string[] = []): PurpleHolding[] {
  return sortHoldings(all
    .filter((h) => h.state === 'available' || h.state === 'onLoan' || h.state === 'unavailable')
    .filter((h) => {
      const l = libraryById(h.libraryId);
      return l ? l.city === 'anyang' || PURPLE_UIWANG_IDS.includes(l.id) : false;
    })
    .map((h) => ({ libraryId: h.libraryId, state: h.state, due: h.state === 'onLoan' ? (h.earliestDue ?? null) : null, callNos: h.callNos ?? h.items?.map((i) => i.callNo).filter((x): x is string => !!x) ?? [] })), myIds);
}

export const libName = (id: string) => libraryById(id)?.name ?? id;
const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;

/** 책 카드 배지 한 줄 */
export function purpleBadge(e: PurpleEntry): { text: string; tone: 'ok' | 'wait' | 'none' } {
  if (e.status === 'pending') return { text: '도서관 확인 중', tone: 'wait' };
  if (e.status === 'error') return { text: '도서관 확인 못 함', tone: 'none' };
  const city = (h: PurpleHolding) => libraryById(h.libraryId)?.city;
  const okA = e.holdings.filter((h) => h.state === 'available' && city(h) === 'anyang').length;
  const okU = e.holdings.filter((h) => h.state === 'available' && city(h) === 'uiwang').length;
  if (okA || okU) return { text: [okA ? `안양 대출가능 ${okA}곳` : '', okU ? '의왕 글로벌 대출가능' : ''].filter(Boolean).join(' · '), tone: 'ok' };
  const dues = e.holdings.map((h) => h.due).filter((x): x is string => !!x).sort();
  if (e.holdings.some((h) => h.state === 'onLoan')) return { text: dues[0] ? `모두 대출중 · ${md(dues[0])} 반납 예정` : '모두 대출중', tone: 'wait' };
  if (e.holdings.length) return { text: '대출불가 자료만 있어요', tone: 'none' };
  return { text: '도서관에 없음', tone: 'none' };
}

/** 도서관 한 줄의 상태 글: 대출가능 / 대출중 ~M/D / 대출불가 */
export function holdingStateText(h: PurpleHolding): string {
  if (h.state === 'available') return '대출가능';
  if (h.state === 'onLoan') return h.due ? `대출중 · ${md(h.due)} 반납 예정` : '대출중';
  return '대출불가';
}

/** 도서관에 있는 책 수 (대출중 포함) */
export const ownedCount = (entries: PurpleEntry[]) => entries.filter((e) => e.holdings.length > 0).length;

/** 백그라운드 알림: '퍼플 이번 주 추천 N권, 도서관에 M권 있어요' */
export const purpleNoticeText = (entries: PurpleEntry[]) => `퍼플 이번 주 추천 ${entries.length}권, 도서관에 ${ownedCount(entries)}권 있어요`;

/**
 * 문자로 보낼 글 (이번 주 퍼플 도서 전체). 개인 정보(아이디·학생 이름)는 넣지 않는다.
 * 퍼플 M/D 주 추천 N권
 * (빈 줄) 도서관 이름 /  - 제목, 청구기호 (대출중, ~M/D)
 * 도서관은 즐겨찾기(내 도서관, 내 순서) 먼저, 나머지는 책 많은 순 → 이름 순. 한 책이 여러 곳에 있으면 곳마다.
 * 끝에 '도서관에 없음' 아래 제목만
 */
export function purpleCopyText(week: string, entries: PurpleEntry[], myIds: string[] = []): string {
  const byLib = new Map<string, Array<{ title: string; h: PurpleHolding }>>();
  const missing: string[] = [];
  const unknown: string[] = [];
  for (const e of entries) {
    if (e.status === 'error' || e.status === 'pending') unknown.push(e.book.title);
    else if (!e.holdings.length) missing.push(e.book.title);
    for (const h of e.holdings) byLib.set(h.libraryId, [...(byLib.get(h.libraryId) ?? []), { title: e.book.title, h }]);
  }
  const fav = (id: string) => (myIds.includes(id) ? myIds.indexOf(id) : 1e6);
  const libs = [...byLib.entries()].sort((a, b) => fav(a[0]) - fav(b[0]) || b[1].length - a[1].length || libName(a[0]).localeCompare(libName(b[0]), 'ko'));
  const rank = stateRank;
  const line = ({ title, h }: { title: string; h: PurpleHolding }) => {
    const call = h.callNos[0] ? `, ${h.callNos[0]}` : '';
    const st = h.state === 'onLoan' ? ` (대출중${h.due ? `, ~${md(h.due)}` : ''})` : h.state === 'unavailable' ? ' (대출불가)' : '';
    return ` - ${title}${call}${st}`;
  };
  const blocks = [`퍼플 ${md(week)} 주 추천 ${entries.length}권`];
  for (const [id, rows] of libs) blocks.push([libName(id), ...rows.sort((a, b) => rank(a.h.state) - rank(b.h.state) || a.title.localeCompare(b.title)).map(line)].join('\n'));
  if (missing.length) blocks.push(['도서관에 없음', ...missing.map((t) => ` - ${t}`)].join('\n'));
  if (unknown.length) blocks.push(['확인 못 함', ...unknown.map((t) => ` - ${t}`)].join('\n'));
  return blocks.join('\n\n');
}

/** 같은 계정·같은 주면 바꾸고, 계정마다 최근 8주만 남긴다 (최신 먼저) */
export function mergePurpleWeek(all: PurpleWeek[], w: PurpleWeek, keep = 8): PurpleWeek[] {
  const rest = all.filter((x) => !(x.accountId === w.accountId && x.week === w.week));
  const list = [w, ...rest].sort((a, b) => b.week.localeCompare(a.week) || b.fetchedAt.localeCompare(a.fetchedAt));
  const count: Record<string, number> = {};
  return list.filter((x) => (count[x.accountId] = (count[x.accountId] ?? 0) + 1) <= keep);
}

/** 이번 주(가장 최근) 추천과 지난 추천. 여러 계정이면 계정마다 가장 최근 것이 '이번 주' */
export function splitPurpleWeeks(all: PurpleWeek[]): { current: PurpleWeek[]; past: PurpleWeek[] } {
  const current: PurpleWeek[] = [];
  const past: PurpleWeek[] = [];
  const seen = new Set<string>();
  for (const w of [...all].sort((a, b) => b.week.localeCompare(a.week))) {
    if (seen.has(w.accountId)) past.push(w);
    else {
      seen.add(w.accountId);
      current.push(w);
    }
  }
  return { current, past };
}

/** 여러 계정의 이번 주 책을 하나로 (같은 책은 한 번) */
export function combineEntries(weeks: PurpleWeek[]): PurpleEntry[] {
  const out: PurpleEntry[] = [];
  const same = (a: PurpleEntry['book'], b: PurpleEntry['book']) => a.kplbn === b.kplbn || (identicalTitle(a.title, b.title) && compareAuthors(a.author ? [a.author] : [], b.author ? [b.author] : []) !== false);
  for (const w of weeks) for (const e of w.entries) if (!out.some((x) => same(x.book, e.book))) out.push(e);
  return out;
}

/** 읽을 목록 항목이 퍼플에서 온 것인지 (상호대차·자동 신청·다시 확인에서 뺀다) */
export const isPurpleItem = (i: { source?: { kind: string } | null }) => i.source?.kind === 'purple';

// ---------- 출처 태그 (내 서재·대출 이력·스케줄) ----------

export type SourceTag = '직접 빌림' | 'MSC' | '퍼플' | '붙여넣기' | '사진';

export interface SourceIndex {
  msc: Set<string>;
  purple: Set<string>;
  /** 여러 권 붙여넣기로 넣은 읽을 목록 책 */
  paste?: Set<string>;
  /** 커리큘럼 사진으로 넣은 읽을 목록 책 */
  photo?: Set<string>;
}

/** 출처 찾기 표: 읽을 목록(학원 커리큘럼·퍼플·붙여넣기·사진)과 퍼플 추천 주들의 제목·ISBN */
export function sourceIndex(reading: Array<{ title: string; isbn13?: string | null; source?: { kind: string } | null }>, weeks: PurpleWeek[]): SourceIndex {
  const msc = new Set<string>();
  const purple = new Set<string>();
  const paste = new Set<string>();
  const photo = new Set<string>();
  const add = (set: Set<string>, title: string | null | undefined, isbn?: string | null) => {
    if (title?.trim()) set.add(`t:${title}`);
    if (isbn) set.add(`i:${isbn}`);
  };
  for (const i of reading) {
    if (i.source?.kind === 'academy') add(msc, i.title, i.isbn13);
    if (i.source?.kind === 'purple') add(purple, i.title, i.isbn13);
    if (i.source?.kind === 'paste') add(paste, i.title, i.isbn13);
    if (i.source?.kind === 'photo') add(photo, i.title, i.isbn13);
  }
  for (const w of weeks)
    for (const e of w.entries) {
      add(purple, e.book.title);
      if (e.match) add(purple, e.match.title, e.match.isbn13);
      for (const x of e.match?.editions ?? []) add(purple, null, x.isbn13);
    }
  return { msc, purple, paste, photo };
}

const finders = new WeakMap<Set<string>, { size: number; find: (title: string) => boolean }>();
/** 표의 제목들 중 같은 책이 있는지 (same-book.ts: 시리즈의 다른 권은 아님) */
function hasTitle(set: Set<string>, title: string): boolean {
  let f = finders.get(set);
  if (f?.size !== set.size) finders.set(set, (f = { size: set.size, find: titleFinder([...set].filter((k) => k.startsWith('t:')).map((k) => k.slice(2))) }));
  return f!.find(title);
}

/** 책 한 권의 출처 태그. 어디에도 없으면 '직접 빌림'. 여러 개 가능 (MSC·퍼플이 붙여넣기·사진보다 먼저) */
export function sourceTags(idx: SourceIndex, book: { title: string; isbn13?: string | null }): SourceTag[] {
  const has = (set: Set<string> | undefined) => !!set && ((!!book.isbn13 && set.has(`i:${book.isbn13}`)) || hasTitle(set, book.title));
  const tags: SourceTag[] = [];
  if (has(idx.msc)) tags.push('MSC');
  if (has(idx.purple)) tags.push('퍼플');
  if (!tags.length && has(idx.photo)) tags.push('사진');
  if (!tags.length && has(idx.paste)) tags.push('붙여넣기');
  return tags.length ? tags : ['직접 빌림'];
}

/** 읽을 목록 항목 칩 글자 (reading-row.ts) */
export function readingSourceLabel(kind: string | null | undefined): string {
  return kind === 'academy' ? 'MSC' : kind === 'purple' ? '퍼플' : kind === 'paste' ? '붙여넣기' : kind === 'photo' ? '사진' : '직접';
}
