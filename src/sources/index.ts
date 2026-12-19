import type { BookCandidate, HoldingState, Library, LibraryHolding } from '../core/types.ts';
import { toIsbn13 } from '../core/urls.ts';

/** 서버 환경변수 (.dev.vars / .env / Workers secret). 키는 절대 프런트로 보내지 않는다. */
export interface Env {
  KAKAO_REST_API_KEY?: string;
  DATA4LIBRARY_AUTH_KEY?: string;
  /** "1" 이면 샘플 데이터 (테스트·화면 확인용) */
  MOCK?: string;
  /** "data4library" 면 소장 확인을 정보나루로 (키 필요). 기본은 도서관 홈페이지 실시간 */
  HOLDINGS_SOURCE?: string;
  /** 쉼표로 구분한 허용 Origin (APK 감쌀 때 capacitor://localhost 등). 비우면 * */
  CORS_ORIGINS?: string;
  /** 도서관 정보 자동 갱신 저장소 (Workers KV 바인딩, Node 는 파일) */
  LIBINFO?: import('./libinfo-refresh.ts').KvLike;
}

export interface BookSearch {
  name: 'kakao' | 'data4library' | 'site' | 'mock';
  search(query: string): Promise<BookCandidate[]>;
}

export interface HoldingLookup {
  name: 'data4library' | 'mock';
  /** 도서관 한 곳의 소장 상태. 코드가 없으면 unknown */
  lookup(lib: Library, isbn13: string): Promise<Omit<LibraryHolding, 'libraryId'>>;
}

type FetchFn = typeof fetch;

// ---------- 카카오 책 검색 ----------
// https://developers.kakao.com/docs/latest/ko/daum-search/dev-guide#search-book
export function kakaoSearch(apiKey: string, fetchFn: FetchFn = fetch): BookSearch {
  return {
    name: 'kakao',
    async search(query) {
      const url = `https://dapi.kakao.com/v3/search/book?${new URLSearchParams({ query, size: '10' })}`;
      const res = await fetchFn(url, { headers: { Authorization: `KakaoAK ${apiKey}` } });
      if (!res.ok) throw new Error(`카카오 책 검색 실패: HTTP ${res.status}`);
      const json = (await res.json()) as { documents: KakaoDoc[] };
      return json.documents.map(fromKakao);
    },
  };
}

interface KakaoDoc {
  title: string;
  authors: string[];
  publisher: string;
  isbn: string; // "ISBN10 ISBN13" (둘 중 하나만 있을 수 있음)
  thumbnail: string;
  datetime: string;
  contents?: string;
}

export function fromKakao(d: KakaoDoc): BookCandidate {
  const parts = d.isbn.split(/\s+/).filter(Boolean);
  const isbn13 = parts.find((p) => p.length === 13) ?? null;
  const isbn10 = parts.find((p) => p.length === 10) ?? null;
  return {
    title: d.title,
    authors: d.authors,
    publisher: d.publisher || null,
    isbn13: isbn13 ?? (isbn10 ? toIsbn13(isbn10) : null),
    isbn10,
    thumbnail: d.thumbnail || null,
    year: d.datetime ? d.datetime.slice(0, 4) : null,
    description: d.contents?.trim() || null,
  };
}

// ---------- 도서관 정보나루 ----------
// https://www.data4library.kr/apiUtilization  (srchBooks, bookExist, libSrch)
export const DATA4LIBRARY_BASE = 'http://data4library.kr/api';

export function data4librarySearch(authKey: string, fetchFn: FetchFn = fetch): BookSearch {
  return {
    name: 'data4library',
    async search(query) {
      const params = new URLSearchParams({ authKey, keyword: query, pageSize: '10', format: 'json' });
      const res = await fetchFn(`${DATA4LIBRARY_BASE}/srchBooks?${params}`);
      if (!res.ok) throw new Error(`정보나루 srchBooks 실패: HTTP ${res.status}`);
      const json = (await res.json()) as { response: { docs?: Array<{ doc: D4lDoc }>; error?: string } };
      if (json.response.error) throw new Error(`정보나루 오류: ${json.response.error}`);
      return (json.response.docs ?? []).map(({ doc }) => ({
        title: doc.bookname,
        authors: doc.authors ? [doc.authors] : [],
        publisher: doc.publisher || null,
        isbn13: doc.isbn13 || null,
        isbn10: null,
        thumbnail: doc.bookImageURL || null,
        year: doc.publication_year || null,
      }));
    },
  };
}

interface D4lDoc {
  bookname: string;
  authors: string;
  publisher: string;
  isbn13: string;
  bookImageURL: string;
  publication_year: string;
}

export function data4libraryHoldings(authKey: string, fetchFn: FetchFn = fetch): HoldingLookup {
  return {
    name: 'data4library',
    async lookup(lib, isbn13) {
      if (!lib.libCode) return { state: 'unknown', note: '정보나루 도서관 코드 없음' };
      const params = new URLSearchParams({ authKey, libCode: lib.libCode, isbn13, format: 'json' });
      const res = await fetchFn(`${DATA4LIBRARY_BASE}/bookExist?${params}`);
      if (!res.ok) return { state: 'unknown', note: `HTTP ${res.status}` };
      const json = (await res.json()) as { response: { result?: { hasBook: string; loanAvailable: string }; error?: string } };
      const r = json.response.result;
      if (!r) return { state: 'unknown', note: json.response.error ?? '응답 없음' };
      return { state: bookExistToState(r.hasBook, r.loanAvailable) };
    },
  };
}

export function bookExistToState(hasBook: string, loanAvailable: string): HoldingState {
  if (hasBook !== 'Y') return 'notOwned';
  return loanAvailable === 'Y' ? 'available' : 'onLoan';
}

export function isMock(env: Env): boolean {
  return env.MOCK === '1' || env.MOCK === 'true';
}
