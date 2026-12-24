import { flatTitle, compareWorks } from '../core/same-book.ts';
import { toIsbn13 } from '../core/urls.ts';
// 의왕시 도서관 홈페이지 (www.uwlib.or.kr) 통합검색 — 로그인 없이 권별 상태·반납예정일이 목록에 바로 나온다.
// ISBN 검색은 0건이라 제목으로 찾고, 결과에서 같은 책만 고른다.
import { dotDate, text } from './html.ts';
import { politeFetch, type FetchFn } from './polite.ts';
import type { CopyState } from './anyang.ts';
import { parseUwRef, type UwRef } from './uiwang-loan.ts';

export interface UiwangCopy {
  title: string;
  kind: string; // 도서, 전자자료 …
  authors: string;
  publisher: string | null;
  year: string | null;
  library: string;
  room: string | null;
  state: CopyState;
  statusText: string;
  dueDate: string | null;
  reservations: number | null;
  isbn13: string | null;
  /** 권별 표(무인예약·예약 버튼)를 받을 값 */
  ref?: UwRef | null;
  /** 청구기호 (출판사·발행년 줄의 세 번째 칸, 예: 813.62-한12ㅅ) */
  callNo?: string | null;
  /** 검색 목록 표지 (의왕 사이트가 붙여 준 카카오 표지. '표지 없음' 그림이면 null) */
  cover?: string | null;
  /** 책 상세 화면(도서소개)을 열 값 */
  detail?: UiwangDetailRef | null;
}

export interface UiwangDetailRef {
  speciesKey: string;
  bookKey: string;
  pubFormCode: string;
}

export function parseUiwangSearch(html: string): { total: number; items: UiwangCopy[] } {
  const total = Number(html.match(/총\s*<strong class="highlight">(\d+)<\/strong>\s*건/)?.[1] ?? 0);
  const start = html.indexOf('<ul class="listWrap">');
  if (start < 0) return { total, items: [] };
  const items: UiwangCopy[] = [];
  for (const li of html.slice(start).split(/<div class="bookArea">/).slice(1)) {
    const name = li.match(/<div class="book_name">([\s\S]*?)<\/div>/)?.[1] ?? '';
    const kind = text(name.match(/<b class="book_kind">([\s\S]*?)<\/b>/)?.[1] ?? '');
    const title = text(name.replace(/<b class="book_kind">[\s\S]*?<\/b>/, ''));
    const info = (n: number) =>
      [...(li.match(new RegExp(`class="book_info barList info0${n}">([\\s\\S]*?)</div>\\s*</div>`))?.[1] ?? '').matchAll(/<p>([\s\S]*?)<\/p>/g)].map((m) => text(m[1]!));
    const [publisher, year, ...rest2] = info(2);
    const callNo = [year, ...rest2].find((x) => x && !/^\d{4}$/.test(x) && /\d/.test(x) && /[-.]/.test(x)) ?? null;
    const [library, room] = info(3);
    const extra = info(4).join(' ');
    const statusText = text(li.match(/<div class="status">\s*<p>([\s\S]*?)<\/p>/)?.[1] ?? '');
    const state: CopyState = /^대출가능/.test(statusText) ? 'available' : /대출중|책드림중|상호대차중/.test(statusText) ? 'onLoan' : 'unavailable';
    items.push({
      title,
      kind,
      authors: info(1)[0] ?? '',
      publisher: publisher ?? null,
      year: year && /^\d{4}$/.test(year) ? year : null,
      library: library ?? '',
      room: room ?? null,
      state,
      statusText,
      dueDate: dotDate(extra.match(/반납예정일\s*:\s*([\d.]+)/)?.[1]),
      reservations: extra.match(/예약\s*:\s*(\d+)명/) ? Number(extra.match(/예약\s*:\s*(\d+)명/)![1]) : null,
      isbn13: toIsbn13(parseUwRef(li)?.isbn ?? li.match(/fnCollectionBookList\([^)]*'(\d{13}|\d{9}[\dX])'/)?.[1] ?? ''),
      ref: parseUwRef(li),
      callNo,
      cover: parseCover(li),
      detail: parseDetailRef(li),
    });
  }
  return { total, items };
}

