// 학원 탭(MSC·퍼플) 공용 화면 조각: 탭 안 맨 위 도구 줄과 책 카드.
// 두 탭이 같은 자리·순서·모양: [가져오기 / 지금 확인하기] · [텍스트로 보기] · [인쇄]
// 책 카드는 표지·제목·저자·칩 + 아래 내용(퍼플: 소장 배지, MSC: 받는 곳). 칩 종류만 다르다.
import { bookCover, bookInfoData, bookTitleBtn, type BookRowRef } from './book-row.ts';

type Esc = (s: unknown) => string;

const svg = (d: string) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const ICON_TEXT = svg('M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7');
const ICON_PRINT = svg('M7 9V3h10v6M7 17H4v-7a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v7h-3M7 14h10v7H7z');
const ICON_REFRESH = svg('M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6');

export interface ToolRow {
  /** data-* 속성 이름 (퍼플 data-pp, MSC data-ac) */
  attr: string;
  /** 첫 버튼: 가져오기 / 지금 확인하기 */
  main: { action: string; label: string; busyLabel: string; busy: boolean };
  /** 이번에 보여 줄 책이 없으면 텍스트·인쇄를 막는다 */
  empty: boolean;
}

export function toolRowHtml(t: ToolRow): string {
  const dis = t.empty ? 'disabled' : '';
  return `<div class="tab-tools" role="group" aria-label="도구">
    <button type="button" class="btn small primary" data-${t.attr}="${t.main.action}" ${t.main.busy ? 'disabled' : ''}>${ICON_REFRESH}<span>${t.main.busy ? t.main.busyLabel : t.main.label}</span></button>
    <button type="button" class="btn small" data-${t.attr}="text" ${dis}>${ICON_TEXT}<span>텍스트로 보기</span></button>
    <button type="button" class="btn small" data-${t.attr}="print" ${dis}>${ICON_PRINT}<span>인쇄</span></button>
  </div>`;
}

/** 책 카드 한 장 (li.pbook). 표지·제목은 책 한 줄 공용(book-row.ts) 그대로: ref 가 있으면 누르면 책 정보. chips 는 [글, 꾸밈 class] 쌍 */
export function bookCardHtml(c: { cover: string | null | undefined; title: string; author: string | null; chips: Array<[string, string?]>; body?: string; ref?: BookRowRef }, esc: Esc): string {
  const cover = bookCover(c.cover, esc, 'lg');
  return `<li class="pbook">
    ${c.ref ? `<span class="pbook-cover" ${bookInfoData(c.ref, esc)}>${cover}</span>` : `<span class="pbook-cover">${cover}</span>`}
    <div class="pbook-text">
      ${c.ref ? bookTitleBtn(c.ref, esc, { cls: 'btitle', label: esc(c.title) }) : `<b class="btitle">${esc(c.title)}</b>`}
      ${c.author ? `<small class="bmeta">${esc(c.author)}</small>` : ''}
      <span class="bbadges">${c.chips.map(([x, cls]) => `<span class="tag${cls ? ` ${cls}` : ''}">${esc(x)}</span>`).join('')}</span>
      ${c.body ?? ''}
    </div>
  </li>`;
}
