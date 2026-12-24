// 책 정보 팝업: 검색 결과·읽을 목록·내 서재에서 책을 누르면 바텀시트로
// 표지·제목·저자·출판사·판·소개, 도서관별 상태(대출가능 / 대출중·반납예정일 / 미소장)·청구기호,
// 그리고 할 수 있는 일(상호대차·무인예약대출·대출예약·의왕 예약·읽을 목록 담기·직접 빌리러 가기).
// 값 고르기는 src/core/bookinfo.ts(순수 함수), 실제 신청은 main.ts 의 기존 확인 화면(사용자가 '신청'을 눌러야 보냄).
// 다른 기능이 버튼 동작을 바꾸려면 bookInfoHooks 에 함수를 넣는다 (없으면 main.ts 가 준 기본 동작).
import { actionLabel, bookActions, minorLabel, pubLine, statusRows, type BookAction, type BookActionKind, type StatusRow } from '../../src/core/bookinfo.ts';
import { isSameBook, linkBroken, SIMILAR_TEXT } from '../../src/core/same-book.ts';
import { findBook } from './find-book.ts';
import type { ReadingItem } from '../../src/core/schedule.ts';
import type { BookCandidate } from '../../src/core/types.ts';
import type { Availability } from './api.ts';
import { mascot } from './mascot.ts';
import { bookCover } from './book-row.ts';
import { loanRule, readingStatusLine, type LoanRule } from '../../src/core/loanrule.ts';

/** 누른 곳에서 아는 만큼 (내 서재는 제목뿐) */
export interface BookRef {
  title: string;
  authors?: string[];
  isbn13?: string | null;
  publisher?: string | null;
  year?: string | null;
  thumbnail?: string | null;
  description?: string | null;
  /** 내 서재·대출 이력에서 온 책: 도서관 등록번호 (어느 권인지 정확히) */
  regNo?: string;
}

export interface BookInfoCtx {
  esc: (s: unknown) => string;
  icon: (name: string, cls?: string) => string;
  libName: (id: string) => string;
  native: boolean;
  today: () => string;
  myLibraryIds: () => string[];
  openSheet: (html: string, opts?: { center?: boolean }) => void;
  toast: (msg: string) => void;
  search: (q: string, src?: 'uiwang') => Promise<BookCandidate[]>;
  /** 사람이 '이 책이 맞아요'라고 한 ISBN (제목이 달라도 다시 찾지 않는다) */
  confirmed?: (isbn13: string) => boolean;
  availability: (b: BookCandidate) => Promise<Availability>;
  readingItemFor: (b: { title: string; isbn13: string | null }) => ReadingItem | null;
  /** 도서관 이름 옆 작은 표: "오늘 휴관" (없으면 '') */
  closedTag: (libraryId: string) => string;
  /** 버튼의 기본 동작 (bookInfoHooks 가 없을 때) */
  run: (action: BookAction, book: BookCandidate, a: Availability) => void;
  /** 책을 못 찾았을 때: 찾기 화면에 제목을 넣고 검색 */
  openSearch: (title: string) => void;
  /** 찾기 화면에서 크게 보기 (이미 그 화면이면 null) */
  openFull: ((book: BookCandidate, a: Availability) => void) | null;
  /** 키 없이 책 소개 (서버 /api/bookintro: 안양시립도서관 책소개). 없으면 소개 칸에 홈페이지 링크만 */
  bookIntro?: (isbn13: string, title?: string | null) => Promise<{ description: string | null; source: string | null; url: string | null }>;
  /** 표지가 없을 때 (서버 /api/cover: 안양 → 의왕 → Open Library). 출처를 같이 */
  bookCover?: (isbn13: string, title?: string | null, ref?: BookRef) => Promise<{ url: string | null; source: string | null; isbn13?: string | null }>;
}

/** 책 소개 출처 (ISBN → 출처 이름·주소). 카카오 검색 소개는 '카카오 책 검색' */
const introSources = new Map<string, { source: string | null; url: string | null }>();
/** 다른 곳에서 채운 표지 (ISBN → 주소·출처). 목록에 표지가 있던 책은 없음 */
const coverSources = new Map<string, { url: string; source: string | null }>();

