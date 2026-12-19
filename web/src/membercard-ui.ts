import { emptyShelf } from './shelf.ts';
import { avatar, personGroups } from './avatar.ts';
import { LocalStorageStore } from './storage.ts';
import { dragSort } from './drag-sort.ts';
// 모바일 회원증 모아보기 (APK). 고르는 화면: 도서관(회원증 쓰는 곳) → 그 도서관의 사람 → 가운데 팝업에서 그때 불러와 바코드를 그린다.
// - 계정이 하나뿐인 도서관은 펼치지 않고 그 계정 줄을 바로 보여 준다. 마지막에 연 도서관·사람엔 작은 '최근' 표시만(자동으로 열지 않음)
// - 도서관·사람 순서는 길게 눌러 끌어 옮긴다(drag-sort.ts). 이 화면에만 쓰는 순서(도서관 탭 즐겨찾기와 별개)
// - 앱 아이콘 길게 누르기 → '회원증'(shortcuts.xml, libraryloan://card) → 이 고르는 화면
// - 팝업 위쪽: 같은 도서관의 다른 사람 아바타, 같은 사람으로 연결된 다른 도서관 계정이면 안양·의왕 탭
// - 회원번호는 저장하지 않는다: 열 때마다 그 계정 세션(풀렸으면 자동 로그인)으로 '나의정보'를 읽고, 팝업을 닫으면 화면에서 지운다
// - 팝업이 떠 있는 동안 이 앱 화면 밝기 최대(CardScreen 플러그인), '가로로 보기'는 가로 고정 → 닫거나 다시 누르면 세로·잠금 해제
// - 웹(미리보기)은 회전 대신 바코드를 90도 돌려 화면을 채운다
import { registerPlugin } from '@capacitor/core';
import type { LibraryAccount } from '../../src/core/account.ts';
import { barcodeSvg, canEncode, type Symbology } from '../../src/core/barcode.ts';
import { groupNumber } from '../../src/sources/membercard.ts';
import { applyOrder, cardSite, isCardLink, samePerson, type CardOrder, type CardSite } from '../../src/core/cardpick.ts';
import { showDialog } from './dialog.ts';

export type CardLoad = { ok: true; number: string } | { ok: false; reason: 'notFound' | 'login' | 'offline' | 'error'; message?: string };

export interface CardCtx {
  accounts: () => LibraryAccount[];
  esc: (s: unknown) => string;
  openSheet: (html: string, opts?: { center?: boolean }) => void;
  native: boolean;
  /** 이 계정의 회원증 번호를 지금 읽는다 (저장 안 함) */
  load: (acc: LibraryAccount) => Promise<CardLoad>;
  /** 번호를 못 찾았을 때 홈페이지 나의정보를 앱 안에서 */
  openSite: (acc: LibraryAccount) => Promise<void>;
  symbology: (accountId: string) => Symbology;
  setSymbology: (accountId: string, k: Symbology) => void;
  icon: (name: string) => string;
}

/** 회원증을 같이 쓰는 묶음: 안양은 통합회원 하나로 안양시 공공도서관 어디서나, 의왕은 의왕시 도서관 회원 */
export const CARD_GROUPS = [
  { site: 'anyang', name: '안양시 도서관', note: '안양시 공공도서관 어디서나 같은 회원증' },
  { site: 'uiwang', name: '의왕시 도서관', note: '의왕시 도서관 어디서나 같은 회원증' },
] as const;

const siteOfAcc = cardSite;
const SITE_SHORT = { anyang: '안양', uiwang: '의왕' } as const;

// 이 폰에만: 마지막에 연 계정 id('최근' 표시), 끌어 정한 순서. 회원번호는 저장하지 않는다
const store = new LocalStorageStore();
const LAST = 'card-last';
const ORDER = 'card-order';
const lastCardId = () => store.get<string>(LAST);
const cardOrder = () => store.get<CardOrder>(ORDER) ?? {};

interface CardScreenPlugin {
  bright(o: { on: boolean }): Promise<void>;
  landscape(o: { on: boolean }): Promise<void>;
}
const CardScreen = registerPlugin<CardScreenPlugin>('CardScreen');

