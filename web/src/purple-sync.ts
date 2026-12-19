// 퍼플 추천도서 가져오기 + 책마다 소장 찾기 (앱 '가져오기' 버튼과 매주 월요일 백그라운드가 같이 쓴다).
// - 퍼플 목록은 폰에서 퍼플 서버로 직접(purple-client.ts). 도서관 소장은 우리 서버에 책 제목·ISBN 만 묻는다(학생 정보 없음)
// - 소장: 안양 모든 도서관 + 의왕 글로벌도서관 (uiwang=1 로 의왕도 같이)
// - 한 번 찾은 책(같은 kplbn)은 지난 결과의 ISBN 을 다시 써서 검색을 건너뛴다 (도서관 사이트 요청을 적게)
import { identifyBook, searchQuery } from '../../src/core/batch.ts';
import { mergePurpleWeek, purpleHoldings, type PurpleEntry, type PurpleWeek } from '../../src/core/purple.ts';
import { weekStart } from '../../src/core/schedule.ts';
import type { Api } from './api.ts';
import { fetchPurpleBooks } from './purple-client.ts';
import type { Repo } from './storage.ts';
import type { PurpleBook } from '../../src/sources/purple.ts';

async function lookup(api: Api, e: PurpleEntry, known: PurpleEntry['match'] | undefined, pickup: string, myIds: string[]): Promise<PurpleEntry> {
  try {
    let match = known ?? null;
    if (!match) {
      const r = await api.search(searchQuery(e.book.title));
      const id = identifyBook({ title: e.book.title, author: e.book.surname, publisher: null, isbn13: null }, r.candidates);
      const pick = id.kind === 'auto' ? id.book : id.kind === 'confirm' && id.ranked[0] && id.ranked[0].score >= 70 ? id.ranked[0].book : null;
      if (!pick?.isbn13) return { ...e, status: 'none', holdings: [], match: null };
      match = { isbn13: pick.isbn13, title: pick.title, authors: pick.authors };
    }
    if (!match.isbn13) return { ...e, status: 'none', holdings: [], match };
    const av = await api.availability({ isbn: match.isbn13, title: match.title, authors: match.authors, pickup, uiwang: true });
    return { ...e, status: 'found', match, holdings: purpleHoldings(av.holdings, myIds), note: null };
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
  const known = new Map<string, PurpleEntry['match']>();
  for (const w of repo.purpleWeeks()) for (const e of w.entries) if (e.match && !known.has(e.book.kplbn)) known.set(e.book.kplbn, e.match);
  const week: PurpleWeek = { accountId, week: weekStart(o.today), fetchedAt: new Date().toISOString(), entries: books.map((book) => ({ book, match: null, status: 'pending', holdings: [] })) };
  const save = () => {
    repo.savePurpleWeeks(mergePurpleWeek(repo.purpleWeeks(), week));
    o.onUpdate?.(week);
  };
  save();
  for (let i = 0; i < week.entries.length; i++) {
    week.entries[i] = await lookup(api, week.entries[i]!, known.get(week.entries[i]!.book.kplbn), o.pickup, repo.settings().myLibraryIds ?? []);
    save();
  }
  return week;
}