/** 다른 기능이 버튼 동작을 대신할 자리. true 를 돌려주면 기본 동작은 안 한다 */
export type BookInfoHook = (x: { book: BookCandidate; availability: Availability; libraryId: string | null }) => boolean | void;
export const bookInfoHooks: Partial<Record<BookActionKind, BookInfoHook>> = {};
/** 머리 아래 덧붙일 줄 (예: 읽음 체크·읽은 사람, read-tags.ts) */
export const bookInfoExtras: Array<(book: ExtraBook) => string> = [];
/** 누른 줄의 책 그대로(목록과 같은 결과가 나오게) + 도서관 책 제목 */
export type ExtraBook = Pick<BookRef, 'title' | 'isbn13' | 'authors' | 'regNo'> & { found?: { title: string; isbn13: string | null } };
export function extraBook(ref: BookRef, book: BookCandidate): ExtraBook {
  if (!ref.title.trim()) return book;
  return { title: ref.title, isbn13: ref.isbn13, authors: ref.authors, regNo: ref.regNo, found: { title: book.title, isbn13: book.isbn13 } };
}

// 같은 책을 잇달아 열 때 도서관 사이트에 다시 묻지 않게 (5분)
const CACHE_MS = 5 * 60e3;
const cache = new Map<string, { a: Availability; at: number }>();
export function rememberAvailability(a: Availability): void {
  cache.set(a.isbn13, { a, at: Date.now() });
}
function cached(isbn: string): Availability | null {
  const c = cache.get(isbn);
  return c && Date.now() - c.at < CACHE_MS ? c.a : null;
}

let openToken = 0;
const sheet = () => document.getElementById('sheet') as HTMLDialogElement | null;
const stillOpen = (token: number) => token === openToken && !!sheet()?.open && sheet()?.dataset.bookinfo === String(token);

const toCandidate = (b: BookRef): BookCandidate => ({
  title: b.title,
  authors: b.authors ?? [],
  publisher: b.publisher ?? null,
  isbn13: b.isbn13 ?? null,
  isbn10: null,
  thumbnail: b.thumbnail ?? null,
  year: b.year ?? null,
  description: b.description ?? null,
});

/** 검색 후보에서 같은 책 고르기: ISBN 있는 것 중 same-book.ts 규칙에 맞는 것만 */
export function pickCandidate(want: { title: string; authors?: string[] }, cands: BookCandidate[]): BookCandidate | null {
  return cands.find((c) => c.isbn13 && isSameBook({ title: want.title, authors: want.authors }, c)) ?? null;
}

/**
 * 소장을 돌려준 도서관 책으로 맞춘다: 제목·저자·표지·청구기호·대출 상태가 늘 한 책의 것이 되게.
 * ISBN 이 다른 판이면 아는 표지도 쓰지 않는다(그 판의 표지를 따로 찾는다).
 */
export function libraryBook(asked: BookCandidate, a: Availability): BookCandidate {
  const got = a.book;
  if (!got?.title) return asked.title || !a.title ? asked : { ...asked, title: a.title };
  const other = !!got.isbn13 && !!asked.isbn13 && got.isbn13 !== asked.isbn13;
  return {
    title: got.title,
    authors: got.authors.length ? got.authors : asked.authors,
    publisher: got.publisher ?? (other ? null : asked.publisher),
    year: got.year ?? (other ? null : asked.year),
    isbn13: got.isbn13 ?? asked.isbn13,
    isbn10: null,
    thumbnail: got.thumbnail ?? (other ? null : asked.thumbnail),
    description: other ? null : (asked.description ?? null),
  };
}
/** 물어본 ISBN 과 다른 판의 소장인지 */
export const isOtherEdition = (a: Availability): boolean => !!a.book?.isbn13 && a.book.isbn13 !== a.isbn13;

