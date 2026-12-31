import { emptyShelf } from './shelf.ts';
import { bookRow, coverLookup } from './book-row.ts';
import { avatar } from './avatar.ts';
// 대출 이력 (가족 전 계정, 안양·의왕) 바텀시트. 내 서재를 읽을 때마다 이 폰에 쌓인 기록만 보여 준다 (사이트에 따로 묻지 않음).
// 정렬(날짜·계정·도서관·제목)·필터(계정·도서관·상태·제목), 반납예정일·연체. 정지 기간은 계정 화면에 나왔을 때만.
import { dayText, dueText, filterHistory, historyState, historySummary, sortHistory, suspensionText, type HistoryFilter, type HistorySort } from '../../src/core/history.ts';
import type { Repo } from './storage.ts';
import { sourceTagger } from './source-tags.ts';
import { readerChipFace, readerFilterTags, readMarker } from './read-tags.ts';
import { filterByReader } from '../../src/core/read-tags.ts';

export interface HistoryCtx {
  repo: Repo;
  esc: (s: unknown) => string;
  today: () => string;
  openSheet: (html: string, opts?: { center?: boolean }) => void;
}

const state: { sort: HistorySort; filter: HistoryFilter; reader: string | null } = { sort: 'date', filter: { state: null, accountId: null, site: null, q: null }, reader: null };
const md = (iso: string | null | undefined) => (iso ? `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}` : '-');

/** 기록 탭의 전체 대출 내역 */
export function historyEntryHtml(ctx: HistoryCtx): string {
  const list = ctx.repo.loanHistory();
  const s = historySummary(list, ctx.today());
  const line = list.length
    ? [`빌리는 중 ${s.open}권`, s.overdue ? `연체 ${s.overdue}권` : '', s.nextDue ? `다음 반납 ${md(s.nextDue)}` : '', `반납 ${s.returned}권`].filter(Boolean).join(' · ')
    : '내 서재를 읽으면 가족 대출 기록이 여기 쌓여요';
  return `<button class="card result-link history-link" data-act="loan-history"><b>가족 대출 이력 ›</b><span class="meta ${s.overdue ? 'late-text' : ''}">${ctx.esc(line)}</span></button>`;
}

