// 안양시 도서관 홈페이지 (lib.anyang.go.kr) — 로그인 없이 읽히는 검색 결과·소장정보 (docs/VERIFY.md)
// 파서는 순수 함수(테스트: tests/fixtures), 네트워크는 politeFetch 로 느리게.
import { anyangSearchUrl, normalizeIsbn, toIsbn13 } from '../core/urls.ts';
import { cleanPublisher, dotDate, text } from './html.ts';
import { politeFetch, type FetchFn } from './polite.ts';

export interface AnyangBook {
  title: string;
  authors: string[];
  publisher: string | null;
  year: string | null;
  isbn13: string | null;
  thumbnail: string | null;
  speciesKey: string;
  pubFormCode: string;
}

export function parseAnyangSearch(html: string): { total: number; items: AnyangBook[] } {
  const total = Number(html.match(/id="totalCnt">\s*(\d+)/)?.[1] ?? 0);
  const list = html.slice(html.indexOf('class="bookList'));
  const items: AnyangBook[] = [];
  for (const li of list.split(/<div class="bookArea">/).slice(1)) {
    const detail = li.match(/fnDetail\('([^']+)',\s*'([^']*)',\s*'(\w+)'\)/);
    if (!detail) continue;
    const field = (label: string) => {
      const m = li.match(new RegExp(`<li(?: class="kor on")?><span>${label}</span>\\s*:\\s*([\\s\\S]*?)</li>`));
      return m ? text(unhighlight(m[1]!)) || null : null;
    };
    // 검색어와 같은 글자는 <span class='highlight word'> 로 감싸 오므로 태그만 지운다 (띄어쓰기를 넣으면 'li ON sick' 처럼 낱말이 쪼개진다)
    const name = text(unhighlight(li.match(/class="book_name kor on">([\s\S]*?)<\/a>/)?.[1] ?? ''));
    const img = li.match(/<img[^>]*src="([^"]+)"/)?.[1] ?? null;
    const author = field('저자');
    items.push({
      title: name.replace(/\s+/g, ' '),
      authors: author ? [author.replace(/\s*(지음|저|글|著)$/, '')] : [],
      publisher: cleanPublisher(field('발행처')),
      year: field('발행년도'),
      isbn13: isbnOf(field('ISBN')) ?? isbnOf(detail[2]),
      thumbnail: img && /^https?:\/\//.test(img) && !/img_none|noimg/i.test(img) ? img.replace(/&amp;/g, '&') : null,
      speciesKey: detail[1]!,
      pubFormCode: detail[3]!,
    });
  }
  return { total, items };
}

/** 검색어 강조 태그만 지운다 */
const unhighlight = (html: string) => html.replace(/<span class=['"]highlight[^'"]*['"]>([\s\S]*?)<\/span>/g, '$1');

/** ISBN 칸 → ISBN-13. 옛 자료는 10자리(0448437422)로만 적혀 있어서 13자리로 바꾼다 */
function isbnOf(raw: string | null | undefined): string | null {
  const m = (raw ?? '').match(/97[89]\d{10}|\d{9}[\dX]/i);
  const n = m ? normalizeIsbn(m[0]) : null;
  return n ? toIsbn13(n) : null;
}

export type CopyState = 'available' | 'onLoan' | 'unavailable';

export interface AnyangCopy {
  library: string;
  state: CopyState;
  statusText: string;
  dueDate: string | null;
  reservations: number | null;
  /** 홈페이지에 상호대차 버튼이 있는지 */
  interloanButton: boolean;
  callNo: string | null;
  /** 권 식별자. 상호대차 버튼 fnLibraryOneApplyPop(bookKey, regNo) / 예약 버튼 reservationApplyProc(bookKey, regNo) 에서 읽음 */
  bookKey: string | null;
  regNo: string | null;
  /** 홈페이지에 예약 버튼이 있는지 */
  reserveButton: boolean;
}

/** onclick="fnLibraryOneApplyPop('85012187' ,'EM0000156205')" → { bookKey, regNo } */
export function parseCopyKeys(html: string): { bookKey: string; regNo: string; via: 'interloan' | 'reservation' } | null {
  const m = html.match(/(fnLibraryOneApplyPop|reservationApplyProc)\(\s*'([^']+)'\s*,\s*'([^']+)'\s*\)/);
  if (!m) return null;
  return { bookKey: m[2]!, regNo: m[3]!, via: m[1] === 'fnLibraryOneApplyPop' ? 'interloan' : 'reservation' };
}

