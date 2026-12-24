import { coverQueries } from '../core/cover-title.ts';
import { resolveTitle, usable, type CoverHints } from './cover.ts';
import { decideAdvice } from '../core/advice.ts';
import { isSameBook } from '../core/same-book.ts';
import { seoulNoon, seoulParts } from '../core/greeting.ts';
import { aggregateCopies } from '../core/holdings.ts';
import { PUBLIC_LIBRARIES, isTemporarilyClosed, libraryById } from '../core/libraries.ts';
import { resolvePickup } from '../core/pickup.ts';
import type { AvailabilityResult, BookCandidate, Library, LibraryHolding, SourceName } from '../core/types.ts';
import { LINKS, anyangSearchUrl, toIsbn13 } from '../core/urls.ts';
import { anyangClient, anyangDetailUrl, type AnyangBook } from '../sources/anyang.ts';
import { data4libraryHoldings, isMock, kakaoSearch, type Env, type HoldingLookup } from '../sources/index.ts';
import { mockHoldings, mockSearch } from '../sources/mock.ts';
import { TtlCache, politeFetch } from '../sources/polite.ts';
import { matchesBook, uiwangCandidates, uiwangClient, uiwangDetailUrl, uiwangSearchUrl, type UiwangCopy } from '../sources/uiwang.ts';

// 도서관 사이트 요청을 줄이기 위한 캐시. 검색 결과는 길게, 대출상태는 짧게.
const searchCache = new TtlCache<{ total: number; items: AnyangBook[] }>(60 * 60 * 1000);
const holdingsCache = new TtlCache<{ holdings: LibraryHolding[]; book: BookCandidate | null }>(10 * 60 * 1000);
const uiwangCache = new TtlCache<{ holdings: LibraryHolding[]; book: BookCandidate | null }>(10 * 60 * 1000);
const introCache = new TtlCache<BookIntro>(24 * 60 * 60 * 1000);
const uiwangSearchCache = new TtlCache<BookCandidate[]>(60 * 60 * 1000);
/** 의왕 검색 목록 그대로 (표지·책소개 찾기용, 대출상태엔 안 씀) */
const uiwangItemsCache = new TtlCache<{ total: number; items: UiwangCopy[] }>(60 * 60 * 1000);
const coverCache = new TtlCache<BookCover>(7 * 24 * 60 * 60 * 1000);

const anyang = anyangClient();
const uiwang = uiwangClient();

// ---------- 책 검색 ----------
export async function searchBooks(env: Env, query: string, o: { src?: 'uiwang' } = {}): Promise<{ source: string; candidates: BookCandidate[] }> {
  if (o.src === 'uiwang') return { source: isMock(env) ? 'mock' : 'uiwang', candidates: isMock(env) ? [] : await uiwangSearchCache.wrap(`q:${query}`, async () => uiwangCandidates((await uiwangItems(query)).items), items => !!items.length) };
  if (isMock(env)) return { source: 'mock', candidates: await mockSearch.search(query) };
  if (env.KAKAO_REST_API_KEY) return { source: 'kakao', candidates: await kakaoSearch(env.KAKAO_REST_API_KEY).search(query) };
  const r = await anyangItems(query);
  const seen = new Set<string>();
  const candidates: BookCandidate[] = [];
  for (const b of r.items) {
    const key = b.isbn13 ?? `${b.title}|${b.publisher}`;
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push(candidateOf(b));
  }
  return { source: 'site', candidates };
}

// ---------- 책 소개 (키 없이: 안양시립도서관 책 상세의 '책소개') ----------
export interface BookIntro {
  description: string | null;
  /** 출처 이름·주소 (화면에 표시) */
  source: string | null;
  url: string | null;
}

const anyangItems = (q: string) => searchCache.wrap('q:' + q, () => anyang.search(q), r => !!r.items.length);
const uiwangItems = (q: string) => uiwangItemsCache.wrap(`q:${q}`, () => uiwang.search(q), r => !!r.items.length);

