import { decideAdvice } from '../core/advice.ts';
import { aggregateCopies } from '../core/holdings.ts';
import { PUBLIC_LIBRARIES, isTemporarilyClosed, libraryById } from '../core/libraries.ts';
import { resolvePickup } from '../core/pickup.ts';
import type { AvailabilityResult, BookCandidate, Library, LibraryHolding, SourceName } from '../core/types.ts';
import { LINKS, anyangSearchUrl, toIsbn13 } from '../core/urls.ts';
import { anyangClient, anyangDetailUrl, type AnyangBook } from '../sources/anyang.ts';
import { normTitle } from '../sources/html.ts';
import { data4libraryHoldings, isMock, kakaoSearch, type Env, type HoldingLookup } from '../sources/index.ts';
import { mockHoldings, mockSearch } from '../sources/mock.ts';
import { TtlCache } from '../sources/polite.ts';
import { matchesBook, uiwangCandidates, uiwangClient, uiwangSearchUrl } from '../sources/uiwang.ts';

// 도서관 사이트 요청을 줄이기 위한 캐시. 검색 결과는 길게, 대출상태는 짧게.
const searchCache = new TtlCache<{ total: number; items: AnyangBook[] }>(60 * 60 * 1000);
const holdingsCache = new TtlCache<{ holdings: LibraryHolding[]; title: string | null; authors: string[] }>(10 * 60 * 1000);
const uiwangCache = new TtlCache<LibraryHolding[]>(10 * 60 * 1000);
const introCache = new TtlCache<BookIntro>(24 * 60 * 60 * 1000);
const uiwangSearchCache = new TtlCache<BookCandidate[]>(60 * 60 * 1000);

const anyang = anyangClient();
const uiwang = uiwangClient();

// ---------- 책 검색 ----------
export async function searchBooks(env: Env, query: string, o: { src?: 'uiwang' } = {}): Promise<{ source: string; candidates: BookCandidate[] }> {
  if (o.src === 'uiwang') return { source: isMock(env) ? 'mock' : 'uiwang', candidates: isMock(env) ? [] : await uiwangSearchCache.wrap(`q:${query}`, async () => uiwangCandidates((await uiwang.search(query)).items)) };
  if (isMock(env)) return { source: 'mock', candidates: await mockSearch.search(query) };
  if (env.KAKAO_REST_API_KEY) return { source: 'kakao', candidates: await kakaoSearch(env.KAKAO_REST_API_KEY).search(query) };
  const r = await searchCache.wrap(`q:${query}`, () => anyang.search(query));
  const seen = new Set<string>();
  const candidates: BookCandidate[] = [];
  for (const b of r.items) {
    const key = b.isbn13 ?? `${b.title}|${b.publisher}`;
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push({ title: b.title, authors: b.authors, publisher: b.publisher, isbn13: b.isbn13, isbn10: null, thumbnail: b.thumbnail, year: b.year });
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

/** 책 정보 팝업에서 카카오 소개가 없을 때만 부른다. 검색 결과는 소장 확인과 같은 캐시, 소개는 하루 캐시 */
export async function bookIntro(env: Env, isbn13: string): Promise<BookIntro> {
  if (isMock(env)) {
    const b = (await mockSearch.search(isbn13)).find((x) => x.isbn13 === isbn13);
    return { description: b?.description ?? '(샘플) 도서관 책 상세 화면의 책소개가 여기에 나와요.', source: '안양시립도서관 (샘플)', url: null };
  }
  return introCache.wrap(`i:${isbn13}`, async () => {
    const r = await searchCache.wrap(`q:${isbn13}`, () => anyang.search(isbn13));
    const book = r.items.find((i) => i.isbn13 === isbn13);
    if (!book) return { description: null, source: null, url: null };
    const description = await anyang.intro(book);
    return { description, source: '안양시립도서관 책소개', url: anyangDetailUrl(book) };
  });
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
  let uiwangChecked = false;

  if (isMock(env)) {
    source = 'mock';
    holdings = await lookupEach(mockHoldings, isbn13, searchableLibraries());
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
    uiwangChecked = r.uiwangChecked;
    caveats.push(...r.caveats);
    caveats.push('도서관 홈페이지 실시간 정보예요 (최대 10분 캐시). 신청 화면에서 한 번 더 확인하세요.');
  }

  const pickupDecision = resolvePickup({ requestedId: q.pickupId, savedDefaultId: q.savedPickupId });
  const advice = decideAdvice(holdings, pickupDecision.pickupId);
  if (holdings.some((h) => h.state === 'unknown')) caveats.push('일부 도서관은 조회하지 못했어요.');
  return {
    isbn13,
    title,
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

async function siteAvailability(isbn13: string, hint: { title: string | null; authors: string[] }, includeUiwang: boolean) {
  const caveats: string[] = [];
  let title = hint.title;
  let authors = hint.authors;
  let anyangHoldings: LibraryHolding[];
  try {
    const hit = await holdingsCache.wrap(`a:${isbn13}`, async () => {
      const r = await searchCache.wrap(`q:${isbn13}`, () => anyang.search(isbn13));
      // 같은 ISBN 이 여러 서지로 나뉜 책(옛 10자리 ISBN 자료와 새 자료 등)은 소장을 합친다 (3개까지)
      const same = r.items.filter((i) => i.isbn13 === isbn13).slice(0, 3);
      let book = same[0] ?? r.items[0];
      if (!book && hint.title) {
        // 같은 책 다른 판: 제목으로 다시 찾는다
        const r2 = await searchCache.wrap(`q:${hint.title}`, () => anyang.search(hint.title!.split(/\s:\s/)[0]!));
        book = r2.items.find((i) => normTitle(i.title) === normTitle(hint.title!) && (!hint.authors[0] || i.authors.join(' ').includes(hint.authors[0])));
      }
      const books = same.length ? same : book ? [book] : [];
      const copies: Awaited<ReturnType<typeof anyang.holdings>> = [];
      for (const b of books) copies.push(...(await anyang.holdings(b)));
      return { holdings: aggregateCopies(copies, 'anyang'), title: book?.title ?? null, authors: book?.authors ?? [] };
    });
    anyangHoldings = hit.holdings;
    title ??= hit.title;
    if (!authors.length) authors = hit.authors;
  } catch (e) {
    caveats.push(`안양 도서관 조회 실패: ${(e as Error).message}`);
    anyangHoldings = searchableLibraries()
      .filter((l) => l.city === 'anyang')
      .map((l) => ({ libraryId: l.id, state: 'unknown' as const }));
  }

  const anyangAvailable = anyangHoldings.some((h) => {
    const l = libraryById(h.libraryId);
    return h.state === 'available' && l && !isTemporarilyClosed(l);
  });
  let uiwangHoldings: LibraryHolding[] = [];
  let uiwangChecked = false;
  if ((includeUiwang || !anyangAvailable) && title) {
    try {
      uiwangHoldings = await uiwangCache.wrap(`u:${isbn13}`, async () => {
        const r = await uiwang.search(title!);
        return aggregateCopies(r.items.filter((c) => matchesBook(c, { title: title!, authors, isbn13 })), 'uiwang');
      });
      uiwangChecked = true;
    } catch (e) {
      caveats.push(`의왕 도서관 조회 실패: ${(e as Error).message}`);
    }
  }
  return { holdings: [...anyangHoldings, ...uiwangHoldings], title, uiwangChecked, caveats };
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
