import { emptyShelf } from './shelf.ts';
import { avatar } from './avatar.ts';
// 모바일 회원증 모아보기 (APK). 목록: 도서관(회원증 쓰는 곳) > 계정. 계정을 누르면 가운데 팝업에서 그때 불러와 바코드를 그린다.
// - 회원번호는 저장하지 않는다: 열 때마다 그 계정 세션(풀렸으면 자동 로그인)으로 '나의정보'를 읽고, 팝업을 닫으면 화면에서 지운다
// - 팝업이 떠 있는 동안 이 앱 화면 밝기 최대(CardScreen 플러그인), '가로로 보기'는 가로 고정 → 닫거나 다시 누르면 세로·잠금 해제
// - 웹(미리보기)은 회전 대신 바코드를 90도 돌려 화면을 채운다
import { registerPlugin } from '@capacitor/core';
import type { LibraryAccount } from '../../src/core/account.ts';
import { barcodeSvg, canEncode, type Symbology } from '../../src/core/barcode.ts';
import { groupNumber } from '../../src/sources/membercard.ts';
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

const siteOfAcc = (a: LibraryAccount) => (a.site === 'uiwang' ? 'uiwang' : 'anyang');

interface CardScreenPlugin {
  bright(o: { on: boolean }): Promise<void>;
  landscape(o: { on: boolean }): Promise<void>;
}
const CardScreen = registerPlugin<CardScreenPlugin>('CardScreen');

/** 묶음별 계정 (계정이 있는 묶음만) */
export function cardGroups(accounts: LibraryAccount[]) {
  return CARD_GROUPS.map((g) => ({ ...g, accounts: accounts.filter((a) => siteOfAcc(a) === g.site) })).filter((g) => g.accounts.length);
}

export function openMemberCards(ctx: CardCtx) {
  const { esc, icon } = ctx;
  const groups = cardGroups(ctx.accounts());
  const body = groups.length
    ? groups
        .map(
          (g) => `<details class="mcard-group" open>
        <summary><b>${esc(g.name)}</b><span class="meta">${esc(g.note)}</span></summary>
        <ul class="mcard-list">${g.accounts
          .map((a) => `<li><button class="mcard-row" type="button" data-card="${esc(a.id)}">${avatar(a.id,a.nickname,48)}<b>${esc(a.nickname)}</b><span class="meta">${icon('card')} 회원증 보기</span>${icon('chevron')}</button></li>`)
          .join('')}</ul>
      </details>`,
        )
        .join('')
    : emptyShelf('내 서재에서 도서관 계정을 추가해 주세요');
  ctx.openSheet(`<div class="sheet-head"><h2>모바일 회원증</h2></div>
    <p class="meta">누르면 그때 도서관 홈페이지에서 회원번호를 읽어 바코드를 보여 줘요. 이 폰에 저장하지 않아요.</p>
    ${body}
    <div class="sheet-actions one"><button class="btn" type="button" data-sheet="close">닫기</button></div>`);
  const sheet = document.getElementById('sheet')!;
  sheet.querySelectorAll<HTMLElement>('[data-card]').forEach((b) => {
    b.onclick = () => {
      const acc = ctx.accounts().find((a) => a.id === b.dataset.card);
      if (acc) void openCard(ctx, acc);
    };
  });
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
  const head = `<div class="mcard-head"><h2 id="mcard-title" tabindex="-1">${avatar(acc.id,acc.nickname,48)}${esc(acc.nickname)}</h2><span class="meta">${esc(groupName(acc))}</span></div>`;
  const frame = (inner: string, actions: string) => `<div class="sheet-body">${head}${inner}</div><div class="sheet-actions mcard-actions">${actions}</div>`;
  const closeBtn = '<button class="btn" type="button" data-mc="close">닫기</button>';
  const wire = () => {
    d.querySelector<HTMLElement>('[data-mc="close"]')?.addEventListener('click', () => d.close());
    d.querySelector<HTMLElement>('[data-mc="retry"]')?.addEventListener('click', () => void openCard(ctx, acc));
    d.querySelector<HTMLElement>('[data-mc="site"]')?.addEventListener('click', () => {
      d.close();
      void ctx.openSite(acc);
    });
  };
  d.classList.remove('land');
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