/** 시트 열기. ISBN 이 없으면 제목으로 한 번 찾아서 고른다 */
export async function openBookInfo(ref: BookRef, ctx: BookInfoCtx, known: Availability | null = null): Promise<void> {
  const token = ++openToken;
  let book = toCandidate(ref);
  const show = (a: Availability | null, state: SheetState, error = '', similar: BookCandidate[] = []) => {
    ctx.openSheet(sheetHtml(book, a, state, error, ctx, similar, extraBook(ref, book)));
    const d = sheet();
    if (!d) return;
    d.dataset.bookinfo = String(token);
    if (a) bind(d, book, a, ctx);
    d.querySelector<HTMLElement>('[data-bi="search"]')?.addEventListener('click', () => {
      d.close();
      ctx.openSearch(book.title);
    });
    d.querySelectorAll<HTMLElement>('[data-bi-pick]').forEach((el) => {
      el.onclick = () => void openBookInfo(similar[Number(el.dataset.biPick)]!, ctx);
    });
  };
  // 아는 ISBN 이 다른 책의 것이면(옛 규칙으로 잘못 붙은 연결) 버리고 제목·저자로 다시 찾는다
  const wrong = (a: Availability) => !(ref.isbn13 && ctx.confirmed?.(ref.isbn13)) && linkBroken(ref, a.book);
  const hit = known && known.isbn13 === book.isbn13 ? known : book.isbn13 ? cached(book.isbn13) : null;
  const ready = hit && !wrong(hit) ? hit : null;
  if (ready) {
    book = libraryBook(book, ready);
    show(ready, 'ready');
    return fillIntro(book, ctx, () => stillOpen(token) && show(ready, 'ready'));
  }
  show(null, 'loading');
  try {
    let a = book.isbn13 ? (hit ?? (await ctx.availability(book))) : null;
    if (a && wrong(a)) {
      a = null;
      book = { ...toCandidate(ref), isbn13: null };
    }
    if (!a) {
      const resolved = await ctx.bookCover?.('', book.title, ref).catch(() => null);
      const r = resolved?.isbn13 ? { book: { ...book, isbn13: resolved.isbn13, thumbnail: resolved.url }, similar: [] } : await findBook(ctx.search, { title: book.title, authors: ref.authors });
      if (!stillOpen(token)) return;
      const found = r.book;
      if (!found) return show(null, r.similar.length ? 'similar' : 'notFound', '', r.similar);
      // 내가 아는 값(표지 등)은 지키고 검색 값으로 채운다
      book = { ...found, thumbnail: found.thumbnail ?? book.thumbnail, description: found.description ?? book.description };
      a = await ctx.availability(book);
    }
    const got = a;
    rememberAvailability(got);
    book = libraryBook(book, got);
    if (stillOpen(token)) show(got, 'ready');
    await fillIntro(book, ctx, () => stillOpen(token) && show(got, 'ready'));
  } catch (e) {
    if (stillOpen(token)) show(null, 'error', (e as Error).message);
  }
}

/** 표지 (없거나 못 받으면 콩이, book-row.ts 와 같은 모양) */
function coverHtml(b: BookCandidate, esc: BookInfoCtx['esc']): string {
  return bookCover(b.thumbnail, esc, 'xl', { ref: b });
}

const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;

/** 줄을 누르면 할 일 (앱에서, 읽을 목록 책 아님): 안양 대출중 → 대출예약, 의왕 대출중 → 예약, 의왕 기기 도서관 대출가능 → 무인예약 */
function rowTap(r: StatusRow, rule: LoanRule | null): BookActionKind | null {
  if (!rule) return null;
  if (r.state === 'onLoan' && rule.anyangReserve.includes(r.libraryId)) return 'reservation';
  if (r.state === 'onLoan' && rule.reserve.includes(r.libraryId)) return 'uwReserve';
  if (r.state === 'available' && rule.unmanned.includes(r.libraryId)) return 'unmanned';
  return null;
}

function rowHtml(r: StatusRow, pickupId: string, ctx: BookInfoCtx, rule: LoanRule | null = null): string {
  const { esc } = ctx;
  const tap = rowTap(r, rule);
  const sub = [
    r.due ? `반납예정 ${md(r.due)}${r.overdue ? ' 연체' : ''}` : '',
    r.waiting ? `예약 ${r.waiting}명` : '',
    r.callNo ? `<span class="spine" title="청구기호">${esc(r.callNo)}</span>` : '',
  ].filter(Boolean);
  const inner = `<span class="lib-name">${esc(ctx.libName(r.libraryId))}${ctx.closedTag(r.libraryId)}${r.libraryId === pickupId ? '<span class="tag accent">받는 곳</span>' : ''}</span>
    <span class="lib-state ${r.tone}">${r.tone === 'none' ? '' : `<i class="dot ${r.tone}"></i>`}${esc(r.label)}${r.count ? ` <span class="num">${esc(r.count)}</span>` : ''}</span>
    ${sub.length ? `<span class="lib-sub">${sub.join(' · ')}</span>` : ''}`;
  if (tap) {
    const go = tap === 'unmanned' ? '무인예약' : '예약';
    return `<li><button class="lib-row tap" type="button" data-bi-row="${tap}" data-lib="${esc(r.libraryId)}" aria-label="${esc(ctx.libName(r.libraryId))} ${esc(r.label)}, ${go} 신청">${inner}<span class="tap-go">${go} ${ctx.icon('arrow')}</span></button></li>`;
  }
  return `<li class="lib-row ${r.state === 'notOwned' ? 'dim' : ''}">${inner}</li>`;
}