/** 묶음별 계정 (계정이 있는 묶음만), 사용자가 정한 순서로 */
export function cardGroups(accounts: LibraryAccount[], order: CardOrder = {}) {
  const groups = CARD_GROUPS.map((g) => ({ ...g, accounts: applyOrder(accounts.filter((a) => siteOfAcc(a) === g.site), (a) => a.id, order.people?.[g.site]) })).filter(
    (g) => g.accounts.length,
  );
  return applyOrder(groups, (g) => g.site, order.sites);
}

/** 앱 바로가기로 열렸을 때 (libraryloan://card) → 고르는 화면. 회원증 링크가 아니면 false */
export function openCardLink(ctx: CardCtx, href: string): boolean {
  if (!isCardLink(href)) return false;
  openMemberCards(ctx);
  return true;
}

const recentTag = '<small class="mcard-recent">최근</small>';

function rowHtml(ctx: CardCtx, a: LibraryAccount, sortable: boolean) {
  const { esc, icon } = ctx;
  return `<li${sortable ? ` data-sort-id="${esc(a.id)}"` : ''}><button class="mcard-row" type="button" data-card="${esc(a.id)}">${avatar(a.id, a.nickname, 48)}<b>${esc(a.nickname)}${a.id === lastCardId() ? ` ${recentTag}` : ''}</b><span class="meta">${icon('card')} 회원증 보기</span>${icon('chevron')}</button></li>`;
}

/** 회원증 고르는 화면: 도서관 → 사람. 계정 하나뿐인 도서관은 그 계정 줄을 바로 */
export function openMemberCards(ctx: CardCtx) {
  const { esc, icon } = ctx;
  const groups = cardGroups(ctx.accounts(), cardOrder());
  const last = lastCardId();
  const libHead = (g: (typeof groups)[number]) =>
    `<span class="mcard-ic" aria-hidden="true">${icon('building')}</span><span class="mcard-lib-name"><b>${esc(g.name)}</b>${g.accounts.some((a) => a.id === last) ? ` ${recentTag}` : ''}<span class="meta">${g.accounts.length > 1 ? `${g.accounts.length}명 · ` : ''}${esc(g.note)}</span></span>`;
  const body = groups.length
    ? `<div class="mcard-libs">${groups
        .map((g) =>
          g.accounts.length === 1
            ? `<section class="mcard-lib one" data-sort-id="${g.site}"><div class="mcard-lib-head">${libHead(g)}</div><ul class="mcard-list">${rowHtml(ctx, g.accounts[0]!, false)}</ul></section>`
            : `<details class="mcard-lib" data-sort-id="${g.site}"${groups.length === 1 ? ' open' : ''}><summary class="mcard-lib-head">${libHead(g)}</summary><ul class="mcard-list" data-sort-list="${g.site}">${g.accounts.map((a) => rowHtml(ctx, a, true)).join('')}</ul></details>`,
        )
        .join('')}</div>`
    : emptyShelf('내 서재에서 도서관 계정을 추가해 주세요');
  ctx.openSheet(`<div class="sheet-head"><h2>모바일 회원증</h2></div>
    <p class="meta">도서관과 사람을 고르면 그때 홈페이지에서 회원번호를 읽어 바코드를 보여 줘요. 이 폰에 저장하지 않아요.${groups.length > 1 || groups.some((g) => g.accounts.length > 1) ? ' 길게 눌러 끌면 순서를 바꿀 수 있어요.' : ''}</p>
    ${body}
    <div class="sheet-actions one"><button class="btn" type="button" data-sheet="close">닫기</button></div>`);
  const sheet = document.getElementById('sheet')!;
  sheet.querySelectorAll<HTMLElement>('[data-card]').forEach((b) => {
    b.onclick = () => {
      const acc = ctx.accounts().find((a) => a.id === b.dataset.card);
      if (acc) void openCard(ctx, acc);
    };
  });
  // 끌어 옮기기: 화면은 그 자리에서 바꾸고(펼친 상태 그대로) 순서만 저장
  const place = (box: HTMLElement, ids: string[]) => {
    for (const id of ids) {
      const el = Array.from(box.children).find((c) => (c as HTMLElement).dataset.sortId === id);
      if (el) box.append(el);
    }
  };
  const libs = sheet.querySelector<HTMLElement>('.mcard-libs');
  if (libs)
    dragSort(libs, {
      onOrder: (ids) => {
        place(libs, ids);
        store.set(ORDER, { ...cardOrder(), sites: ids as CardSite[] });
      },
    });
  sheet.querySelectorAll<HTMLElement>('[data-sort-list]').forEach((ul) =>
    dragSort(ul, {
      onOrder: (ids) => {
        place(ul, ids);
        const o = cardOrder();
        store.set(ORDER, { ...o, people: { ...o.people, [ul.dataset.sortList as CardSite]: ids } });
      },
    }),
  );
}

