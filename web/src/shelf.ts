import { mascot } from './mascot.ts';
import type { Repo } from './storage.ts';

type Escape = (value: unknown) => string;

export function shelfCover(src: string | null | undefined, esc: Escape): string {
  const art = src
    ? `<img src="${esc(src)}" loading="lazy" referrerpolicy="no-referrer" alt="">`
    : mascot('read', 42);
  return `<span class="read-cover shelf-cover" aria-hidden="true">${art}</span>`;
}

export function bindShelfFallback() {
  document.addEventListener('error', ({ target }) => {
    if (target instanceof HTMLImageElement && target.parentElement?.classList.contains('shelf-cover')) {
      target.parentElement.innerHTML = mascot('read', 42);
    }
  }, true);
}

// 도서관 기록에는 표지가 없어 화면마다 저장된 표지를 한 번만 모은다.
export function shelfCovers(repo: Repo, esc: Escape) {
  const byTitle = new Map<string, string>();
  const byId = new Map<string, string>();
  for (const week of repo.purpleWeeks()) {
    for (const { book } of week.entries) {
      if (book.cover) byTitle.set(book.title.trim(), book.cover);
    }
  }
  for (const item of repo.readingList()) {
    if (item.cover) {
      byTitle.set(item.title.trim(), item.cover);
      byId.set(item.id, item.cover);
    }
  }
  return (title: string, id = '') => shelfCover(byId.get(id) ?? byTitle.get(title.trim()), esc);
}

export function emptyShelf(message: string) {
  return `<div class="empty-shelf">${mascot('read', 76)}<p>${message}</p></div>`;
}