/** 표지가 없으면 서버에 한 번 묻는다(일주일 캐시, 의왕에만 있는 책 등). 실패해도 조용히. 다시 그려야 하면 true */
async function fillCover(book: BookCandidate, ctx: BookInfoCtx): Promise<boolean> {
  if (!book.isbn13 || book.thumbnail) return false;
  const known = coverSources.get(book.isbn13);
  if (known) {
    book.thumbnail = known.url;
    return true;
  }
  if (!ctx.bookCover) return false;
  try {
    const r = await ctx.bookCover(book.isbn13, book.title);
    if (!r.url) return false;
    coverSources.set(book.isbn13, { url: r.url, source: r.source });
    book.thumbnail = r.url;
    return true;
  } catch {
    return false;
  }
}

/** 소개(·표지)가 없으면 서버에 한 번 묻고(하루 캐시) 다시 그린다. 실패해도 조용히 */
async function fillIntro(book: BookCandidate, ctx: BookInfoCtx, redraw: () => unknown): Promise<void> {
  if (!book.isbn13) return;
  if (await fillCover(book, ctx)) redraw();
  if (book.description) {
    if (!introSources.has(book.isbn13)) introSources.set(book.isbn13, { source: '카카오 책 검색', url: null });
    return;
  }
  if (!ctx.bookIntro) return;
  try {
    const r = await ctx.bookIntro(book.isbn13, book.title);
    if (!r.description) return;
    book.description = r.description;
    introSources.set(book.isbn13, { source: r.source, url: r.url });
    redraw();
  } catch {
    /* 소개는 없어도 된다 */
  }
}

const INTRO_MAX = 500;
function introHtml(book: BookCandidate, a: Availability, esc: BookInfoCtx['esc']): string {
  const src = book.isbn13 ? introSources.get(book.isbn13) : undefined;
  if (!book.description) return `<p class="meta">소개 글이 없어요. <a class="link inline" href="${esc(a.links.anyangSearch)}" target="_blank" rel="noopener">도서관 홈페이지에서 보기</a></p>`;
  const long = book.description.length > INTRO_MAX;
  const body = long ? `${book.description.slice(0, INTRO_MAX).trimEnd()}…` : `${book.description}${/[.…!?」"]$/.test(book.description) ? '' : '…'}`;
  const more = src?.url ? ` <a class="link inline" href="${esc(src.url)}" target="_blank" rel="noopener">${long ? '전체 보기' : '도서관에서 보기'}</a>` : '';
  return `<p class="bi-desc">${esc(body)}</p>${src?.source ? `<p class="meta">출처: ${esc(src.source)}${more}</p>` : ''}`;
}

/** 다른 곳에서 가져온 표지면 출처 한 줄 */
function coverSourceHtml(book: BookCandidate, esc: BookInfoCtx['esc']): string {
  const c = book.isbn13 ? coverSources.get(book.isbn13) : undefined;
  return c?.source && book.thumbnail === c.url ? `<p class="meta bi-cover-src">표지: ${esc(c.source)}</p>` : '';
}