/** 팝업 위쪽: 같은 도서관의 다른 사람 아바타(누르면 그 사람 회원증) + 같은 사람의 다른 도서관 계정이면 안양·의왕 탭 */
function switcherHtml(ctx: CardCtx, acc: LibraryAccount) {
  const { esc } = ctx;
  const all = ctx.accounts();
  const here = cardGroups(all, cardOrder()).find((g) => g.site === siteOfAcc(acc))?.accounts ?? [acc];
  const faces =
    here.length > 1
      ? `<div class="mcard-who" role="group" aria-label="다른 사람 회원증">${here
          .map((a) => {
            const on = a.id === acc.id;
            return `<button type="button" class="mcard-face ${on ? 'on' : ''}" data-mc-acc="${esc(a.id)}" aria-pressed="${on}" aria-label="${esc(a.nickname)} 회원증">${avatar(a.id, a.nickname, 32)}<span>${esc(a.nickname)}</span></button>`;
          })
          .join('')}</div>`
      : '';
  const mine = samePerson(all, personGroups(), acc.id);
  const tabs =
    mine.length > 1
      ? `<div class="seg inner mcard-tabs" role="tablist" aria-label="${esc(acc.nickname)} 도서관">${mine
          .map((a) => `<button role="tab" type="button" data-mc-acc="${esc(a.id)}" class="${a.id === acc.id ? 'on' : ''}" aria-selected="${a.id === acc.id}">${SITE_SHORT[siteOfAcc(a)]}${mine.filter((b) => siteOfAcc(b) === siteOfAcc(a)).length > 1 ? ` · ${esc(a.nickname)}` : ''}</button>`)
          .join('')}</div>`
      : '';
  return faces + tabs;
}

// ---------- 회원증 팝업 ----------
let seq = 0;
let landscapeOn = false;

function cardDialog(): HTMLDialogElement {
  let d = document.getElementById('mcard') as HTMLDialogElement | null;
  if (!d) {
    d = document.createElement('dialog');
    d.id = 'mcard';
    d.className = 'sheet center mcard';
    d.setAttribute('aria-labelledby', 'mcard-title');
    document.body.append(d);
    d.addEventListener('close', () => {
      seq++; // 늦게 온 결과는 버린다
      d!.innerHTML = ''; // 번호·바코드를 화면(메모리)에서 지운다
      d!.classList.remove('land');
      if (landscapeOn) void setLandscape(false);
      void CardScreen.bright({ on: false }).catch(() => undefined);
    });
  }
  return d;
}

export const cardOpen = () => (document.getElementById('mcard') as HTMLDialogElement | null)?.open ?? false;
export function closeCard() {
  const d = document.getElementById('mcard') as HTMLDialogElement | null;
  if (d?.open) d.close();
}

async function setLandscape(on: boolean) {
  landscapeOn = on;
  await CardScreen.landscape({ on }).catch(() => undefined);
}

function groupName(acc: LibraryAccount) {
  return CARD_GROUPS.find((g) => g.site === siteOfAcc(acc))!.name;
}

