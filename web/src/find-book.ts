// 제목·저자로 도서관 책 찾기 (책 정보 시트·주간 확인·읽을 목록 '어느 책인지 고르기' 공용). 같은 책 규칙은 src/core/same-book.ts.
// 안양 검색어는 많아야 3번(찾으면 멈춤), 그래도 없으면 의왕에서 제목으로 한 번. 확실한 책이 없으면 비슷한 책을 후보로 돌려준다.
import { scoreCandidate, searchQuery } from '../../src/core/batch.ts';
import { compareWorks, focusedQueries, isSameBook, type BookLike } from '../../src/core/same-book.ts';
import type { BookCandidate } from '../../src/core/types.ts';

export interface FoundBook {
  book: BookCandidate | null;
  /** 확실하지 않은 후보 (비슷한 순, 많아야 6권) */
  similar: BookCandidate[];
}
type Search = (q: string, src?: 'uiwang') => Promise<BookCandidate[]>;

export async function findBook(search: Search, want: BookLike): Promise<FoundBook> {
  const all: BookCandidate[] = [];
  const sure = () => all.find((c) => c.isbn13 && isSameBook(want, c)) ?? null;
  const queries = [...new Set([searchQuery(want.title), ...focusedQueries(want), want.title.trim()])].slice(0, 3);
  for (const q of queries) {
    all.push(...(await search(q)));
    const book = sure();
    if (book) return { book, similar: [] };
  }
  // 의왕 검색이 안 되면 안양 결과만으로
  all.push(...(await search(searchQuery(want.title), 'uiwang').catch(() => [])));
  return { book: sure(), similar: similarBooks(want, all) };
}

/** 고를 후보: 제목이 비슷하거나 저자가 같은 책 */
export function similarBooks(want: BookLike, list: BookCandidate[], max = 6): BookCandidate[] {
  const seen = new Set<string>();
  return list
    .filter((c) => c.isbn13 && !seen.has(c.isbn13) && seen.add(c.isbn13))
    .map((c) => ({ c, m: compareWorks(want, c), score: scoreCandidate({ title: want.title, author: want.authors?.[0] ?? null }, c).score }))
    .filter((x) => x.m.level !== 'no' || x.score >= 45)
    .sort((a, b) => Number(b.m.level !== 'no') - Number(a.m.level !== 'no') || b.score - a.score)
    .slice(0, max)
    .map((x) => x.c);
}