/** 의왕 목록에서 이 ISBN 의 권들 (의왕 ISBN 검색은 0건이라 제목으로 찾는다) */
async function uiwangCopiesOf(isbn13: string, title: string | null | undefined): Promise<UiwangCopy[]> {
  if (!title) return [];
  return (await uiwangItems(title)).items.filter((c) => c.isbn13 === isbn13 && (!c.kind || c.kind === '도서'));
}

/**
 * 책 정보 팝업에서 카카오 소개가 없을 때만 부른다. 검색 결과는 소장 확인과 같은 캐시, 소개는 하루 캐시.
 * 안양에 없는 책(의왕에만 있음)은 제목을 같이 주면 의왕 책 상세의 '도서소개'로.
 */
export async function bookIntro(env: Env, isbn13: string, title?: string | null): Promise<BookIntro> {
  if (isMock(env)) {
    const b = (await mockSearch.search(isbn13)).find((x) => x.isbn13 === isbn13);
    return { description: b?.description ?? '(샘플) 도서관 책 상세 화면의 책소개가 여기에 나와요.', source: '안양시립도서관 (샘플)', url: null };
  }
  return introCache.wrap(`i:${isbn13}|${title ?? ''}`, async () => {
    const r = await anyangItems(isbn13);
    const book = r.items.find((i) => i.isbn13 === isbn13);
    if (book) {
      const description = await anyang.intro(book);
      if (description) return { description, source: '안양시립도서관 책소개', url: anyangDetailUrl(book) };
    }
    const ref = (await uiwangCopiesOf(isbn13, title).catch(() => [])).find((c) => c.detail)?.detail;
    if (ref) {
      const description = await uiwang.intro(ref);
      if (description) return { description, source: '의왕시 도서관 도서소개 (카카오 제공)', url: uiwangDetailUrl(ref) };
    }
    return { description: null, source: null, url: book ? anyangDetailUrl(book) : null };
  });
}

// ---------- 표지 (의왕에만 있는 책 등 목록에 표지가 없을 때) ----------
export interface BookCover {
  isbn13?: string | null;
  url: string | null;
  /** 화면에 '표지: …' 로 보여 줄 출처 */
  source: string | null;
}

const OPEN_LIBRARY = (isbn: string) => `https://covers.openlibrary.org/b/isbn/${isbn}-M.jpg`;

const misses = new TtlCache<BookCover>(60_000);

export async function bookCover(env: Env, isbn13: string, title?: string | null, fetchFn = politeFetch, hints: CoverHints = {}): Promise<BookCover> {
  const empty = { url: null, source: null };
  if (isMock(env)) return empty;
  const key = JSON.stringify([isbn13, title, hints]);
  const cached = coverCache.get(key) ?? misses.get(key);
  if (cached) return cached;
  const result = await lookupCover(isbn13, title, fetchFn, hints);
  (result.url ? coverCache : misses).set(key, result);
  return result;
}

async function lookupCover(isbn: string, title: string | null | undefined, fetchFn: typeof politeFetch, hints: CoverHints): Promise<BookCover> {
  const ay = async (q: string) => (await anyangItems(q)).items;
  const ui = async (q: string) => (await uiwangItems(q)).items;
  if (!isbn && title) {
    const found = await resolveTitle(title, hints, ay, ui);
    if (found?.url) return found;
    isbn = found?.isbn13 ?? '';
  }
  if (!isbn) return { url: null, source: null };
  const hit = (await ay(isbn).catch(() => [])).find(i => i.isbn13 === isbn && usable(i.thumbnail, hints));
  if (hit) return { isbn13: isbn, url: hit.thumbnail, source: '안양시립도서관' };
  for (const q of title ? coverQueries(title).slice(0, 3) : []) {
    const copy = (await ui(q).catch(() => [])).find(c => c.isbn13 === isbn && usable(c.cover, hints));
    if (copy?.cover) return { isbn13: isbn, url: copy.cover, source: '의왕시 도서관' };
  }
  const url = OPEN_LIBRARY(isbn) + '?default=false';
  if (usable(url, hints)) {
    const res = await fetchFn(url, { method: 'HEAD' }).catch(() => null);
    if (res?.ok) return { isbn13: isbn, url, source: 'Open Library' };
  }
  return { isbn13: isbn, url: null, source: null };
}

