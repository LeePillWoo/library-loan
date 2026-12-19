import { readingStatusLine } from '../../src/core/loanrule.ts';
import { renumber, weekStart, type ReadingItem } from '../../src/core/schedule.ts';
import { readingSourceLabel } from '../../src/core/purple.ts';
import { ask } from './dialog.ts';
import { mascot } from './mascot.ts';
import type { Repo } from './storage.ts';

interface RowContext {
  esc: (s: unknown) => string;
  icon: (name: string) => string;
  needLine: (date: string) => string;
  today: string;
  /** 읽은 사람 칩 (read-tags.ts readBadges) */
  reads?: (book: { title: string; isbn13?: string | null }) => string;
}

export function readingRow(i: ReadingItem, { esc, icon, today, needLine, reads }: RowContext) {
  const title = esc(i.title.trim() || '(제목 없음)');
  const id = esc(i.id);
  const source = i.source?.kind ?? 'manual';
  const choice = !i.done && i.needsChoice;
  const status = readingStatusLine(i, today);
  const chip = (text: string, tone = '') => `<span class="read-chip ${tone}">${esc(text)}</span>`;
  const badges = [
    chip(readingSourceLabel(source), source),
    i.done ? chip('다 읽음', 'good') : '',
    choice ? chip('확인 필요 · ' + choice, 'attention') : '',
    i.flag && !i.done ? chip(i.flag, 'attention') : '',
    status && !i.done ? chip(status, i.via || i.recheck?.state === 'available' ? 'good' : 'attention') : '',
    i.anyEdition ? chip('판 상관없음') : '',
  ].join('');
  return `<li class="reading-card${i.done ? ' done' : ''}">
    <button class="item-main" data-ri="${choice ? 'choose' : 'info'}" data-id="${id}">
      <span class="read-cover" aria-hidden="true">
        ${mascot('read', 44)}
        ${i.cover ? `<img src="${esc(i.cover)}" loading="lazy" referrerpolicy="no-referrer" draggable="false" alt="">` : ''}
        <span class="read-tick">${icon('check')}</span>
      </span>
      <span class="read-copy">
        <b>${title}</b>
        ${i.authors?.length ? `<span>${esc(i.authors.join(', '))}</span>` : ''}
        ${i.needBy && !i.done ? `<span class="read-dates">${esc(needLine(i.needBy))}</span>` : ''}
        <span class="read-tags">${badges}${reads ? reads(i) : ''}</span>
        ${i.memo ? `<span>${esc(i.memo)}</span>` : ''}
      </span>
    </button>
    <span class="read-tools">
      <button data-ri="edit" data-id="${id}" aria-label="${title} 수정">${icon('pencil')}</button>
      <button data-ri="delete" data-id="${id}" aria-label="${title} 지우기">${icon('trash')}</button>
    </span>
  </li>`;
}

export const selectionBar = `<div class="reading-bar">
  <strong aria-live="polite"></strong>
  <button class="link danger" data-pick-action="remove">지우기</button>
  <button class="link" data-pick-action="date">날짜 바꾸기</button>
  <button class="link" data-pick-action="cancel">취소</button>
</div>`;

interface SelectionContext {
  repo: Repo;
  native: boolean;
  openSheet: (html: string, opts: { center: boolean }) => void;
  closeSheet: () => void;
  render: () => void;
  action: (act: string, id: string, el: HTMLElement) => void;
}

export function changeReadingWeek(items: ReadingItem[], ids: Set<string>, date: string) {
  const week = weekStart(date);
  return items.map(i => ids.has(i.id) ? { ...i, week } : i);
}

let cancelSelection: (() => void) | undefined;
export function exitReadingSelection() {
  if (!cancelSelection) return false;
  cancelSelection();
  return true;
}

