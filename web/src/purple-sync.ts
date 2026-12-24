// 퍼플 추천도서 가져오기 + 책마다 소장 찾기 (앱 '가져오기' 버튼과 매주 월요일 백그라운드가 같이 쓴다).
// - 퍼플 목록은 폰에서 퍼플 서버로 직접(purple-client.ts). 도서관 소장은 우리 서버에 책 제목·ISBN 만 묻는다(학생 정보 없음)
// - 소장: 안양 모든 도서관 + 의왕 글로벌도서관 (uiwang=1 로 의왕도 같이)
// - 한 번 찾은 책(같은 kplbn)은 지난 결과의 ISBN 을 다시 써서 검색을 건너뛴다 (도서관 사이트 요청을 적게)
import { searchQuery } from '../../src/core/batch.ts';
import { dropWrongMatches, matchHolds, mergePurpleHoldings, pickPurple, purpleQueries, toSuggestion, uiwangQuery, type PurplePick } from '../../src/core/purple-match.ts';
import { mergePurpleWeek, purpleHoldings, sortHoldings, splitPurpleWeeks, type PurpleEntry, type PurpleHolding, type PurpleMatch, type PurpleWeek } from '../../src/core/purple.ts';
import { weekStart } from '../../src/core/schedule.ts';
import type { BookCandidate } from '../../src/core/types.ts';
import type { Api } from './api.ts';
import { fetchPurpleBooks } from './purple-client.ts';
import { compareWorks, linkBroken } from '../../src/core/same-book.ts';
import type { Repo } from './storage.ts';
import type { PurpleBook } from '../../src/sources/purple.ts';

/** 고른 책 → 저장용. 판이 둘 이상이면 '판 고르기'(purple-edition.ts)에 쓸 판 목록도 */
function toMatch(p: PurplePick): PurpleMatch {
  const pick = p.pick!;
  return {
    isbn13: pick.isbn13,
    title: pick.title,
    authors: pick.authors,
    ...(p.alt.length ? { alt: p.alt } : {}),
    ...(p.editions.length > 1 ? { editions: p.editions.map(toSuggestion) } : {}),
  };
}

/**
 * 퍼플 책 → 도서관 책. 안양 검색어를 많아야 3번(찾으면 멈춤), 그래도 없으면 의왕에서 한 번 (src/core/purple-match.ts).
 * 못 찾으면 '비슷한 책 찾기'에 보여 줄 후보를 같이 돌려준다.
 */
export async function findPurpleMatch(api: Api, book: Pick<PurpleBook, 'title' | 'surname'> & Partial<Pick<PurpleBook, 'author' | 'series'>>): Promise<{ match: PurpleMatch | null; suggestions: BookCandidate[] }> {
  const q = { title: book.title, surname: book.surname, author: book.author, series: book.series };
  const all: BookCandidate[] = [];
  for (const query of purpleQueries(book.title, searchQuery(book.title), q)) {
    all.push(...(await api.search(query)).candidates);
    const p = pickPurple(q, all);
    if (p.pick) return { match: toMatch(p), suggestions: [] };
  }
  // 안양에 없으면 의왕 (글로벌도서관에만 있는 원서가 있다)
  try {
    all.push(...(await api.search(uiwangQuery(book.title), 'uiwang')).candidates);
  } catch {
    /* 의왕 검색 실패는 '없음'으로 */
  }
  const p = pickPurple(q, all);
  if (p.pick) return { match: toMatch(p), suggestions: [] };
  return { match: null, suggestions: p.suggestions };
}

/** 고른 책의 소장 (안양 전체 + 의왕 글로벌). 첫 ISBN 에 안양 대출가능이 없으면 같은 책 다른 ISBN 하나를 더 본다 ('판 고르기'로 정했으면 그대로) */
export async function purpleAvailability(api: Api, match: PurpleMatch, pickup: string, myIds: string[]) {
  const av = await api.availability({ isbn: match.isbn13!, title: match.title, authors: match.authors, pickup, uiwang: true });
  // 받은 소장이 고른 책의 것이 아니면 쓰지 않는다. 같은 책이지만 ISBN 이 다르면 '다른 판'으로 표시
  if (linkBroken(match, av.book)) return [];
  const mark = (hs: PurpleHolding[], other: boolean) => (other ? hs.map((h) => ({ ...h, otherEdition: true })) : hs);
  let holdings = mark(purpleHoldings(av.holdings, myIds), !!av.book?.isbn13 && av.book.isbn13 !== match.isbn13);
  // 판 상관없음(사람이 고름): 모든 판을 합친다. 그 밖엔 안양 대출가능이 없을 때만 다른 판 하나 더
  const alts = match.edition === 'any' ? (match.alt ?? []).slice(0, 3) : match.edition === 'one' ? [] : (match.alt ?? []).slice(0, 1);
  for (const alt of alts) {
    if (match.edition !== 'any' && holdings.some((h) => h.state === 'available' && !h.libraryId.startsWith('uiwang'))) break;
    try {
      const av2 = await api.availability({ isbn: alt, title: match.title, authors: match.authors, pickup });
      if (av2.book && compareWorks(match, av2.book).title === 'no') continue;
      holdings = sortHoldings(mergePurpleHoldings(holdings, mark(purpleHoldings(av2.holdings), true)), myIds);
    } catch {
      /* 다른 판은 실패해도 첫 결과로 */
    }
  }
  return holdings;
}