type SheetState = 'loading' | 'ready' | 'error' | 'notFound' | 'similar';
export function sheetHtml(book: BookCandidate, a: Availability | null, state: SheetState, error: string, ctx: BookInfoCtx, similar: BookCandidate[] = [], extra: ExtraBook = book): string {
  const { esc, icon } = ctx;
  const pub = pubLine(book);
  const head = `<div class="bi-head">${coverHtml(book, esc)}<div class="grow">
      <h2>${esc(book.title || '책 정보')}</h2>
      ${book.authors.length ? `<p>${esc(book.authors.join(', '))}</p>` : ''}
      ${pub ? `<p class="meta">${esc(pub)}</p>` : ''}
      ${book.isbn13 ? `<p class="meta num">ISBN ${esc(book.isbn13)}${a && isOtherEdition(a) ? ' <span class="tag">다른 판</span>' : ''}</p>` : ''}${coverSourceHtml(book, esc)}${book.title ? bookInfoExtras.map((f) => f(extra)).join('') : ''}</div></div>`;
  const close = `<div class="sheet-actions one"><button class="btn" data-sheet="close">닫기</button></div>`;
  if (state === 'loading') return `${head}<div class="loading bi-loading" role="status">${mascot('read', 56)}<p>도서관 서가를 살펴보는 중이에요</p></div>${close}`;
  if (state === 'similar')
    return `${head}<p class="note">${SIMILAR_TEXT}</p>
      ${candidateListHtml(similar, esc, 'bi-pick')}
      <div class="sheet-actions"><button class="btn" data-sheet="close">닫기</button><button class="btn" data-bi="search">찾기 화면으로</button></div>`;
  if (state === 'notFound')
    return `${head}<p class="note">이 제목으로 책을 찾지 못했어요. 찾기 화면에서 다른 검색어로 찾아보세요.</p>
      <div class="sheet-actions"><button class="btn" data-sheet="close">닫기</button><button class="btn primary" data-bi="search">찾기 화면으로</button></div>`;
  if (state === 'error' || !a) return `${head}<p class="note error">대출 현황을 못 불러왔어요${error ? ` (${esc(error)})` : ''}. 잠시 뒤 다시 눌러 주세요.</p>${close}`;

  const reading = ctx.readingItemFor(book);
  const actions = bookActions({
    advice: a.advice,
    holdings: a.holdings,
    pickupId: a.pickupId,
    myLibraryIds: ctx.myLibraryIds(),
    today: ctx.today(),
    native: ctx.native,
    reading: reading ? { needBy: reading.needBy ?? null } : null,
  });
  const { rows, hiddenNotOwned } = statusRows(a.holdings, ctx.myLibraryIds(), ctx.today());
  const btn = (x: BookAction, i: number) =>
    `<div class="bi-act"><button class="btn ${x.primary ? 'primary wide' : 'small ghost'}" data-bi-act="${i}">${x.kind === 'addReading' ? icon('plus') : ''}${esc(actionLabel(x, ctx.libName))}${x.kind === 'walkIn' ? ` ${icon('pin')}` : ''}</button>${x.note && !x.primary ? `<small class="meta">${esc(x.note)}</small>` : ''}</div>`;
  // 읽을 목록 책: 큰 버튼(상호대차) 아래 '다른 방법' 한 줄(작은 링크, 좁으면 줄바꿈). 없으면 줄 자체를 안 그림
  const indexed = actions.map((x, i) => ({ x, i }));
  const big = indexed.filter(({ x }) => !x.minor);
  const minor = indexed.filter(({ x }) => x.minor);
  const anyangRows = rows.filter((r) => r.city === 'anyang');
  const uiwangRows = rows.filter((r) => r.city === 'uiwang');
  // 앱에서, 읽을 목록 책이 아니면 대출중·무인예약 줄을 눌러 바로 신청 시트로 (찾기 결과 화면과 같은 규칙)
  const rule = ctx.native && !reading ? loanRule({ holdings: a.holdings, reading: false, today: ctx.today(), pickupId: a.pickupId }) : null;
  const list = (title: string, rs: StatusRow[], empty: string) =>
    `<h3 class="sheet-sub">${title}</h3><ul class="lib-list bi-libs">${rs.map((r) => rowHtml(r, a.pickupId, ctx, rule)).join('') || `<li class="lib-row empty">${empty}</li>`}</ul>`;
  return `${head}
    <p class="summary">${esc(summary(a, !!reading))}</p>
    ${reading ? `<p class="meta">읽을 목록 책${reading.needBy ? ` · 수업 ${md(reading.needBy)}` : ''} · ${esc(reading.via ? readingStatusLine(reading, ctx.today()) : '자동 신청은 상호대차만, 대출중이면 반납예정일 뒤에 다시 확인해요')}</p>` : ''}
    ${big.length ? `<div class="bi-actions">${big.map(({ x, i }) => btn(x, i)).join('')}</div>` : ''}
    ${minor.length ? `<p class="bi-other"><span class="meta">다른 방법</span>${minor.map(({ x, i }) => `<button class="link inline" type="button" data-bi-act="${i}">${esc(minorLabel(x, ctx.libName))}</button>`).join('')}</p>` : ''}
    ${list('안양 도서관', anyangRows, '내 도서관에는 없어요')}
    ${a.uiwangChecked ? list('의왕 도서관', uiwangRows, '의왕 도서관에도 없어요') : '<p class="meta">의왕은 안양에서 못 빌릴 때만 찾아봐요</p>'}
    ${hiddenNotOwned ? `<p class="meta">내 도서관이 아닌 미소장 ${hiddenNotOwned}곳은 뺐어요</p>` : ''}
    ${rows.some((r) => r.due) ? '<p class="meta">반납예정일은 늦어지거나 빨라질 수 있어요</p>' : ''}
    <h3 class="sheet-sub">책 소개</h3>
    ${introHtml(book, a, esc)}
    <div class="sheet-actions ${ctx.openFull ? '' : 'one'}"><button class="btn" data-sheet="close">닫기</button>${ctx.openFull ? '<button class="btn" data-bi="full">찾기 화면에서 크게</button>' : ''}</div>`;
}

