// 책 한 줄 공용: 표지(없거나 못 받으면 콩이) + 제목 버튼(누르면 책 정보 시트) + 아래 줄·칩.
// 스케줄·대출 이력·퍼플·자동 신청 결과·직접 빌리러 가기·내 서재·찾기·책 정보 시트가 모두 이걸 쓴다.
// 표지는 콩이를 밑에 깔고 그림을 위에 얹는다 → 그림을 못 받으면 그림만 빼면 콩이가 보인다.
// 제목 버튼(data-bi-*)은 bindBookTitles 한 번(main.ts)으로 어디서 눌러도 책 정보가 열린다 (시트 안이어도).
import { mascot } from './mascot.ts';
import type { Repo } from './storage.ts';

type Esc = (s: unknown) => string;

/** 누른 책에 대해 아는 것 (bookinfo.ts BookRef 와 같은 모양) */
export interface BookRowRef {
  title: string;
  regNo?: string;
  detail?: import('../../src/sources/uiwang.ts').UiwangDetailRef;
  authors?: string[] | null;
  isbn13?: string | null;
  publisher?: string | null;
  cover?: string | null;
}

/** sm 목록 줄(44×62) · md 카드(56×80) · lg 스케줄·퍼플(68×96) · xl 책 정보 시트(76×108) */
export type CoverSize = 'sm' | 'md' | 'lg' | 'xl';
const MASCOT: Record<CoverSize, number> = { sm: 36, md: 42, lg: 48, xl: 56 };

/** 표지 하나. mood: 못 찾은 책은 sleepy, cls·extra: 화면별 덧붙임(읽을 목록 선택 표시 등) */
export function bookCover(src: string | null | undefined, esc: Esc, size: CoverSize = 'md', o: { ref?: BookRowRef; mood?: 'read' | 'sleepy'; cls?: string; extra?: string } = {}): string {
  const r = o.ref;
  const lookup = r && (r.title || r.isbn13) ? ` data-cover-ref="${esc(JSON.stringify([r.title, r.isbn13, r.authors?.[0], r.regNo, r.detail]))}"` : '';
  const img = src && !/img_none|noimg/i.test(src) ? `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" draggable="false" />` : '';
  return `<span class="bk-cover ${size}${o.cls ? ` ${o.cls}` : ''}" aria-hidden="true"${lookup}>${mascot(o.mood ?? 'read', MASCOT[size])}${img}${o.extra ?? ''}</span>`;
}

const attr = (esc: Esc, name: string, v: string | null | undefined) => (v ? ` data-bi-${name}="${esc(v)}"` : '');

/** 책 정보 시트를 열 data-bi-* 속성들 (아무 요소에나 붙이면 누를 때 열림) */
export function bookInfoData(ref: BookRowRef, esc: Esc): string {
  return (
    `data-bi-title="${esc(ref.title)}"` +
    attr(esc, 'isbn', ref.isbn13) +
    attr(esc, 'authors', ref.authors?.length ? ref.authors.join('|') : null) +
    attr(esc, 'publisher', ref.publisher) +
    attr(esc, 'cover', ref.cover) +
    attr(esc, 'reg', ref.regNo)
  );
}

/** 누르면 책 정보 시트가 열리는 제목. 표지(cover)를 넣으면 표지까지 한 버튼 */
export function bookTitleBtn(ref: BookRowRef, esc: Esc, opts: { cls?: string; cover?: CoverSize; label?: string } = {}): string {
  const data = bookInfoData(ref, esc);
  const cover = opts.cover ? bookCover(ref.cover, esc, opts.cover, { ref }) : '';
  return `<button type="button" class="bi-title ${opts.cls ?? ''}" ${data}>${cover}<span class="bi-title-text">${opts.label ?? esc(ref.title.trim() || '(제목 없음)')}</span></button>`;
}

/** data-bi-* → 책 정보 시트에 넘길 값 */
export function refFromDataset(d: DOMStringMap): BookRowRef & { title: string } {
  return {
    title: d.biTitle ?? '',
    isbn13: d.biIsbn || null,
    authors: d.biAuthors ? d.biAuthors.split('|') : [],
    publisher: d.biPublisher || null,
    cover: d.biCover || null,
    ...(d.biReg ? { regNo: d.biReg } : {}),
  };
}

/** 문서 어디서든 제목 버튼을 누르면 open (main.ts 가 한 번 건다) */
let titlesBound = false;
export function bindBookTitles(open: (ref: BookRowRef & { title: string }) => void): void {
  if (titlesBound) return;
  titlesBound = true;
  document.addEventListener('click', (e) => {
    const el = (e.target as Element | null)?.closest?.<HTMLElement>('[data-bi-title]');
    if (!el || el.closest('[aria-disabled="true"]')) return;
    e.preventDefault();
    open(refFromDataset(el.dataset));
  });
}

/**
 * 책 한 줄: [표지][제목 버튼 / 아래 줄들][오른쪽 칩·버튼].
 * sub: 이미 이스케이프한 html (출처 태그·아바타·날짜 줄), side: 오른쪽(상태 칩·작은 버튼)
 */
export function bookRow(ref: BookRowRef, esc: Esc, o: { sub?: string; side?: string; cls?: string; size?: CoverSize; tag?: 'li' | 'div' } = {}): string {
  const tag = o.tag ?? 'li';
  return `<${tag} class="bk-row ${o.cls ?? ''}"><span class="bk-row-cover" ${bookInfoData(ref, esc)}>${bookCover(ref.cover, esc, o.size ?? 'sm', { ref })}</span><div class="bk-row-text">${bookTitleBtn(ref, esc, { cls: 'bk-row-title' })}${o.sub ?? ''}</div>${o.side ? `<div class="bk-row-side">${o.side}</div>` : ''}</${tag}>`;
}

/** 도서관 기록(내 서재·대출 이력·자동 신청)에는 표지가 없어 저장된 표지(읽을 목록·퍼플)에서 제목·id 로 찾는다 */
export function coverLookup(repo: Repo): (title: string, id?: string) => string | null {
  const byTitle = new Map<string, string>();
  const byId = new Map<string, string>();
  for (const week of repo.purpleWeeks()) {
    for (const { book } of week.entries) if (book.cover) byTitle.set(book.title.trim(), book.cover);
  }
  for (const item of repo.readingList()) {
    if (!item.cover) continue;
    byTitle.set(item.title.trim(), item.cover);
    byId.set(item.id, item.cover);
  }
  return (title, id = '') => byId.get(id) ?? byTitle.get(title.trim()) ?? null;
}

/** 신청 확인 화면의 책: 실제로 신청할 도서관 책의 제목·저자 */
export const bookLine = (b: { title: string; authors?: string[] }, esc: (s: unknown) => string): string =>
  `<b>${esc(b.title)}</b>${b.authors?.length ? `<br><small class="meta">${esc(b.authors.join(', '))}</small>` : ''}`;