async function lookup(api: Api, e: PurpleEntry, known: PurpleMatch | undefined, pickup: string, myIds: string[]): Promise<PurpleEntry> {
  try {
    let match = known ?? null;
    if (!match) {
      const r = await findPurpleMatch(api, e.book);
      if (!r.match) return { ...e, status: 'none', holdings: [], match: null, suggestions: r.suggestions.map(toSuggestion) };
      match = r.match;
    }
    if (!match.isbn13) return { ...e, status: 'none', holdings: [], match };
    return { ...e, status: 'found', match, holdings: await purpleAvailability(api, match, pickup, myIds), note: null, suggestions: undefined };
  } catch (err) {
    return { ...e, status: 'error', holdings: [], note: (err as Error).message };
  }
}

/**
 * 한 계정의 이번 주 추천을 받아 소장까지 찾고 저장한다. onUpdate 로 책 한 권 찾을 때마다 알려 준다.
 * 퍼플 로그인 실패 등은 그대로 던진다('need-password' 포함).
 */
export async function refreshPurple(
  repo: Repo,
  api: Api,
  accountId: string,
  o: { today: string; pickup: string; passwordOnce?: string; onUpdate?: (w: PurpleWeek) => void; /** 미리보기용 가짜 목록 */ books?: PurpleBook[] },
): Promise<PurpleWeek> {
  const books = o.books ?? (await fetchPurpleBooks(accountId, o.passwordOnce));
  // 사람이 고른 책이 먼저, 그다음 지난 주에 찾은 책 (지금 규칙으로도 맞는 것만)
  const known = new Map<string, PurpleMatch>(Object.entries(repo.purplePicks()));
  for (const w of repo.purpleWeeks()) for (const e of w.entries) if (e.match && !known.has(e.book.kplbn)) known.set(e.book.kplbn, e.match);
  const week: PurpleWeek = { accountId, week: weekStart(o.today), fetchedAt: new Date().toISOString(), entries: books.map((book) => ({ book, match: null, status: 'pending', holdings: [] })) };
  const save = () => {
    repo.savePurpleWeeks(mergePurpleWeek(repo.purpleWeeks(), week));
    o.onUpdate?.(week);
  };
  save();
  for (let i = 0; i < week.entries.length; i++) {
    week.entries[i] = await lookup(api, week.entries[i]!, holding(week.entries[i]!.book, known), o.pickup, repo.settings().myLibraryIds ?? []);
    save();
  }
  return week;
}

const holding = (book: PurpleBook, known: Map<string, PurpleMatch>) => {
  const m = known.get(book.kplbn);
  return m && matchHolds(book, m) ? m : undefined;
};

/**
 * 업데이트 뒤 한 번: 옛 규칙으로 잘못 붙은 책을 끊고(추천 목록은 그대로), 이번 주 책 중 끊긴 것과 '없음'이던 것을 새 규칙으로 다시 찾는다.
 * 퍼플 로그인은 쓰지 않는다 (도서관 공개 검색만). 바뀐 게 있으면 true
 */
export async function repairPurple(repo: Repo, api: Api, o: { pickup: string; onUpdate?: () => void }): Promise<boolean> {
  const { weeks, changed } = dropWrongMatches(repo.purpleWeeks());
  if (changed.length) {
    repo.savePurpleWeeks(weeks);
    o.onUpdate?.();
  }
  const current = new Map<string, PurpleEntry>();
  for (const w of splitPurpleWeeks(weeks).current) for (const e of w.entries) if (e.status === 'none') current.set(e.book.kplbn, e);
  for (const [kplbn, e] of current) {
    const next = await lookup(api, e, undefined, o.pickup, repo.settings().myLibraryIds ?? []);
    if (next.status === 'error') continue; // 못 물어본 것은 그대로 두고 다음 가져오기에서
    repo.savePurpleWeeks(repo.purpleWeeks().map((w) => ({ ...w, entries: w.entries.map((x) => (x.book.kplbn === kplbn && x.status === 'none' ? { ...next, suggestions: next.suggestions?.length ? next.suggestions : x.suggestions } : x)) })));
    o.onUpdate?.();
  }
  return changed.length > 0;
}