export function openHistory(ctx: HistoryCtx) {
  const { esc, repo } = ctx;
  const today = ctx.today();
  const accounts = repo.accounts();
  const name = (id: string) => accounts.find((a) => a.id === id)?.nickname ?? '지운 계정';
  const all = repo.loanHistory();
  const readers = readerFilterTags(repo);
  if (state.reader && !readers.includes(state.reader)) state.reader = null;
  const list = sortHistory(filterByReader(filterHistory(all, state.filter, today), repo.reads(), state.reader), state.sort, today, name);
  const sum = historySummary(all, today);
  const suspended = accounts
    .map((a) => ({ a, t: suspensionText(a.status, today) }))
    .filter((x) => x.t)
    .map((x) => `<p class="warn-line">${esc(x.a.nickname)} · ${esc(x.t)}</p>`)
    .join('');
  const sel = (v: string | null | undefined, cur: string | null | undefined) => (v === (cur ?? '') ? 'selected' : '');
  const stateChip = (v: HistoryFilter['state'], label: string) =>
    `<button class="chip ${state.filter.state === v ? 'on' : ''}" data-hst="${v ?? ''}" aria-pressed="${state.filter.state === v}">${label}</button>`;
  const sites = new Set(all.map((e) => e.site));
  const cover = coverLookup(repo);
  const tags = sourceTagger(repo);
  const reads = readMarker(repo, esc);
  const rows = list
    .map((e) => {
      const st = historyState(e, today);
      const sub = [name(e.accountId), sites.size > 1 ? (e.site === 'uiwang' ? '의왕' : '안양') : '', e.library ?? '', e.loanDate ? `${dayText(e.loanDate, today)} 대출` : ''].filter(Boolean).join(' · ');
      const dueLine = st === 'returned' ? '' : e.dueDate ? `<small>반납예정 ${dayText(e.dueDate, today)}</small>` : '';
      // 표지·제목을 누르면 책 정보 (book-row.ts)
      return bookRow({ ...e, cover: e.cover ?? cover(e.title) }, esc, {
        cls: `hist-row ${st}`,
        sub: `${tags(e)}${reads(e)}<small class="meta">${avatar(e.accountId, name(e.accountId))}${esc(sub)}</small>${dueLine}`,
        side: `<span class="due-chip ${st}">${esc(dueText(e, today))}</span>`,
      });
    })
    .join('');
  ctx.openSheet(`<h2>가족 대출 이력</h2>
    <p class="meta">빌리는 중 ${sum.open}권${sum.overdue ? ` · <b class="late-text">연체 ${sum.overdue}권</b>` : ''} · 반납 ${sum.returned}권</p>
    ${suspended}
    <div class="chips" role="group" aria-label="상태">${stateChip(null, '전체')}${stateChip('open', '빌리는 중')}${stateChip('overdue', '연체')}${stateChip('returned', '반납')}</div>
    ${readers.length ? `<div class="chips read-filter" role="group" aria-label="읽은 사람"><span class="meta">읽은 사람</span><button class="chip ${state.reader ? '' : 'on'}" data-hreader="" aria-pressed="${!state.reader}">모두</button>${readers.map((t) => `<button class="chip ${state.reader === t ? 'on' : ''}" data-hreader="${esc(t)}" aria-pressed="${state.reader === t}">${readerChipFace(repo, t)}${esc(t)}</button>`).join('')}</div>` : ''}
    <div class="hist-filters">
      <label class="field"><span>정렬</span><select id="hist-sort">
        <option value="date" ${sel('date', state.sort)}>날짜</option><option value="account" ${sel('account', state.sort)}>계정</option>
        <option value="library" ${sel('library', state.sort)}>도서관</option><option value="title" ${sel('title', state.sort)}>제목</option></select></label>
      <label class="field"><span>${state.filter.accountId ? avatar(state.filter.accountId,name(state.filter.accountId)) : ""}계정</span><select id="hist-acc"><option value="">가족 전체</option>${accounts.map((a) => `<option value="${esc(a.id)}" ${sel(a.id, state.filter.accountId)}>${esc(a.nickname)}</option>`).join('')}</select></label>
      ${sites.size > 1 ? `<label class="field"><span>도서관</span><select id="hist-site"><option value="">전체</option><option value="anyang" ${sel('anyang', state.filter.site)}>안양</option><option value="uiwang" ${sel('uiwang', state.filter.site)}>의왕</option></select></label>` : ''}
    </div>
    <input id="hist-q" type="search" placeholder="제목·도서관으로 찾기" value="${esc(state.filter.q ?? '')}" aria-label="제목이나 도서관으로 찾기" autocomplete="off" />
    ${rows ? `<ul class="hist-list">${rows}</ul>` : emptyShelf(all.length ? '조건에 맞는 기록이 없어요' : '빌린 책이 여기에 쌓여요')}
    <p class="meta">사이트에 반납일이 없으면 반납을 처음 확인한 날을 표시해요. 기록은 이 폰에만 있어요</p>
    <div class="sheet-actions"><button class="btn" data-sheet="close">닫기</button></div>`, { center: true });
  const d = document.getElementById('sheet')!;
  const q = d.querySelector<HTMLInputElement>('#hist-q');
  if (q && document.activeElement === q) q.setSelectionRange(q.value.length, q.value.length);
  const again = () => openHistory(ctx);
  d.querySelectorAll<HTMLElement>('[data-hst]').forEach((b) => {
    b.onclick = () => {
      state.filter.state = (b.dataset.hst || null) as HistoryFilter['state'];
      again();
    };
  });
  d.querySelectorAll<HTMLElement>('[data-hreader]').forEach((b) => {
    b.onclick = () => {
      state.reader = b.dataset.hreader || null;
      again();
    };
  });
  const on = <T extends HTMLElement>(id: string, ev: string, fn: (el: T) => void) => {
    const el = d.querySelector<T>(`#${id}`);
    if (el) el.addEventListener(ev, () => fn(el));
  };
  on<HTMLSelectElement>('hist-sort', 'change', (el) => {
    state.sort = el.value as HistorySort;
    again();
  });
  on<HTMLSelectElement>('hist-acc', 'change', (el) => {
    state.filter.accountId = el.value || null;
    again();
  });
  on<HTMLSelectElement>('hist-site', 'change', (el) => {
    state.filter.site = (el.value || null) as HistoryFilter['site'];
    again();
  });
  // 글자를 칠 때마다 다시 그리면 키보드가 흔들리니 멈추면 한 번
  let t: ReturnType<typeof setTimeout> | undefined;
  on<HTMLInputElement>('hist-q', 'input', (el) => {
    clearTimeout(t);
    t = setTimeout(() => {
      state.filter.q = el.value.trim() || null;
      again();
    }, 400);
  });
}
