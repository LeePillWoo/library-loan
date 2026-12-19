// 직접 빌리러 가기 시트: 대출가능한 도서관을 지금 열린 곳부터, 운영 시간·청구기호·길찾기(지도 앱)·전화·도서관 정보.
// 찾기 결과(하단 버튼·도서관 목록 아래)와 책 정보 팝업에서 연다. 판단은 src/core/walkin.ts walkInOptions.
import { mapLink, type LibInfoDoc } from '../../src/core/libinfo.ts';
import type { WalkInOption } from '../../src/core/walkin.ts';
import type { Library } from '../../src/core/types.ts';
import { statusChip } from './libinfo-ui.ts';
import { bookRow, type BookRowRef } from './book-row.ts';

type Esc = (s: unknown) => string;
type Icon = (name: string, cls?: string) => string;

export interface WalkInSheetOpts {
  esc: Esc;
  icon: Icon;
  native: boolean;
  lib: (id: string) => Library | undefined;
  doc: LibInfoDoc | null;
}

const telHref = (tel: string) => `tel:${tel.split(/[,~]/)[0]!.trim()}`;

export function walkInSheetHtml(book: BookRowRef | string, options: WalkInOption[], o: WalkInSheetOpts): string {
  const { esc, icon } = o;
  const ref = typeof book === 'string' ? { title: book } : book;
  // 맨 위 책 한 줄: 표지(없으면 콩이)·제목, 누르면 책 정보
  const head = (line: string) => (ref.title ? bookRow(ref, esc, { tag: 'div', cls: 'walk-book', sub: `<small class="meta">${line}</small>` }) : `<p class="meta walk-book">${line}</p>`);
  if (!options.length) {
    return `<h2>직접 빌리러 가기</h2>${head('지금 대출가능한 곳 없음')}
      <p class="note">지금 대출가능한 도서관이 없어요. 반납되면 다시 확인해 보세요.</p>
      <div class="sheet-actions one"><button class="btn" data-sheet="close">닫기</button></div>`;
  }
  const cards = options.map((w, i) => {
    const l = o.lib(w.libraryId);
    const map = l ? mapLink(l, o.doc?.libs[l.id], o.native) : null;
    return `<li class="walk-card ${i === 0 ? 'first' : ''}">
      <div class="walk-head"><b>${esc(w.name)}</b>${statusChip(w.status, esc)}${w.availableCopies && w.availableCopies > 1 ? `<span class="meta num">${w.availableCopies}권</span>` : ''}</div>
      <p class="walk-when">${esc(w.when)}</p>
      ${w.callNos.length ? `<p class="walk-call"><span>청구기호</span> <b class="num">${w.callNos.slice(0, 2).map(esc).join(' · ')}</b></p>` : ''}
      ${w.note ? `<p class="meta">의왕 · ${esc(w.note)}</p>` : ''}
      <div class="walk-actions">
        ${map ? `<a class="btn ${i === 0 ? 'primary' : ''} small" href="${esc(map)}">${icon('pin')}길찾기</a>` : ''}
        ${l?.tel ? `<a class="btn small" href="${esc(telHref(l.tel))}">${icon('phone')}전화</a>` : ''}
        <button class="btn small ghost" data-walk-info="${esc(w.libraryId)}">도서관 정보</button>
      </div>
    </li>`;
  });
  return `<h2>직접 빌리러 가기</h2>
    ${head(`대출가능 ${options.length}곳, 지금 열린 곳부터`)}
    <ul class="walk-list">${cards.join('')}</ul>
    ${options.some((w) => w.city === 'uiwang') ? '<p class="meta">의왕 도서관은 책이음 회원이면 안양 회원증으로 빌릴 수 있어요 (처음 한 번 의왕 도서관에서 등록).</p>' : ''}
    <p class="meta">가서 바로 빌릴 수 있어요. 그사이 다른 사람이 빌려 갈 수 있으니 급하면 전화로 확인하세요.</p>
    <div class="sheet-actions one"><button class="btn" data-sheet="close">닫기</button></div>`;
}
