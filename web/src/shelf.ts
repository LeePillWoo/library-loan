import type { Api } from './api.ts';
import type { LoanItem } from '../../src/sources/anyang-mypage.ts';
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
  const known = new Map(repo.readingList().map((item) => [item.title.trim(), item.isbn13]));
  // 표지도 누르면 책 정보 (제목 버튼과 같이)
  return (title: string, id = '', loan?: LoanItem) => {
    const cover = find(title, id);
    const lookup = loan && !cover ? ` data-loan-cover="${esc(loan.regNo ?? '')}"` : '';
    return `<span class="shelf-cover"${lookup} ${bookInfoData({ title, cover, isbn13: loan && (loan.isbn13 ?? known.get(title.trim())) }, esc)}>${bookCover(cover, esc, 'sm')}</span>`;
  };
}

export function emptyShelf(message: string) {
  return `<div class="empty-shelf">${mascot('read', 76)}<p>${message}</p></div>`;
}

type CoverApi = Pick<Api, 'search' | 'cover'>;
const covers = new Map<string, Promise<string | null>>();
const normalized = (title: string) => title.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu, '');

export async function findLoanCover(api: CoverApi, title: string, isbn?: string) {
  if (!isbn) {
    const { candidates } = await api.search(title);
    const book = candidates.find((c) => normalized(c.title) === normalized(title));
    if (book?.thumbnail) return book.thumbnail;
    isbn = book?.isbn13 ?? undefined;
  }
  return isbn ? (await api.cover(isbn, title)).url : null;
}

// 등록번호는 같은 제목의 다른 소장본을 구분하는 기기 내 캐시 키로만 쓴다.
export function loadLoanCovers(view: HTMLElement, api: CoverApi, esc: Escape, remember?: (title: string, isbn: string | undefined, url: string) => void) {
  const rows = Array.from(view.querySelectorAll<HTMLElement>('[data-loan-cover]'));
  async function next() {
    for (let row = rows.shift(); row?.isConnected; row = rows.shift()) {
      const { biTitle: title, biIsbn, loanCover } = row.dataset;
      if (!title) continue;
      const key = JSON.stringify([title, biIsbn, loanCover]);
      let pending = covers.get(key);
      if (!pending) {
        if (covers.size >= 120) covers.delete(covers.keys().next().value!);
        pending = findLoanCover(api, title, biIsbn).catch(() => {
          covers.delete(key);
          return null;
        });
        covers.set(key, pending);
      }
      const url = await pending;
      if (url && row.isConnected) {
        row.dataset.biCover = url;
        row.innerHTML = bookCover(url, esc, 'sm');
        remember?.(title, biIsbn, url);
      }
    }
  }
  for (let i = 0; i < 3; i++) void next();
}
