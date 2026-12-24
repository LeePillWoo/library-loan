import { coverQueries } from '../core/cover-title.ts';
import { focusedQueries, isSameBook } from '../core/same-book.ts';
import { toIsbn13 } from '../core/urls.ts';
import { detailBook, uiwangDetailUrl, type UiwangDetailRef, type UiwangCopy } from '../sources/uiwang.ts';
import type { AnyangBook } from '../sources/anyang.ts';
import { politeFetch } from '../sources/polite.ts';

export interface CoverHints {
  author?: string;
  regNo?: string;
  detail?: UiwangDetailRef;
  skipHost?: string;
}

export const usable = (url: string | null | undefined, hints: CoverHints) => {
  if (!url || !/^https?:\/\//.test(url) || /img_none|noimg/i.test(url)) return false;
  try { return new URL(url).hostname !== hints.skipHost; } catch { return false; }
};

async function detail(ref: UiwangDetailRef, regNo?: string) {
  const res = await politeFetch(uiwangDetailUrl(ref));
  if (!res.ok) return null;
  const html = await res.text();
  if (regNo && !html.includes(regNo)) return null;
  return detailBook(html);
}

export async function resolveTitle(title: string, hints: CoverHints, search: (q: string) => Promise<AnyangBook[]>, copies: (q: string) => Promise<UiwangCopy[]>) {
  const want = { title, authors: hints.author ? [hints.author] : [] };
  const matches = (name: string, authors: string) => isSameBook(want, { title: name, authors: [authors] });
  const uw = (isbn13: string | null, url?: string | null) => ({ isbn13, url: usable(url, hints) ? url! : null, source: '의왕시 도서관' });
  if (hints.detail) {
    const d = await detail(hints.detail).catch(() => null);
    if (d?.isbn13 || d?.cover) return uw(d.isbn13, d.cover);
  }
  let checked = 0;
  for (const q of [...focusedQueries(want), ...coverQueries(title)].slice(0, 6)) {
    const [ay, ui] = await Promise.all([search(q).catch(() => []), copies(q).catch(() => [])]);
    const rows = ui.filter(c => (!c.kind || c.kind === '도서') && matches(c.title, c.authors));
    for (const c of rows) {
      if (!c.detail || checked >= 2 || (!hints.regNo && c.isbn13)) continue;
      checked++;
      const d = await detail(c.detail, hints.regNo).catch(() => null);
      if (d && (d.isbn13 || d.cover || c.isbn13)) return uw(d.isbn13 ?? c.isbn13, d.cover ?? c.cover);
    }
    const books = ay.filter(c => matches(c.title, c.authors.join(' ')));
    const hit = books.find(c => usable(c.thumbnail, hints));
    if (hit) return { isbn13: hit.isbn13, url: hit.thumbnail, source: '안양시립도서관' };
    const copy = rows.find(c => usable(c.cover, hints));
    if (copy) return uw(copy.isbn13, copy.cover);
    const isbn = rows.find(c => c.isbn13)?.isbn13 ?? books.find(c => c.isbn13)?.isbn13;
    if (isbn) return uw(toIsbn13(isbn));
  }
  return null;
}
