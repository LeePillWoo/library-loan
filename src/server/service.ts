import { decideAdvice } from '../core/advice.ts';
import { LIBRARIES } from '../core/libraries.ts';
import { resolvePickup } from '../core/pickup.ts';
import type { AvailabilityResult, BookCandidate, Library, LibraryHolding } from '../core/types.ts';
import { LINKS, anyangSearchUrl, toIsbn13 } from '../core/urls.ts';
import { data4libraryHoldings, data4librarySearch, isMock, kakaoSearch, type BookSearch, type Env, type HoldingLookup } from '../sources/index.ts';
import { mockHoldings, mockSearch } from '../sources/mock.ts';

export function pickSources(env: Env): { search: BookSearch; holdings: HoldingLookup } {
  const mock = isMock(env);
  const search = mock.book
    ? mockSearch
    : env.KAKAO_REST_API_KEY
      ? kakaoSearch(env.KAKAO_REST_API_KEY)
      : data4librarySearch(env.DATA4LIBRARY_AUTH_KEY!);
  const holdings = mock.holdings ? mockHoldings : data4libraryHoldings(env.DATA4LIBRARY_AUTH_KEY!);
  return { search, holdings };
}

export async function searchBooks(env: Env, query: string): Promise<{ source: string; candidates: BookCandidate[] }> {
  const { search } = pickSources(env);
  const candidates = await search.search(query);
  return { source: search.name, candidates };
}

// 정보나루는 전날 기준 데이터라 짧게 캐시해도 손해가 없다 (하루 500회 한도 절약)
const CACHE_TTL_MS = 30 * 60 * 1000;
const cache = new Map<string, { at: number; holdings: LibraryHolding[] }>();

export async function lookupHoldings(
  holdings: HoldingLookup,
  isbn13: string,
  libs: Library[] = LIBRARIES,
  now = Date.now(),
): Promise<LibraryHolding[]> {
  const key = `${holdings.name}:${isbn13}`;
  const hit = cache.get(key);
  if (hit && now - hit.at < CACHE_TTL_MS) return hit.holdings;
  const result = await Promise.all(
    libs.map(async (lib) => {
      try {
        const r = await holdings.lookup(lib, isbn13);
        return { libraryId: lib.id, ...r };
      } catch (e) {
        return { libraryId: lib.id, state: 'unknown' as const, note: (e as Error).message };
      }
    }),
  );
  if (!result.every((r) => r.state === 'unknown')) cache.set(key, { at: now, holdings: result });
  return result;
}

export async function checkAvailability(
  env: Env,
  isbnInput: string,
  pickup: { requestedId?: string | null; savedDefaultId?: string | null },
): Promise<AvailabilityResult & { pickupDecision: ReturnType<typeof resolvePickup> }> {
  const isbn13 = toIsbn13(isbnInput);
  if (!isbn13) throw new BadRequest('ISBN 형식이 아니에요');
  const { holdings: source } = pickSources(env);
  const holdings = await lookupHoldings(source, isbn13);
  const pickupDecision = resolvePickup(pickup);
  const advice = decideAdvice(holdings, pickupDecision.pickupId);
  const caveats = ['정보나루는 보통 전날 기준이에요. 신청 직전 도서관 홈페이지에서 실시간 상태를 다시 확인하세요.'];
  if (source.name === 'mock') caveats.unshift('샘플 데이터예요 (정보나루 키 없음). 실제 소장 정보가 아닙니다.');
  if (holdings.some((h) => h.state === 'unknown')) caveats.push('일부 도서관은 조회하지 못했어요 (도서관 코드 미설정 등).');
  if (pickupDecision.provisional) caveats.push('수령처가 임시 기본값이에요. 설정에서 바꿀 수 있어요.');
  return {
    isbn13,
    holdings,
    advice,
    pickupId: pickupDecision.pickupId,
    pickupDecision,
    links: { anyangSearch: anyangSearchUrl(isbn13), wishBook: LINKS.anyangWishBook, chaekbada: LINKS.chaekbada },
    source: source.name,
    caveats,
  };
}

export class BadRequest extends Error {}
