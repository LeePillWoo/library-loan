// 책 카드 인쇄 (퍼플·MSC 공용). 학원노트(academy-note)의 인쇄 방식 그대로:
// - 화면에선 숨긴 .print-sheet 를 body 에 만들고, @media print 가 앱 화면을 빼고 그것만 A4 에 찍는다 (web/public/print-books.css)
// - 브라우저: window.print() → 인쇄 창(미리보기·네트워크 프린터·PDF로 저장)
// - APK: 안드로이드 WebView 는 window.print() 가 동작하지 않아 Print 플러그인(PrintPlugin.java)이 안드로이드 인쇄 서비스를 연다
//   (인쇄 서비스 화면이 미리보기·용지·PDF 저장을 보여 준다)
// 값은 src/core/print-books.ts (퍼플)·msc-view.ts (MSC). 개인 정보는 그쪽에서 이미 뺐다.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { chunkRows, type PrintCard, type PrintDoc } from '../../src/core/print-books.ts';

interface PrintPlugin {
  print(options: { name: string; landscape?: boolean }): Promise<void>;
}
const Print = registerPlugin<PrintPlugin>('Print');

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const MARK: Record<string, string> = { ok: '●', busy: '◐', no: '×' };
/** 한 줄에 두 권 (A4 세로에서 표지·도서관 이름이 안 눌리게) */
const PER_ROW = 2;

function cardHtml(c: PrintCard): string {
  const cover = c.cover
    ? `<img class="pb-cover" src="${esc(c.cover)}" alt="" referrerpolicy="no-referrer" />`
    : '<span class="pb-cover blank">표지 없음</span>';
  return `<article class="pb-card">
    ${cover}
    <div class="pb-body">
      <b class="pb-title">${esc(c.title)}</b>
      ${c.author ? `<span class="pb-author">${esc(c.author)}</span>` : ''}
      ${c.chips.length ? `<span class="pb-chips">${c.chips.map((x) => `<span>${esc(x)}</span>`).join('')}</span>` : ''}
      ${
        c.lines.length
          ? `<ul class="pb-lines">${c.lines
              .map((l) => `<li>${l.tone ? `<i class="pb-mark ${l.tone}" aria-hidden="true">${MARK[l.tone]}</i>` : ''}<span class="pb-name">${esc(l.name)}</span>${l.text ? ` <span class="pb-text">${esc(l.text)}</span>` : ''}</li>`)
              .join('')}${c.more ? `<li class="pb-more">외 ${c.more}곳</li>` : ''}</ul>`
          : ''
      }
      ${c.note ? `<span class="pb-note">${esc(c.note)}</span>` : ''}
    </div>
  </article>`;
}

/** 인쇄용 마크업 (테스트·미리보기에서도 씀) */
export function printDocHtml(doc: PrintDoc): string {
  const hasTone = doc.groups.some((g) => g.cards.some((c) => c.lines.some((l) => l.tone)));
  return `<header class="pb-head">
      <h1>${esc(doc.title)}</h1>
      <p>${esc(doc.subtitle)}</p>
      ${hasTone ? '<p class="pb-legend"><i>●</i> 대출가능 <i>◐</i> 대출중 <i>×</i> 대출불가</p>' : ''}
    </header>
    ${doc.groups
      .map(
        (g) => `<section class="pb-group">
      ${g.label ? `<h2>${esc(g.label)}</h2>` : ''}
      ${chunkRows(g.cards, PER_ROW).map((row) => `<div class="pb-row">${row.map(cardHtml).join('')}</div>`).join('')}
      ${(g.notes ?? []).map((n) => `<p class="pb-gap">${esc(n)}</p>`).join('')}
    </section>`,
      )
      .join('')}
    <footer class="pb-foot">콩이의 도서관</footer>`;
}

/** 표지를 다 받을 때까지(최대 4초) 기다린다. 못 받은 표지는 '표지 없음' 상자로 */
function waitImages(root: HTMLElement, ms = 4000): Promise<void> {
  const imgs = [...root.querySelectorAll<HTMLImageElement>('img.pb-cover')];
  const one = (img: HTMLImageElement) =>
    new Promise<void>((resolve) => {
      const fail = () => {
        const s = document.createElement('span');
        s.className = 'pb-cover blank';
        s.textContent = '표지 없음';
        img.replaceWith(s);
        resolve();
      };
      if (img.complete) return img.naturalWidth ? resolve() : fail();
      img.addEventListener('load', () => resolve(), { once: true });
      img.addEventListener('error', fail, { once: true });
    });
  return Promise.race([Promise.all(imgs.map(one)).then(() => undefined), new Promise<void>((r) => setTimeout(r, ms))]);
}

/** 인쇄 시트를 body 에 (다시) 만든다. 화면에선 보이지 않는다 */
export function mountPrintSheet(doc: PrintDoc): HTMLElement {
  document.getElementById('print-books')?.remove();
  const el = document.createElement('div');
  el.id = 'print-books';
  el.className = 'print-sheet';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = printDocHtml(doc);
  document.body.append(el);
  return el;
}

/**
 * 책 카드 인쇄. name 은 인쇄 작업 이름('PDF로 저장' 파일 이름 기본값).
 * 시트는 지우지 않고 다음 인쇄 때 바꾼다 (안드로이드 인쇄 서비스가 미리보기를 나중에 다시 그릴 수 있어서)
 */
export async function printBooks(doc: PrintDoc, name: string): Promise<void> {
  const el = mountPrintSheet(doc);
  await waitImages(el);
  if (Capacitor.isNativePlatform()) {
    try {
      await Print.print({ name, landscape: false });
      return;
    } catch {
      // 플러그인이 없는 옛 APK 면 아래 브라우저 방식으로
    }
  }
  const original = document.title;
  document.title = name;
  try {
    window.print();
  } finally {
    document.title = original;
  }
}
