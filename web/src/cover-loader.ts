import type { BookRowRef } from './book-row.ts';
import type { Api } from './api.ts';

type Lookup = (ref: BookRowRef, skip?: string) => ReturnType<Api['cover']>;

// 긴 기록 목록도 화면에 가까운 것만, 동시에 세 권까지 요청한다.
export function observeCovers(lookup: Lookup, remember: (title: string, isbn: string | undefined, url: string) => void) {
  const queue = new Map<HTMLElement, string>();
  let active = 0;
  async function drain() {
    if (active >= 3) return;
    active++;
    try {
      for (const [el, skip] of queue) {
        queue.delete(el);
        if (!el.isConnected) continue;
        const [title, isbn13, author, regNo, detail] = JSON.parse(el.dataset.coverRef!);
        const ref: BookRowRef = { title, isbn13, authors: author ? [author] : [], regNo, detail };
        const result = await lookup(ref, skip).catch(() => null);
        if (!el.isConnected || !result) continue;
        const button = el.closest<HTMLElement>('[data-bi-title]');
        if (button && result.isbn13) button.dataset.biIsbn = result.isbn13;
        const url = result.url;
        if (!url) continue;
        const img = new Image();
        img.alt = '';
        img.referrerPolicy = 'no-referrer';
        img.draggable = false;
        img.dataset.retry = skip ? 'done' : 'first';
        img.onload = () => {
          if (button) button.dataset.biCover = url;
          if (el.closest('.shelf-cover, .hist-row')) remember(ref.title, result.isbn13 ?? ref.isbn13 ?? undefined, url);
        };
        el.insertBefore(img, el.querySelector('.read-tick'));
        img.src = url;
      }
    } finally {
      active--;
    }
  }
  const visible = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const el = entry.target as HTMLElement;
      if (!entry.isIntersecting) continue;
      visible.unobserve(el);
      queue.set(el, el.dataset.skipHost ?? '');
      void drain();
    }
  }, { rootMargin: '150px' });
  document.addEventListener('error', ({ target }) => {
    if (!(target instanceof HTMLImageElement)) return;
    const el = target.parentElement;
    if (!el?.classList.contains('bk-cover')) return;
    target.remove();
    if (!el.dataset.coverRef || target.dataset.retry === 'done') return;
    el.dataset.skipHost = new URL(target.src, document.baseURI).hostname;
    visible.observe(el);
  }, true);
  const selector = '[data-cover-ref]';
  function scan(root: Element, added: boolean) {
    const visit = (el: Element) => {
      if (!added) visible.unobserve(el);
      else if (!el.querySelector('img')) visible.observe(el);
    };
    if (root.matches(selector)) visit(root);
    root.querySelectorAll(selector).forEach(visit);
  }
  new MutationObserver(records => {
    for (const record of records) {
      record.removedNodes.forEach(n => { if (n instanceof Element) scan(n, false); });
      record.addedNodes.forEach(n => { if (n instanceof Element) scan(n, true); });
    }
  }).observe(document.documentElement, { childList: true, subtree: true });
  scan(document.documentElement, true);
}
