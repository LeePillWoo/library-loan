import type { LoanItem } from '../../src/sources/anyang-mypage.ts';
import { mascot } from './mascot.ts';
import { bookCover, bookInfoData, coverLookup } from './book-row.ts';
import type { Repo } from './storage.ts';

type Escape = (value: unknown) => string;

// 도서관 기록에는 표지가 없어 화면마다 저장된 표지를 한 번만 모은다.
export function shelfCovers(repo: Repo, esc: Escape) {
  const find = coverLookup(repo);
  const known = new Map(repo.readingList().map((item) => [item.title.trim(), item.isbn13]));
  // 표지도 누르면 책 정보 (제목 버튼과 같이)
  return (title: string, id = '', loan?: LoanItem) => {
    const cover = find(title, id);
    const ref = { ...loan, title, cover, isbn13: loan?.isbn13 ?? known.get(title.trim()) };
    return `<span class="shelf-cover" ${bookInfoData(ref, esc)}>${bookCover(cover, esc, 'sm', { ref })}</span>`;
  };
}

export function emptyShelf(message: string) {
  return `<div class="empty-shelf">${mascot('read', 76)}<p>${message}</p></div>`;
}
