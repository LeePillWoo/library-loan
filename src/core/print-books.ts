// 책 카드 인쇄 (퍼플·MSC 공용, 순수 함수). 화면(A4 인쇄 레이아웃)은 web/src/print-books.ts.
// 탭 아래 책 카드 그대로: 표지·제목·저자·칩 + 아래 줄(소장 도서관·청구기호 / 받는 곳). 묶음·순서는 화면 그대로.
// 텍스트로 보기(도서관별 글)는 넣지 않는다. 개인 정보(퍼플 아이디·학생 이름·계정 별명)는 넣지 않는다.
import { holdingStateText, libName, ownedCount, sortHoldings, type PurpleEntry } from './purple.ts';
import { purpleBadges } from '../sources/purple.ts';

export interface PrintLine {
  /** 앞 글 (도서관 이름 등) */
  name: string;
  /** 뒤 글 (대출가능 · 청구기호 등) */
  text: string;
  /** ok 대출가능 · busy 대출중 · no 대출불가 (흑백에서도 기호로 구분) */
  tone: 'ok' | 'busy' | 'no' | null;
}

export interface PrintCard {
  title: string;
  author: string | null;
  cover: string | null;
  chips: string[];
  lines: PrintLine[];
  /** 카드에 다 못 넣은 줄 수 ('외 N곳') */
  more: number;
  /** 도서관에 없음 · 확인 못 함 등 한 줄 */
  note: string | null;
}

export interface PrintGroup {
  /** 화면의 묶음 머리글 (없으면 null) */
  label: string | null;
  cards: PrintCard[];
  /** 책 없는 주 등 카드 대신 한 줄 */
  notes?: string[];
}

export interface PrintDoc {
  title: string;
  subtitle: string;
  groups: PrintGroup[];
}

export const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;

/** 'YYYY-MM-DDTHH…' 를 한국 날짜로 (가져온 날·확인한 날) */
export const localDay = (iso: string) => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso.slice(0, 10) : new Date(d.getTime() + 9 * 3600e3).toISOString().slice(0, 10);
};

/** 퍼플 인쇄 제목: '퍼플 추천 도서 · M/D 주 (가져온 날 M/D)' */
export const purplePrintTitle = (week: string, fetchedAt?: string | null) => `퍼플 추천 도서 · ${md(week)} 주${fetchedAt ? ` (가져온 날 ${md(localDay(fetchedAt))})` : ''}`;

/** 퍼플 책 한 권 → 카드 (소장 도서관은 즐겨찾기 먼저, maxLibs 곳까지) */
export function purpleCard(e: PurpleEntry, myIds: string[] = [], maxLibs = 5): PrintCard {
  const hs = sortHoldings(e.holdings, myIds);
  return {
    title: e.book.title,
    author: e.book.author,
    cover: e.book.cover,
    chips: purpleBadges(e.book),
    lines: hs.slice(0, maxLibs).map((h) => ({
      name: libName(h.libraryId),
      text: [holdingStateText(h), h.callNos[0] ?? null].filter(Boolean).join(' · '),
      tone: h.state === 'available' ? 'ok' : h.state === 'onLoan' ? 'busy' : 'no',
    })),
    more: Math.max(0, hs.length - maxLibs),
    note: e.status === 'error' || e.status === 'pending' ? '도서관 확인 못 함' : hs.length ? null : '도서관에 없음',
  };
}

/** 퍼플 탭 이번 주 책들 → 인쇄 문서. groups 는 화면 묶음(계정별 이번 주) 그대로 */
export function purplePrintDoc(week: string, groups: Array<{ label: string | null; entries: PurpleEntry[] }>, opts: { myIds?: string[]; fetchedAt?: string | null } = {}): PrintDoc {
  const all = groups.flatMap((g) => g.entries);
  const live = groups.filter((g) => g.entries.length);
  return {
    title: purplePrintTitle(week, opts.fetchedAt),
    subtitle: [`${all.length}권`, `도서관에 ${ownedCount(all)}권`, '안양 모든 도서관 + 의왕 글로벌'].join(' · '),
    groups: live.map((g) => ({ label: live.length > 1 ? g.label : null, cards: g.entries.map((e) => purpleCard(e, opts.myIds)) })),
  };
}

/** 한 줄에 perRow 권씩 (줄 단위로 페이지를 나눠 카드가 잘리지 않게) */
export function chunkRows<T>(list: T[], perRow: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += perRow) out.push(list.slice(i, i + perRow));
  return out;
}
