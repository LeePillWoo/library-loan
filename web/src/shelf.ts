import { mascot } from './mascot.ts';
import { bindCoverFallback, bookCover, bookInfoData, coverLookup, type CoverSize } from './book-row.ts';
import type { Repo } from './storage.ts';

type Escape = (value: unknown) => string;

/** 표지 하나 (book-row.ts bookCover). 옛 이름을 쓰는 곳을 위해 남겨 둔다 */
export function shelfCover(src: string | null | undefined, esc: Escape, size: CoverSize = 'sm'): string {
  return bookCover(src, esc, size);
}

export const bindShelfFallback = bindCoverFallback;

// 도서관 기록에는 표지가 없어 화면마다 저장된 표지를 한 번만 모은다.
export function shelfCovers(repo: Repo, esc: Escape) {
  const find = coverLookup(repo);
  // 표지도 누르면 책 정보 (제목 버튼과 같이)
  return (title: string, id = '') => {
    const cover = find(title, id);
    return `<span class="shelf-cover" ${bookInfoData({ title, cover }, esc)}>${bookCover(cover, esc, 'sm')}</span>`;
  };
}

export function emptyShelf(message: string) {
  return `<div class="empty-shelf">${mascot('read', 76)}<p>${message}</p></div>`;
}
