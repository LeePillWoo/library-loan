// 학원 탭(MSC·퍼플) 공용 화면 조각. 새 버튼은 기존 작은 보조 모양(.link·작은 아이콘 버튼)을 쓴다:
// - 탭 바로 아래 오른쪽: [텍스트로 보기] · [인쇄] (아이콘 + 짧은 글자, 채움 없음)
// - 가져오기·지금 확인하기: 계정·학생 줄의 '가져옴/확인 시각' 옆 작은 새로고침 아이콘 (도는 동안 회전, 끝나면 '방금')
// 책 카드는 표지·제목·저자·칩 + 아래 내용(퍼플: 소장 배지, MSC: 받는 곳). 칩 종류만 다르다.
import { bookCover, bookInfoData, bookTitleBtn, type BookRowRef } from './book-row.ts';

type Esc = (s: unknown) => string;

const svg = (d: string) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const ICON_TEXT = svg('M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7');
const ICON_PRINT = svg('M7 9V3h10v6M7 17H4v-7a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v7h-3M7 14h10v7H7z');
const ICON_REFRESH = svg('M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6');

/** 탭 바로 아래 오른쪽 작은 도구: [텍스트로 보기] · [인쇄]. attr 는 data-* 이름 (퍼플 pp, MSC ac) */
export function toolRowHtml(t: { attr: string; empty: boolean }): string {
  const dis = t.empty ? 'disabled' : '';
  return `<div class="tab-tools" role="group" aria-label="이번 목록">
    <button type="button" class="link" data-${t.attr}="text" ${dis}>${ICON_TEXT}텍스트로 보기</button>
    <button type="button" class="link" data-${t.attr}="print" ${dis}>${ICON_PRINT}인쇄</button>
  </div>`;
}

/** 1분 안이면 '방금' */
export const justNow = (iso: string | null | undefined, now = Date.now()) => !!iso && now - new Date(iso).getTime() < 60_000;

/** '가져옴 12. 20. 오전 9:00' 옆 작은 새로고침 아이콘 (누르는 자리는 44px, 도는 동안 회전) */
export function refreshBtnHtml(o: { attr: string; action: string; id: string; busy: boolean; label: string }): string {
  return `<button type="button" class="refresh-btn${o.busy ? ' spinning' : ''}" data-${o.attr}="${o.action}" data-id="${o.id}" ${o.busy ? 'disabled aria-busy="true"' : ''} aria-label="${o.label}" title="${o.label}">${ICON_REFRESH}</button>`;
}

/** 책 카드 한 장 (li.pbook). 표지·제목은 책 한 줄 공용(book-row.ts) 그대로: ref 가 있으면 누르면 책 정보. chips 는 [글, 꾸밈 class] 쌍 */
export function bookCardHtml(c: { cover: string | null | undefined; title: string; author: string | null; chips: Array<[string, string?]>; body?: string; ref?: BookRowRef }, esc: Esc): string {
  const cover = bookCover(c.cover ?? c.ref?.cover, esc, 'lg', { ref: c.ref ?? { title: c.title, authors: c.author ? [c.author] : [] } });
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