export async function openCard(ctx: CardCtx, acc: LibraryAccount) {
  const { esc } = ctx;
  const d = cardDialog();
  const my = ++seq;
  store.set(LAST, acc.id);
  const head = `${switcherHtml(ctx, acc)}<div class="mcard-head"><h2 id="mcard-title" tabindex="-1">${avatar(acc.id,acc.nickname,48)}${esc(acc.nickname)}</h2><span class="meta">${esc(groupName(acc))}</span></div>`;
  const frame = (inner: string, actions: string) => `<div class="sheet-body">${head}${inner}</div><div class="sheet-actions mcard-actions">${actions}</div>`;
  const closeBtn = '<button class="btn" type="button" data-mc="close">닫기</button>';
  const wire = () => {
    d.querySelector<HTMLElement>('[data-mc="close"]')?.addEventListener('click', () => d.close());
    d.querySelector<HTMLElement>('[data-mc="retry"]')?.addEventListener('click', () => void openCard(ctx, acc));
    d.querySelectorAll<HTMLElement>('[data-mc-acc]').forEach((b) =>
      b.addEventListener('click', () => {
        const next = ctx.accounts().find((a) => a.id === b.dataset.mcAcc);
        if (next && next.id !== acc.id) void openCard(ctx, next);
      }),
    );

    d.querySelector<HTMLElement>('[data-mc="site"]')?.addEventListener('click', () => {
      d.close();
      void ctx.openSite(acc);
    });
  };
  d.classList.remove('land');
  if (landscapeOn) void setLandscape(false);
  d.innerHTML = frame(`<div class="mcard-loading" role="status"><span class="spinner" aria-hidden="true"></span><p>회원증을 불러오는 중이에요</p></div>`, closeBtn);
  wire();
  if (!d.open) showDialog(d);
  d.querySelector<HTMLElement>('#mcard-title')?.focus({ preventScroll: true });
  void CardScreen.bright({ on: true }).catch(() => undefined);

  let r: CardLoad;
  try {
    r = await ctx.load(acc);
  } catch (e) {
    r = { ok: false, reason: 'error', message: (e as Error)?.message };
  }
  if (my !== seq || !d.open) return;

  if (!r.ok) {
    const why =
      r.reason === 'offline'
        ? '인터넷 연결을 확인해 주세요.'
        : r.reason === 'login'
          ? `로그인이 안 돼요. ${r.message ?? ''}`
          : r.reason === 'notFound'
            ? '나의정보 화면에서 회원번호를 못 찾았어요. 홈페이지에서 직접 확인해 주세요.'
            : (r.message ?? '잠시 뒤 다시 해 주세요.');
    d.innerHTML = frame(
      `<div class="mcard-fail"><b>지금 불러올 수 없어요</b><p class="meta">${esc(why)}</p></div>`,
      `${closeBtn}${r.reason === 'notFound' && ctx.native ? '<button class="btn" type="button" data-mc="site">홈페이지 나의정보</button>' : ''}<button class="btn primary" type="button" data-mc="retry">다시 시도</button>`,
    );
    d.querySelector('.mcard-actions')?.classList.toggle('three', r.reason === 'notFound' && ctx.native);
    wire();
    return;
  }

  const number = r.number;
  const draw = () => {
    let kind = ctx.symbology(acc.id);
    if (!canEncode(number, kind)) kind = 'code128';
    const svg = barcodeSvg(number, kind, { height: 60, label: `${acc.nickname} 회원증 바코드` }) ?? '';
    const alt: Symbology = kind === 'code128' ? 'code39' : 'code128';
    const canAlt = canEncode(number, alt);
    d.innerHTML = frame(
      `<div class="mcard-code">${svg}</div>
      <p class="mcard-no" aria-label="회원번호">${esc(groupNumber(number))}</p>
      <p class="meta mcard-tip">대출대 스캐너에 바코드를 대 주세요</p>
      ${canAlt ? `<p class="mcard-tip"><button class="link inline" type="button" data-mc="kind">안 읽히면 ${alt === 'code39' ? 'CODE39' : 'CODE128'} 방식으로 바꾸기</button></p>` : ''}`,
      `${closeBtn}<button class="btn primary" type="button" data-mc="land" aria-pressed="${d.classList.contains('land')}">${d.classList.contains('land') ? '세로로 보기' : '가로로 보기'}</button>`,
    );
    wire();
    d.querySelector<HTMLElement>('[data-mc="kind"]')?.addEventListener('click', () => {
      ctx.setSymbology(acc.id, alt);
      draw();
    });
    d.querySelector<HTMLElement>('[data-mc="land"]')?.addEventListener('click', () => {
      const on = !d.classList.contains('land');
      d.classList.toggle('land', on);
      // 앱: 화면을 가로로 고정. 웹: 회전 대신 CSS 로 바코드를 90도 돌린다(.mcard.land.web)
      d.classList.toggle('web', !ctx.native);
      if (ctx.native) void setLandscape(on);
      draw();
    });
  };
  draw();
}