// ---------- 소장·대출 상태 ----------
export interface AvailabilityQuery {
  isbn: string;
  title?: string | null;
  authors?: string[];
  pickupId?: string | null;
  savedPickupId?: string | null;
  /** 사용자가 의왕 도서관을 '내 도서관'에 넣었으면 항상 의왕도 조회 */
  includeUiwang?: boolean;
}

export async function checkAvailability(env: Env, q: AvailabilityQuery): Promise<AvailabilityResult & { pickupDecision: ReturnType<typeof resolvePickup> }> {
  const isbn13 = toIsbn13(q.isbn);
  if (!isbn13) throw new BadRequest('ISBN 형식이 아니에요');
  const caveats: string[] = [];
  let holdings: LibraryHolding[];
  let source: SourceName;
  let title = q.title ?? null;
  let book: BookCandidate | null = null;
  let uiwangChecked = false;

  if (isMock(env)) {
    source = 'mock';
    holdings = await lookupEach(mockHoldings, isbn13, searchableLibraries());
    book = (await mockSearch.search(isbn13)).find((x) => x.isbn13 === isbn13) ?? null;
    uiwangChecked = true;
    caveats.push('샘플 데이터예요 (MOCK=1). 실제 소장 정보가 아닙니다.');
  } else if (env.HOLDINGS_SOURCE === 'data4library' && env.DATA4LIBRARY_AUTH_KEY) {
    source = 'data4library';
    holdings = await lookupEach(data4libraryHoldings(env.DATA4LIBRARY_AUTH_KEY), isbn13, searchableLibraries());
    uiwangChecked = true;
    caveats.push('정보나루는 보통 전날 기준이에요. 신청 직전 홈페이지에서 다시 확인하세요.');
  } else {
    source = 'site';
    const r = await siteAvailability(isbn13, { title, authors: q.authors ?? [] }, !!q.includeUiwang);
    holdings = r.holdings;
    title = r.title;
    book = r.book;
    uiwangChecked = r.uiwangChecked;
    caveats.push(...r.caveats);
    caveats.push('도서관 홈페이지 실시간 정보예요 (최대 10분 캐시). 신청 화면에서 한 번 더 확인하세요.');
  }

  const pickupDecision = resolvePickup({ requestedId: q.pickupId, savedDefaultId: q.savedPickupId }, undefined, undefined, seoulNoon());
  const advice = decideAdvice(holdings, pickupDecision.pickupId, undefined, seoulNoon());
  if (holdings.some((h) => h.state === 'unknown')) caveats.push('일부 도서관은 조회하지 못했어요.');
  return {
    isbn13,
    title,
    book,
    holdings,
    uiwangChecked,
    advice,
    pickupId: pickupDecision.pickupId,
    pickupDecision,
    links: {
      anyangSearch: anyangSearchUrl(isbn13),
      uiwangSearch: title ? uiwangSearchUrl(title) : null,
      wishBook: LINKS.anyangWishBook,
      chaekbada: LINKS.chaekbada,
    },
    source,
    checkedAt: new Date().toISOString(),
    caveats,
  };
}

/** 소장 검색 대상: 공공도서관(안양 작은도서관은 검색에 안 나오는 수령처 전용) */
function searchableLibraries(): Library[] {
  return PUBLIC_LIBRARIES;
}

const candidateOf = (b: AnyangBook): BookCandidate => ({ title: b.title, authors: b.authors, publisher: b.publisher, isbn13: b.isbn13, isbn10: null, thumbnail: b.thumbnail, year: b.year });