/** 소장정보 표 → 권별 상태. 상태 칸 예: "대출가능 비치중", "대출중 (예약가능) (예약:0명)", "대출불가 (상호대차) 상호대차중" */
export function parseAnyangHoldings(html: string): AnyangCopy[] {
  const copies: AnyangCopy[] = [];
  for (const row of html.split(/<tr class="/).slice(1)) {
    const tds = [...row.split('</tr>')[0]!.matchAll(/<td>([\s\S]*?)<\/td>/g)].map((m) => m[1]!);
    if (tds.length < 4) continue;
    const library = text(tds[0]!);
    const statusText = text(tds[1]!);
    const keys = parseCopyKeys(row);
    const state: CopyState = /^대출가능/.test(statusText) ? 'available' : /대출중|상호대차중/.test(statusText) ? 'onLoan' : 'unavailable';
    copies.push({
      library,
      state,
      statusText,
      dueDate: dotDate(tds[2]),
      reservations: Number(statusText.match(/예약\s*:\s*(\d+)명/)?.[1] ?? NaN) || (statusText.includes('예약:0명') ? 0 : null),
      interloanButton: /fnLibraryOneApplyPop/.test(row),
      reserveButton: /reservationApplyProc/.test(row),
      bookKey: keys?.bookKey ?? null,
      regNo: keys?.regNo ?? (text(tds[3] ?? '').match(/[A-Z]{2}\d{10}/)?.[0] ?? null),
      callNo: text(tds[3]!).replace(/청구기호 출력/, '').trim() || null,
    });
  }
  return copies;
}

export interface SmallLibrary {
  idx: string;
  name: string;
  address: string | null;
  tel: string | null;
  operating: string | null;
  hours: string | null;
  interloan: boolean;
}

export function parseSmallLibraryList(html: string): SmallLibrary[] {
  const out: SmallLibrary[] = [];
  for (const li of html.split(/<li>/).slice(1)) {
    const m = li.match(/fnDetail\('(\d+)'\)[^>]*class="name">([^<]+)</);
    if (!m) continue;
    const span = (label: string) => {
      const s = li.match(new RegExp(`<span>${label}\\s*:\\s*([\\s\\S]*?)</span>\\s*(?:<span|</div>)`));
      return s ? text(s[1]!) || null : null;
    };
    out.push({
      idx: m[1]!,
      name: m[2]!.trim(),
      address: span('주소'),
      tel: span('전화'),
      operating: span('운영상태'),
      hours: span('운영시간'),
      interloan: span('상호대차여부') === '이용가능',
    });
  }
  return out;
}

const HOST = 'https://lib.anyang.go.kr';

/** 책 상세 화면 주소 (검색 결과의 fnDetail 과 같은 값, GET 으로 열림) */
export const anyangDetailUrl = (b: Pick<AnyangBook, 'speciesKey' | 'pubFormCode' | 'isbn13'>) =>
  `${HOST}/intro/menu/10003/program/30001/searchResultDetail.do?${new URLSearchParams({ speciesKey: b.speciesKey, isbn: b.isbn13 ?? '', pubFormCode: b.pubFormCode })}`;

/** 책 상세 화면의 '책소개'(div.bookInformation). 없으면 null */
export function parseAnyangBookIntro(html: string): string | null {
  const start = html.indexOf('<div class="bookInformation">');
  if (start < 0) return null;
  const end = html.indexOf('</div>', start);
  const raw = html.slice(start + '<div class="bookInformation">'.length, end).replace(/<br\s*\/?>/gi, '\n');
  const out = raw
    .split('\n')
    .map((l) => text(l))
    .filter(Boolean)
    .join('\n');
  return out || null;
}

export function anyangClient(fetchFn: FetchFn = politeFetch) {
  return {
    async search(keyword: string) {
      const res = await fetchFn(anyangSearchUrl(keyword));
      if (!res.ok) throw new Error(`안양 도서관 검색 실패: HTTP ${res.status}`);
      const html = await res.text();
      const r = parseAnyangSearch(html);
      // 0건이어도 '검색결과 총 n' 칸은 있다. 없거나, 건수는 있는데 한 권도 못 읽으면 '없는 책'으로 읽지 않는다
      if (!/id="totalCnt"/.test(html) || (r.total > 0 && !r.items.length)) throw new Error('안양 도서관 검색 화면을 못 읽었어요');
      return r;
    },
    async holdings(book: Pick<AnyangBook, 'speciesKey' | 'pubFormCode'>) {
      const res = await fetchFn(`${HOST}/search/include/collectionBookList.do`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: `${HOST}/intro/searchResultList.do` },
        body: new URLSearchParams({ speciesKey: book.speciesKey, pubFormCode: book.pubFormCode }).toString(),
      });
      if (!res.ok) throw new Error(`안양 소장정보 실패: HTTP ${res.status}`);
      const html = await res.text();
      const copies = parseAnyangHoldings(html);
      // 소장 없는 책도 빈 표는 온다. 표가 없거나, 줄이 있는데 못 읽으면 실패
      if (!/소장 도서관 정보|collectionLibraryAll/.test(html) || (!copies.length && /<tbody>[\s\S]*?<td/.test(html))) throw new Error('안양 소장정보 화면을 못 읽었어요');
      return copies;
    },
    async intro(book: Pick<AnyangBook, 'speciesKey' | 'pubFormCode' | 'isbn13'>) {
      const res = await fetchFn(anyangDetailUrl(book));
      if (!res.ok) throw new Error(`안양 책 상세 실패: HTTP ${res.status}`);
      return parseAnyangBookIntro(await res.text());
    },
  };
}