export function bindReadingRows(view: HTMLElement, ctx: SelectionContext) {
  const bar = view.querySelector<HTMLElement>('.reading-bar')!;
  const header = bar.parentElement!;
  const start = header.querySelector<HTMLButtonElement>('[data-read-select]');
  const rows = [...view.querySelectorAll<HTMLButtonElement>('.reading-card .item-main')];
  const selected = new Set<string>();
  const remove = bar.querySelector<HTMLButtonElement>('[data-pick-action="remove"]')!;
  const date = bar.querySelector<HTMLButtonElement>('[data-pick-action="date"]')!;
  let active = false;
  const update = () => {
    bar.querySelector('strong')!.textContent = selected.size + '권 선택';
    remove.disabled = date.disabled = !selected.size;
  };
  const toggle = (row: HTMLButtonElement) => {
    const id = row.dataset.id!;
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    row.setAttribute('aria-pressed', String(selected.has(id)));
    update();
  };
  function leave() {
    window.removeEventListener('popstate', leave);
    window.removeEventListener('keydown', escape);
    header.classList.remove('selecting');
    rows.forEach(row => row.removeAttribute('aria-pressed'));
    selected.clear();
    active = false;
    cancelSelection = undefined;
  }
  function escape(e: KeyboardEvent) {
    if (e.key === 'Escape' && !document.querySelector('dialog[open]')) exitReadingSelection();
  }
  function enter(row?: HTMLButtonElement) {
    if (active || !bar.isConnected) return;
    active = true;
    header.classList.add('selecting');
    rows.forEach(button => button.setAttribute('aria-pressed', 'false'));
    if (row) toggle(row);
    else update();
    if (!ctx.native) {
      history.pushState({ readingSelection: true }, '');
      window.addEventListener('popstate', leave, { once: true });
    }
    window.addEventListener('keydown', escape);
    cancelSelection = () => {
      leave();
      if (!ctx.native && history.state?.readingSelection) history.back();
    };
  }
  if (start) start.onclick = () => enter();
  bar.querySelector<HTMLButtonElement>('[data-pick-action="cancel"]')!.onclick = () => {
    exitReadingSelection();
    start?.focus({ preventScroll: true });
  };
  remove.onclick = async () => {
    if (!await ask({ title: `선택한 ${selected.size}권을 읽을 목록에서 지울까요?`, ok: '지우기', danger: true })) return;
    ctx.repo.saveReadingList(renumber(ctx.repo.readingList().filter(i => !selected.has(i.id))));
    exitReadingSelection();
    ctx.render();
  };
  date.onclick = () => {
    ctx.openSheet(`<h2>${selected.size}권 날짜 바꾸기</h2><form class="stack" id="reading-date">
      <label class="field"><span>읽을 주</span><input type="date" name="week" required></label>
      <p class="meta">고른 날짜가 속한 주로 옮겨요. 수업일은 그대로예요.</p>
      <div class="sheet-actions"><button class="btn" type="button" data-sheet="close">취소</button><button class="btn primary">바꾸기</button></div>
    </form>`, { center: true });
    const form = document.querySelector<HTMLFormElement>('#reading-date')!;
    form.onsubmit = e => {
      e.preventDefault();
      ctx.repo.saveReadingList(changeReadingWeek(ctx.repo.readingList(), selected, String(new FormData(form).get('week'))));
      ctx.closeSheet();
      exitReadingSelection();
      ctx.render();
    };
  };

  for (const img of view.querySelectorAll<HTMLImageElement>('.read-cover img')) {
    img.onerror = () => img.remove();
    if (img.complete && !img.naturalWidth) img.remove();
  }
  for (const el of view.querySelectorAll<HTMLElement>('[data-ri]:not(.item-main)')) {
    el.onclick = () => ctx.action(el.dataset.ri!, el.dataset.id!, el);
  }
  for (const row of rows) {
    let timer = 0;
    let held = false;
    const clear = () => clearTimeout(timer);
    row.oncontextmenu = e => e.preventDefault();
    row.onpointerdown = e => {
      held = false;
      if (!start || active || !e.isPrimary || e.button !== 0) return;
      const { clientX, clientY } = e;
      row.onpointermove = ev => {
        if (Math.hypot(ev.clientX - clientX, ev.clientY - clientY) > 10) clear();
      };
      timer = window.setTimeout(() => { held = true; enter(row); }, 500);
    };
    row.onpointercancel = row.onpointerup = row.onpointerleave = clear;
    row.onclick = e => {
      if (held && e.detail) { held = false; return; }
      if (active) toggle(row);
      else ctx.action(row.dataset.ri!, row.dataset.id!, row);
    };
  }
}

export function readingEditor(i: ReadingItem, esc: RowContext['esc'], icon: RowContext['icon']) {
  return `<li class="item editing" data-item="${esc(i.id)}">
      <input name="title" value="${esc(i.title)}" aria-label="제목" />
      <label class="field"><span>읽을 주</span><input name="week" type="date" value="${esc(i.week ?? '')}" /></label>
      <input name="memo" placeholder="메모" value="${esc(i.memo ?? '')}" aria-label="메모" />
      <label class="toggle sw"><span class="sw-text">판 상관없음<small class="meta">대출가능한 판 아무거나 (최신판 먼저)</small></span><input type="checkbox" role="switch" class="switch" name="anyEdition" ${i.anyEdition ? 'checked' : ''} /></label>
      <label class="toggle sw"><span>다 읽음</span><input type="checkbox" name="done" class="switch" role="switch" ${i.done ? 'checked' : ''}></label>
      <div class="row wrap"><button class="icon-btn" data-ri="up" data-id="${esc(i.id)}" aria-label="위로">${icon('up')}</button>
      <button class="icon-btn" data-ri="down" data-id="${esc(i.id)}" aria-label="아래로">${icon('down')}</button>
      <button class="btn primary" data-ri="save" data-id="${esc(i.id)}">저장</button>
      <button class="btn" data-ri="cancel" data-id="${esc(i.id)}">취소</button>
      </div>
      <button class="link inline" data-ri="history" data-id="${esc(i.id)}">이 책 이력 보기</button>${i.flag ? ` <button class="link inline" data-ri="unflag" data-id="${esc(i.id)}">표시 지우기</button>` : ''}</li>`;
}