async function siteAvailability(isbn13: string, hint: { title: string | null; authors: string[] }, includeUiwang: boolean) {
  const caveats: string[] = [];
  const today = seoulParts().date;
  let title = hint.title;
  let authors = hint.authors;
  let anyangHoldings: LibraryHolding[];
  let book: BookCandidate | null = null;
  try {
    const hit = await holdingsCache.wrap(`a:${isbn13}|${hint.title ?? ''}|${authors[0] ?? ''}|${today}`, async () => {
      const r = await anyangItems(isbn13);
      // 같은 ISBN 이 여러 서지로 나뉜 책(옛 10자리 ISBN 자료와 새 자료 등)은 소장을 합친다 (3개까지)
      const same = r.items.filter((i) => i.isbn13 === isbn13).slice(0, 3);
      let book = same[0];
      if (!book && hint.title) {
        // 같은 책 다른 판: 제목으로 다시 찾는다. ISBN 이 다르니 제목·저자가 다 맞는 책만 (첫 결과를 그냥 쓰지 않는다)
        const r2 = await anyangItems(hint.title.split(/\s:\s/)[0]!);
        const want = { title: hint.title, authors: hint.authors, isbn13 };
        book = r2.items.find((i) => isSameBook(want, i));
      }
      const books = same.length ? same : book ? [book] : [];
      const copies: Awaited<ReturnType<typeof anyang.holdings>> = [];
      for (const b of books) copies.push(...(await anyang.holdings(b)));
      return { holdings: aggregateCopies(copies, 'anyang', undefined, today), book: book ? candidateOf(book) : null };
    });
    anyangHoldings = hit.holdings;
    book = hit.book;
    title ??= hit.book?.title ?? null;
    if (!authors.length) authors = hit.book?.authors ?? [];
  } catch (e) {
    caveats.push(`안양 도서관 조회 실패: ${(e as Error).message}`);
    anyangHoldings = searchableLibraries()
      .filter((l) => l.city === 'anyang')
      .map((l) => ({ libraryId: l.id, state: 'unknown' as const }));
  }

  const anyangAvailable = anyangHoldings.some((h) => {
    const l = libraryById(h.libraryId);
    return h.state === 'available' && l && !isTemporarilyClosed(l, seoulNoon());
  });
  let uiwangHoldings: LibraryHolding[] = [];
  let uiwangChecked = false;
  if ((includeUiwang || !anyangAvailable) && title) {
    try {
      const uw = await uiwangCache.wrap(`u:${isbn13}|${title}|${authors[0] ?? ''}|${today}`, async () => {
        const mine = (items: UiwangCopy[]) => items.filter((c) => matchesBook(c, { title: title!, authors, isbn13 }));
        const copies = mine((await uiwang.search(title!)).items);
        // 같은 ISBN 이 있으면 그 책을 대표로
        const first = copies.find((c) => c.isbn13 === isbn13) ?? copies[0];
        return { holdings: aggregateCopies(copies, 'uiwang', undefined, today), book: first ? (uiwangCandidates([first])[0] ?? null) : null };
      });
      uiwangHoldings = uw.holdings;
      book ??= uw.book;
      uiwangChecked = true;
    } catch (e) {
      caveats.push(`의왕 도서관 조회 실패: ${(e as Error).message}`);
    }
  }
  return { holdings: [...anyangHoldings, ...uiwangHoldings], title, book, uiwangChecked, caveats };
}

async function lookupEach(source: HoldingLookup, isbn13: string, libs: Library[]): Promise<LibraryHolding[]> {
  return Promise.all(
    libs.map(async (lib) => {
      try {
        return { libraryId: lib.id, ...(await source.lookup(lib, isbn13)) };
      } catch (e) {
        return { libraryId: lib.id, state: 'unknown' as const, note: (e as Error).message };
      }
    }),
  );
}

export class BadRequest extends Error {}
