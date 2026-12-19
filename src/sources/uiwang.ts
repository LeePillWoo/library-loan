// 의왕시 도서관 홈페이지 (www.uwlib.or.kr) 통합검색 — 로그인 없이 권별 상태·반납예정일이 목록에 바로 나온다.
// ISBN 검색은 0건이라 제목으로 찾고, 결과에서 같은 책만 고른다.
import { dotDate, normTitle, text } from './html.ts';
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
      isbn13: li.match(/fnCollectionBookList\([^)]*'(\d{13})'/)?.[1] ?? null,
      ref: parseUwRef(li),
      callNo,
    });
  }
  return { total, items };
}

/**
 * 고른 책과 같은 책인지: ISBN 이 같거나, 본제목이 같고 (저자를 알면) 저자가 겹친다.
 * 판·쇄가 달라도 같은 책으로 본다. 전자자료·큰글자는 뺀다.
 */
export function matchesBook(copy: UiwangCopy, book: { title: string; authors: string[]; isbn13?: string | null }): boolean {
  if (copy.kind && copy.kind !== '도서') return false;
  if (/큰글자|큰글씨|점자|음성도서/.test(copy.title) && !/큰글자|큰글씨|점자|음성도서/.test(book.title)) return false;
  if (book.isbn13 && copy.isbn13 === book.isbn13) return true;
  if (normTitle(copy.title) !== normTitle(book.title)) return false;
  const first = book.authors[0]?.replace(/\s*(지음|저|글|옮김).*$/, '').trim();
  return !first || copy.authors.includes(first);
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

export function uiwangClient(fetchFn: FetchFn = politeFetch) {
  return {
    async search(title: string) {
      const res = await fetchFn(uiwangSearchUrl(title));
      if (!res.ok) throw new Error(`의왕 도서관 검색 실패: HTTP ${res.status}`);
      const html = await res.text();
      if (/자료 검색에 실패/.test(html.slice(0, 500))) return { total: 0, items: [] };
      return parseUiwangSearch(html);
    },
  };
}

/** 의왕 검색 결과 → 책 후보 (안양에 없는 책을 찾을 때). 종이책만, 같은 ISBN 은 한 번 */
export function uiwangCandidates(items: UiwangCopy[]): Array<{ title: string; authors: string[]; publisher: string | null; isbn13: string | null; isbn10: null; thumbnail: null; year: string | null }> {
  const seen = new Set<string>();
  const out: ReturnType<typeof uiwangCandidates> = [];
  for (const c of items) {
    if (c.kind && c.kind !== '도서') continue;
    const key = c.isbn13 ?? `${normTitle(c.title)}|${c.publisher ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ title: c.title.replace(/\s*\[[^\]]*\]\s*$/, ''), authors: c.authors ? [c.authors] : [], publisher: c.publisher, isbn13: c.isbn13, isbn10: null, thumbnail: null, year: c.year });
  }
  return out;
}