/** 목록 표지: http(s) 주소만 (사이트의 '표지 없음' 그림 noimg 는 뺀다) */
function parseCover(li: string): string | null {
  const src = li.match(/class="bookImg"[^>]*>\s*<img[^>]*src="([^"]+)"/)?.[1] ?? li.match(/<img[^>]*src="([^"]+)"[^>]*alt="[^"]*표지"/)?.[1];
  if (!src || !/^https?:\/\//.test(src) || /noimg/i.test(src)) return null;
  return src.replace(/&amp;/g, '&');
}

/** fnSearchResultDetail('speciesKey','bookKey','BO') */
export function parseDetailRef(li: string): UiwangDetailRef | null {
  const m = li.match(/fnSearchResultDetail\(\s*'?(\d+)'?\s*,\s*'?(\d+)'?\s*,\s*'([A-Z]+)'\s*\)/);
  return m ? { speciesKey: m[1]!, bookKey: m[2]!, pubFormCode: m[3]! } : null;
}

/** 책 상세 화면 주소 (검색 결과의 fnSearchResultDetail 과 같은 값, GET 으로 열림) */
export const uiwangDetailUrl = (r: UiwangDetailRef) =>
  `https://www.uwlib.or.kr/jungang/menu/10018/program/30001/searchResultDetail.do?${new URLSearchParams({ speciesKey: r.speciesKey, bookKey: r.bookKey, publishFormCode: r.pubFormCode })}`;

/** 책 상세 화면의 '도서소개'(div.bookInformation, 의왕 사이트는 카카오 제공). 없으면 null */
export function parseUiwangBookIntro(html: string): string | null {
  const start = html.indexOf('<div class="bookInformation">');
  if (start < 0) return null;
  const body = html.slice(start + '<div class="bookInformation">'.length);
  const inner = body.match(/^\s*<div>([\s\S]*?)<\/div>/)?.[1] ?? body.slice(0, body.indexOf('</div>'));
  const out = inner
    .replace(/<br\s*\/?>/gi, '\n')
    .split('\n')
    .map((l) => text(l))
    .filter(Boolean)
    .join('\n');
  return out || null;
}

/**
 * 고른 책과 같은 책인지: ISBN 이 같거나, 제목과 저자가 맞는다 (규칙은 same-book.ts).
 * 판·쇄가 달라도 같은 책으로 본다. 전자자료·큰글자는 뺀다.
 */
export function matchesBook(copy: UiwangCopy, book: { title: string; authors: string[]; isbn13?: string | null }): boolean {
  if (copy.kind && copy.kind !== '도서') return false;
  if (/큰글자|큰글씨|점자|음성도서/.test(copy.title) && !/큰글자|큰글씨|점자|음성도서/.test(book.title)) return false;
  if (book.isbn13 && copy.isbn13 === book.isbn13) return true;
  return compareWorks(book, { title: copy.title, authors: [copy.authors], isbn13: copy.isbn13 }).level === 'same';
}

const URL_BASE = 'https://www.uwlib.or.kr/jungang/program/searchResultList.do';

export function uiwangSearchUrl(title: string): string {
  const params = new URLSearchParams({
    searchType: 'SIMPLE',
    searchCategory: 'ALL',
    searchLibrary: 'ALL',
    searchPbLibrary: 'ALL',
    searchSmLibrary: 'ALL',
    searchClassNo1Aggs: 'ALL',
    searchField: 'ALL',
    searchRecordCount: '50',
    searchWord: title.split(/\s:\s/)[0]!.trim(),
  });
  return `${URL_BASE}?${params}`;
}

export function detailBook(html: string) {
  return {
    isbn13: toIsbn13(text(html).replace(/(\d)-(?=[\dX])/gi, '$1').match(/ISBN\s*:?\s*(97[89]\d{10}|\d{9}[\dX])/i)?.[1] ?? ''),
    cover: parseCover(html),
  };
}

export function uiwangClient(fetchFn: FetchFn = politeFetch) {
  return {
    async search(title: string) {
      const res = await fetchFn(uiwangSearchUrl(title));
      if (!res.ok) throw new Error(`의왕 도서관 검색 실패: HTTP ${res.status}`);
      const html = await res.text();
      if (/자료 검색에 실패/.test(html.slice(0, 500))) throw new Error('의왕 홈페이지가 검색에 실패했어요');
      const r = parseUiwangSearch(html);
      // 오류 화면이나 바뀐 화면을 '0건 = 소장 없음'으로 보지 않는다 (진짜 0건에도 '총 0 건'은 있음)
      if (!/총\s*<strong class="highlight">\d+<\/strong>\s*건/.test(html) || (r.total > 0 && !r.items.length)) throw new Error('의왕 도서관 검색 화면을 못 읽었어요');
      return r;
    },
    async intro(ref: UiwangDetailRef) {
      const res = await fetchFn(uiwangDetailUrl(ref));
      if (!res.ok) throw new Error(`의왕 책 상세 실패: HTTP ${res.status}`);
      return parseUiwangBookIntro(await res.text());
    },
  };
}

/** 의왕 검색 결과 → 책 후보 (안양에 없는 책을 찾을 때). 종이책만, 같은 ISBN 은 한 번 */
export function uiwangCandidates(items: UiwangCopy[]): Array<{ title: string; authors: string[]; publisher: string | null; isbn13: string | null; isbn10: null; thumbnail: string | null; year: string | null }> {
  const seen = new Set<string>();
  // 부제·권차까지: ISBN 없는 시리즈의 다른 권을 한 권으로 합치지 않는다
  const keyOf = (x: { isbn13: string | null; title: string; publisher: string | null }) => x.isbn13 ?? `${flatTitle(x.title.replace(/\s*\[[^\]]*\]\s*$/, ''))}|${x.publisher ?? ''}`;
  const out: ReturnType<typeof uiwangCandidates> = [];
  for (const c of items) {
    if (c.kind && c.kind !== '도서') continue;
    const key = keyOf(c);
    if (seen.has(key)) {
      // 같은 책 다른 권에만 표지가 있으면 그걸로 채운다
      const o = out.find((x) => keyOf(x) === key);
      if (o && !o.thumbnail && c.cover) o.thumbnail = c.cover;
      continue;
    }
    seen.add(key);
    out.push({ title: c.title.replace(/\s*\[[^\]]*\]\s*$/, ''), authors: c.authors ? [c.authors] : [], publisher: c.publisher, isbn13: c.isbn13, isbn10: null, thumbnail: c.cover ?? null, year: c.year });
  }
  return out;
}