/** 고를 후보 카드 (표지·제목·저자·출판사). 여러 권 넣기·퍼플 후보와 같은 .bcand */
export function candidateListHtml(list: BookCandidate[], esc: BookInfoCtx['esc'], attr: string): string {
  return `<ul class="bcands">${list
    .map(
      (c, i) => `<li><button type="button" class="bcand" data-${attr}="${i}">${bookCover(c.thumbnail, esc, 'md', { ref: c })}<span><b>${esc(c.title)}</b>${c.authors.length ? `<small>${esc(c.authors.join(', '))}</small>` : ''}${pubLine(c) ? `<small>${esc(pubLine(c))}</small>` : ''}</span></button></li>`,
    )
    .join('')}</ul>`;
}

/** 한 줄 요약. 읽을 목록 책은 예약하지 않으니 '예약하세요' 대신 */
function summary(a: Availability, reading: boolean): string {
  const adv = a.advice;
  if (reading && (adv.kind === 'reserveAtPickup' || adv.kind === 'reserveOrWatch'))
    return `안양에서 지금 빌릴 수 있는 곳이 없어요${adv.expectedDate ? `. 반납예정일 ${md(adv.expectedDate)}` : ''}`;
  return adv.message;
}

function bind(d: HTMLElement, book: BookCandidate, a: Availability, ctx: BookInfoCtx): void {
  const reading = ctx.readingItemFor(book);
  const actions = bookActions({
    advice: a.advice,
    holdings: a.holdings,
    pickupId: a.pickupId,
    myLibraryIds: ctx.myLibraryIds(),
    today: ctx.today(),
    native: ctx.native,
    reading: reading ? { needBy: reading.needBy ?? null } : null,
  });
  d.querySelectorAll<HTMLElement>('[data-bi-act]').forEach((el) => {
    el.onclick = () => {
      const act = actions[Number(el.dataset.biAct)];
      if (!act) return;
      const hook = bookInfoHooks[act.kind];
      if (hook && hook({ book, availability: a, libraryId: act.libraryId }) === true) return;
      ctx.run(act, book, a);
    };
  });
  d.querySelectorAll<HTMLElement>('[data-bi-row]').forEach((el) => {
    el.onclick = () => {
      const act: BookAction = { kind: el.dataset.biRow as BookActionKind, libraryId: el.dataset.lib ?? null, primary: false, note: null, minor: false };
      const hook = bookInfoHooks[act.kind];
      if (hook && hook({ book, availability: a, libraryId: act.libraryId }) === true) return;
      ctx.run(act, book, a);
    };
  });
  const full = d.querySelector<HTMLElement>('[data-bi="full"]');
  if (full && ctx.openFull) full.onclick = () => ctx.openFull!(book, a);
}
