// 여러 권 한 번에 넣기: 책마다 카드 (표지·제목·권차·저자·출판사·안양 상태·날짜).
// 붙여넣기·커리큘럼 사진·학원 커리큘럼 사이트가 모두 이 화면으로 온다.
// - 책 찾기는 2권씩 동시에, 찾는 대로 카드가 채워진다
// - 확실하면 '자동 선택', 애매하면 '확인 필요'(후보 펼쳐 고르기), 없으면 '못 찾았어요'(다시 찾기)
// - 날짜: 수업일이 있으면 수업일 기준 신청일(설정: 신청 요일·몇 주 전), 없으면 한 주에 n권씩 순서대로
import { ask } from './dialog.ts';
import { identifyBook, searchQuery, volumeNumbers, assignWeeks, undatedCount, type ListEntry, type ScoredCandidate } from '../../src/core/batch.ts';
import { focusedQueries, isSameBook } from '../../src/core/same-book.ts';
import { mondayOf, needPlan } from '../../src/core/needby.ts';
import { weekStart, nextOrder, type ReadingItem } from '../../src/core/schedule.ts';
import { libraryById, weekdayName } from '../../src/core/libraries.ts';
import type { BookCandidate } from '../../src/core/types.ts';
import type { Api } from './api.ts';
import { newId, type Repo } from './storage.ts';
import { bookCover, type BookRowRef } from './book-row.ts';
import { dragSort, moveButtons } from './drag-sort.ts';

export interface BatchCtx {
  repo: Repo;
  api: Api;
  esc: (s: unknown) => string;
  icon: (name: string, cls?: string) => string;
  openSheet: (html: string, opts?: { center?: boolean }) => void;
  closeSheet: () => void;
  toast: (msg: string) => void;
  render: () => void;
  today: () => string;
  routineWeekday: () => number;
  pickupId: () => string;
}

type Status = 'searching' | 'auto' | 'confirm' | 'none';
interface Card {
  key: number;
  entry: ListEntry;
  status: Status;
  removed: boolean;
  reason: string | null;
  ranked: ScoredCandidate[];
  book: BookCandidate | null;
  alternates: string[];
  /** 사용자가 직접 골랐는지 */
  picked: boolean;
  expanded: boolean;
  needBy: string | null;
  classDates: string[];
  /** 날짜 없는 책을 사람이 정한 주 */
  week: string | null;
  avail: { text: string; tone: 'ok' | 'wait' | 'none' } | null;
  cover: string | null;
  unsure: string[];
  /** 커리큘럼 칸 (범위·비고) */
  memo: string | null;
  /** 출처가 붙여 준 칩 (퍼플: 복습/단계/미션·F/NF·장르·AR) */
  badges: string[];
}

export interface BatchSource {
  title: string;
  /** 제목 아래 한 줄 (예: '지난 수업 2권은 뺐어요') */
  note?: string;
  /** 학원 커리큘럼이면 학생, 퍼플 추천이면 퍼플 계정 */
  source?: ReadingItem['source'];
  /** 표지 (학원 사이트 imgURL·퍼플 표지) · 애매한 칸 (사진) · 칩 (퍼플) */
  extras?: Array<{ cover?: string | null; unsure?: string[]; classDates?: string[]; badges?: string[] }>;
  onSaved?: (items: ReadingItem[]) => void;
}

const state: { active: boolean; cards: Card[]; filter: boolean; perWeek: number; src: BatchSource | null; running: number } = {
  active: false,
  cards: [],
  filter: false,
  perWeek: 2,
  src: null,
  running: 0,
};
let ctx: BatchCtx;

export const batchActive = () => state.active;

const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
const dowName = (iso: string) => weekdayName(new Date(`${iso}T12:00:00`).getDay());
const mdw = (iso: string) => `${md(iso)}(${dowName(iso)})`;
function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + n)).toISOString().slice(0, 10);
}

/** 카드 화면 시작 */
export function startBatch(c: BatchCtx, entries: ListEntry[], src: BatchSource) {
  ctx = c;
  state.active = true;
  state.filter = false;
  state.src = src;
  state.perWeek = c.repo.settings().perWeek || 2;
  state.cards = entries.map((e, i) => ({
    key: i,
    entry: e,
    status: 'searching',
    removed: false,
    reason: null,
    ranked: [],
    book: null,
    alternates: [],
    picked: false,
    expanded: false,
    needBy: e.needBy ?? null,
    classDates: src.extras?.[i]?.classDates ?? (e.needBy ? [e.needBy] : []),
    week: null,
    avail: null,
    cover: src.extras?.[i]?.cover ?? null,
    unsure: src.extras?.[i]?.unsure ?? [],
    memo: e.memo ?? null,
    badges: src.extras?.[i]?.badges ?? [],
  }));
  c.closeSheet();
  if (location.hash !== '#reading') location.hash = '#reading';
  c.render();
  window.scrollTo(0, 0);
  void runQueue(state.cards.slice());
}

export function cancelBatch() {
  state.active = false;
  state.cards = [];
  state.src = null;
}

/** 2권씩 동시에 찾는다 */
async function runQueue(cards: Card[]) {
  const queue = cards.slice();
  const worker = async () => {
    while (queue.length && state.active) {
      const card = queue.shift()!;
      await identify(card, null);
    }
  };
  state.running++;
  await Promise.all([worker(), worker()]);
  state.running--;
  if (state.active) refreshHead();
}

async function identify(card: Card, query: string | null) {
  card.status = 'searching';
  updateCard(card);
  try {
    const e = card.entry;
    const q = query ?? e.isbn13 ?? searchQuery(e.title ?? e.raw);
    const want = query ? { ...e, title: query, isbn13: null } : e;
    const r = await ctx.api.search(q);
    let id = identifyBook(want, r.candidates);
    // 짧은 제목은 제목만으로는 묻히니 제목 + 저자로 한 번 더
    const focused = id.kind === 'auto' || want.isbn13 ? undefined : focusedQueries({ title: want.title ?? '', authors: e.author ? [e.author] : [] })[0];
    if (focused) {
      r.candidates.push(...(await ctx.api.search(focused)).candidates);
      id = identifyBook(want, r.candidates);
    }
    card.ranked = id.ranked.slice(0, 5);
    card.picked = false;
    if (id.kind === 'auto') {
      card.status = 'auto';
      card.book = id.book;
      card.alternates = id.others.map((o) => o.isbn13!).filter(Boolean);
      card.reason = null;
    } else if (id.kind === 'confirm') {
      card.status = 'confirm';
      card.book = null;
      card.reason = id.reason;
      card.expanded = true;
    } else {
      card.status = 'none';
      card.book = null;
      card.reason = r.candidates.length ? '맞는 책이 없어요' : '검색 결과가 없어요';
    }
  } catch (err) {
    card.status = 'none';
    card.reason = `찾기 실패: ${(err as Error).message}`;
  }
  updateCard(card);
  if (card.book?.isbn13) await checkAvail(card);
}

async function checkAvail(card: Card) {
  const b = card.book;
  if (!b?.isbn13) return;
  try {
    const a = await ctx.api.availability({ isbn: b.isbn13, title: b.title, authors: b.authors, pickup: ctx.pickupId(), savedPickup: ctx.repo.settings().defaultPickupId });
    const anyang = a.holdings.filter((h) => libraryById(h.libraryId)?.city === 'anyang');
    const ok = anyang.filter((h) => h.state === 'available');
    if (ok.length) card.avail = { text: `안양 대출가능 ${ok.length}곳`, tone: 'ok' };
    else if (anyang.length) {
      const due = anyang.map((h) => h.earliestDue).filter((x): x is string => !!x).sort()[0];
      card.avail = { text: due ? `모두 대출중 · ${md(due)} 반납 예정` : '모두 대출중', tone: 'wait' };
    } else card.avail = { text: a.holdings.length ? '의왕에만 있어요' : '안양에 없어요', tone: 'none' };
  } catch {
    card.avail = null;
  }
  updateCard(card);
}

// ---------- 날짜 ----------

function settingsPlan() {
  const s = ctx.repo.settings();
  return { applyWeekday: ctx.routineWeekday(), leadWeeks: s.leadWeeks || 2, pickup: libraryById(ctx.pickupId()) ?? null };
}

/** 카드마다 읽을 주(신청하는 주 월요일) */
function weeksFor(cards: Card[]): Map<number, string> {
  const out = new Map<number, string>();
  const t = ctx.today();
  const opts = settingsPlan();
  const items = ctx.repo.readingList();
  const already: Record<string, number> = {};
  for (const i of items) if (!i.done && i.week) already[i.week] = (already[i.week] ?? 0) + 1;
  const undated: Card[] = [];
  for (const c of cards) {
    if (c.removed) continue;
    if (c.needBy) {
      const p = needPlan(c.needBy, t, opts);
      const w = p.late ? weekStart(t) : mondayOf(p.applyDate);
      out.set(c.key, w);
      already[w] = (already[w] ?? 0) + 1;
    } else if (c.week) {
      out.set(c.key, c.week);
      already[c.week] = (already[c.week] ?? 0) + 1;
    } else undated.push(c);
  }
  const ws = assignWeeks(undated.length, state.perWeek, t, opts.applyWeekday, already);
  undated.forEach((c, i) => out.set(c.key, ws[i]!));
  return out;
}

function applyDayOfWeek(week: string): string {
  return addDays(week, (ctx.routineWeekday() + 6) % 7);
}

function dateHtml(card: Card, week: string | undefined): string {
  const { esc } = ctx;
  const t = ctx.today();
  if (card.needBy) {
    const p = needPlan(card.needBy, t, settingsPlan());
    const parts = card.classDates.length > 1 ? ` (${card.classDates.length}주 나눠 읽기)` : '';
    const warn = p.dueBeforeClass
      ? `<small class="bwarn">일찍 도착하면 반납기한(${md(p.dueBy)} 전후)이 수업보다 빨라요. 연장하거나 늦게 빌려요</small>`
      : p.arrivesLate
        ? `<small class="bwarn">수업 전에 못 받을 수도 있어요</small>`
        : '';
    return `<button class="date-chip ${card.unsure.includes('date') ? 'unsure' : ''}" data-b="date" data-k="${card.key}">
        <b>수업 ${mdw(card.needBy)}${parts}</b>
        <span>${p.late ? '<em class="now">지금 바로 신청</em>' : `신청 ${mdw(p.applyDate)}`} · 도착 예상 ${md(p.arrivalFrom)}~${md(p.arrivalTo)} · 반납기한 ~${md(p.dueBy)}</span>
      </button>${warn}`;
  }
  if (!week) return '';
  return `<button class="date-chip" data-b="date" data-k="${card.key}"><b>${md(week)} 주에 신청</b><span>신청 ${esc(mdw(applyDayOfWeek(week)))} · 수업일을 넣으면 그에 맞춰요</span></button>`;
}

// ---------- 화면 ----------

const LABEL: Record<Status, string> = { searching: '찾는 중', auto: '자동 선택', confirm: '확인 필요', none: '못 찾았어요' };

/** 사이트 제목의 띄어쓰기 다듬기: '( 생각학교 ) 초등 경제 교과서 . 1 , 시장 경제' → '(생각학교) 초등 경제 교과서. 1, 시장 경제' */
export const tidyTitle = (t: string) =>
  t.replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').replace(/\s+([.,:;])/g, '$1').replace(/\s{2,}/g, ' ').trim();

function titleHtml(raw: string): string {
  const { esc } = ctx;
  const title = tidyTitle(raw);
  const vols = volumeNumbers(title);
  if (!vols.length) return esc(title);
  // 권차 숫자를 굵게 (제목 끝쪽의 숫자)
  const v = vols[vols.length - 1]!;
  const i = title.lastIndexOf(v);
  return i < 0 ? esc(title) : `${esc(title.slice(0, i))}<span class="vol">${esc(v)}</span>${esc(title.slice(i + v.length))}`;
}

function edition(t: string): string {
  const m = t.match(/(개정\s*\d*\s*판|\d+\s*판|전면\s*개정|증보판|신판|보급판|리커버)/);
  return m ? m[1]! : '';
}

function coverHtml(src: string | null, alt: string, ref: BookRowRef): string {
  return bookCover(src, ctx.esc, 'md', { ref, mood: alt === 'none' ? 'sleepy' : 'read' });
}

function metaLine(b: BookCandidate): string {
  const { esc } = ctx;
  return [b.authors[0], b.publisher, b.year, edition(b.title)].filter(Boolean).map(esc).join(' · ');
}

function cardHtml(card: Card, week: string | undefined, index: number): string {
  const { esc, icon } = ctx;
  const e = card.entry;
  if (card.removed)
    return `<li class="bcard removed" data-card="${card.key}"><span class="meta">${esc(e.title ?? e.raw)} · 뺐어요</span><button class="link inline" data-b="restore" data-k="${card.key}">되돌리기</button></li>`;
  const b = card.book;
  const u = (f: string) => (card.unsure.includes(f) ? ' unsure' : '');
  const head = b
    ? `<b class="btitle">${titleHtml(b.title)}</b><small class="bmeta">${metaLine(b)}</small>`
    : `<b class="btitle${u('title')}">${titleHtml(e.title ?? e.raw)}</b><small class="bmeta">${[e.author ? `<span class="${u('author').trim()}">${esc(e.author)}</span>` : '', e.publisher ? `<span class="${u('publisher').trim()}">${esc(e.publisher)}</span>` : ''].filter(Boolean).join(' · ')}</small>`;
  const chip = card.avail ? `<span class="bchip ${card.avail.tone}">${esc(card.avail.text)}</span>` : b?.isbn13 ? '<span class="bchip wait">안양 확인 중</span>' : '';
  const cands =
    card.ranked.length && (card.status === 'confirm' || card.expanded)
      ? `<button class="link inline bcand-toggle" data-b="toggle" data-k="${card.key}" aria-expanded="${card.expanded}">${card.expanded ? '후보 접기' : `후보 ${card.ranked.length}권 보기`}</button>
        ${
          card.expanded
            ? `<ul class="bcands">${card.ranked
                .map(
                  (r, i) => `<li><button class="bcand ${b && b.isbn13 === r.book.isbn13 && b.title === r.book.title ? 'on' : ''}" data-b="pick" data-k="${card.key}" data-i="${i}">
                    ${coverHtml(r.book.thumbnail, '', r.book)}<span><b>${titleHtml(r.book.title)}</b><small>${metaLine(r.book)}${r.book.isbn13 ? '' : ' · ISBN 없음'}</small></span></button></li>`,
                )
                .join('')}</ul>`
            : ''
        }`
      : card.ranked.length > 1 && card.status === 'auto'
        ? `<button class="link inline bcand-toggle" data-b="toggle" data-k="${card.key}" aria-expanded="false">다른 책 고르기</button>`
        : '';
  const research =
    card.status === 'none' || (card.status === 'confirm' && card.expanded)
      ? `<form class="bresearch" data-b="research" data-k="${card.key}"><input name="q" value="${esc(e.title ?? e.raw)}" aria-label="다시 찾을 제목" /><button class="btn small">다시 찾기</button></form>`
      : '';
  return `<li class="bcard is-${card.status}${card.picked ? ' picked' : ''}" data-card="${card.key}" data-sort-id="${card.key}">
    <div class="bcard-main">
      ${coverHtml(b?.thumbnail ?? card.cover, card.status, b ?? { title: card.entry.title ?? card.entry.raw })}
      <div class="bcard-text">
        <span class="bstate is-${card.status}">${card.picked ? '골랐어요' : LABEL[card.status]}</span>
        ${head}
        ${card.badges.length ? `<span class="bbadges">${card.badges.map((x) => `<span class="tag">${esc(x)}</span>`).join('')}</span>` : ''}
        ${chip}
        ${card.reason && card.status !== 'auto' && !card.picked ? `<small class="meta">${esc(card.reason)}</small>` : ''}
        ${card.memo ? `<small class="meta">${esc(card.memo)}</small>` : ''}
      </div>
    </div>
    ${dateHtml(card, week)}
    ${cands}
    ${research}
    <div class="bcard-tools">
      ${moveButtons((d) => `data-b="${d}" data-k="${card.key}"`, e.title ?? e.raw, esc)}
      <button class="btn small ghost" data-b="remove" data-k="${card.key}">${card.status === 'auto' || card.picked ? '빼기' : '이 책 아님'}</button>
    </div>
  </li>`;
}

function counts() {
  const live = state.cards.filter((c) => !c.removed);
  return {
    total: live.length,
    ok: live.filter((c) => c.status === 'auto' || c.picked).length,
    ask: live.filter((c) => c.status === 'confirm' && !c.picked).length,
    none: live.filter((c) => c.status === 'none').length,
    searching: live.filter((c) => c.status === 'searching').length,
  };
}

function headHtml(): string {
  const n = counts();
  return `<p class="bsummary num">총 ${n.total}권 · 확정 ${n.ok} · 확인 필요 ${n.ask} · 못 찾음 ${n.none}${n.searching ? ` · 찾는 중 ${n.searching}` : ''}</p>
    <div class="row wrap"><button class="chip ${state.filter ? 'on' : ''}" data-b="filter" aria-pressed="${state.filter}">확인 필요만 보기</button></div>`;
}

/** 수업일 없는 책이 있을 때만, 그 첫 카드 위에: "수업일 없는 책 N권: 한 주에 [2]권씩 신청일 정하기" */
function perWeekRowHtml(n: number): string {
  return `<li class="bper-row"><label class="bper"><span>수업일 없는 책 <b class="num">${n}</b>권: 한 주에</span> <input id="batch-per" type="number" min="1" max="10" value="${state.perWeek}" inputmode="numeric" aria-label="수업일 없는 책을 한 주에 몇 권씩" /> <span>권씩 신청일 정하기</span></label></li>`;
}

export function renderBatch(view: HTMLElement, c: BatchCtx) {
  ctx = c;
  const { esc, icon } = c;
  const weeks = weeksFor(state.cards);
  const visible = state.cards.filter((x) => !state.filter || x.removed || x.status === 'confirm' || x.status === 'none');
  const n = counts();
  const undated = undatedCount(state.cards);
  const firstUndated = visible.find((x) => !x.removed && !x.needBy && !x.week);
  view.innerHTML = `
    <header class="page-head"><h1>${esc(state.src?.title ?? '여러 권 넣기')}</h1><button class="icon-btn" data-b="back" aria-label="닫기">${icon('close')}</button></header>
    ${state.src?.note ? `<p class="meta">${esc(state.src.note)}</p>` : ''}
    <div id="batch-head">${headHtml()}</div>
    <p class="meta">${esc(weekdayName(c.routineWeekday()))}요일 신청 · 수업 ${c.repo.settings().leadWeeks || 2}주 전 (설정에서 바꿔요)</p>
    <ul class="bcards">${visible.map((x) => `${x === firstUndated ? perWeekRowHtml(undated) : ''}${cardHtml(x, weeks.get(x.key), state.cards.indexOf(x))}`).join('')}</ul>
    <div class="batch-bar"><button class="btn primary wide" data-b="save" ${n.total ? '' : 'disabled'}>${n.total}권 읽을 목록에 담기</button></div>`;
  document.body.classList.add('has-batch');
  bind(view);
  // 카드를 길게 눌러 끌어 순서 바꾸기 (화살표 대신). 날짜 없는 책은 이 순서대로 주가 정해진다
  const list = view.querySelector<HTMLElement>('.bcards');
  if (list)
    dragSort(list, {
      onOrder: (ids) => {
        state.cards = reorderCards(state.cards, ids.map(Number));
        rerender();
      },
    });
}

/** 보이는 카드(keys, 새 순서)를 그 카드들이 있던 자리에 차례로 다시 넣는다 (숨은 카드는 제자리) */
export function reorderCards<T extends { key: number }>(cards: T[], keys: number[]): T[] {
  const set = new Set(keys);
  const byKey = new Map(cards.map((c) => [c.key, c]));
  const queue = keys.map((k) => byKey.get(k)).filter((c): c is T => !!c);
  return cards.map((c) => (set.has(c.key) ? queue.shift() ?? c : c));
}

function bind(root: ParentNode) {
  root.querySelectorAll<HTMLElement>('[data-b]').forEach((el) => {
    if (el.tagName === 'FORM') {
      (el as HTMLFormElement).onsubmit = (ev) => {
        ev.preventDefault();
        const card = state.cards.find((x) => x.key === Number(el.dataset.k))!;
        const q = String(new FormData(el as HTMLFormElement).get('q') ?? '').trim();
        if (q) void identify(card, q);
      };
      return;
    }
    el.onclick = () => act(el.dataset.b!, el.dataset.k ? Number(el.dataset.k) : -1, el);
  });
  const per = (root as HTMLElement).querySelector<HTMLInputElement>('#batch-per');
  if (per)
    per.onchange = () => {
      state.perWeek = Math.max(1, Math.min(10, Number(per.value) || 2));
      ctx.repo.saveSettings({ perWeek: state.perWeek });
      rerender();
    };
}

function rerender() {
  const view = document.getElementById('view');
  if (view && state.active) {
    const y = window.scrollY;
    renderBatch(view, ctx);
    window.scrollTo(0, y);
  }
}

function updateCard(card: Card) {
  if (!state.active) return;
  const el = document.querySelector(`[data-card="${card.key}"]`);
  if (!el) return rerender();
  const weeks = weeksFor(state.cards);
  const tmp = document.createElement('ul');
  tmp.innerHTML = cardHtml(card, weeks.get(card.key), state.cards.indexOf(card));
  const fresh = tmp.firstElementChild!;
  el.replaceWith(fresh);
  bind(fresh);
  refreshHead();
}

function refreshHead() {
  const h = document.getElementById('batch-head');
  if (!h) return;
  h.innerHTML = headHtml();
  bind(h);
  // 카드 하나만 바뀌었을 때 '수업일 없는 책 N권' 수도 맞춘다 (0이 되면 칸을 뺀다)
  const row = document.querySelector('.bper-row');
  const u = undatedCount(state.cards);
  if (row && !u) row.remove();
  else if (row) row.querySelector('b.num')!.textContent = String(u);
  const n = counts();
  const btn = document.querySelector<HTMLButtonElement>('.batch-bar [data-b="save"]');
  if (btn) {
    btn.textContent = `${n.total}권 읽을 목록에 담기`;
    btn.disabled = !n.total;
  }
}

async function act(a: string, key: number, el: HTMLElement) {
  const card = state.cards.find((x) => x.key === key);
  if (a === 'back') {
    if (!(await ask({ title: '찾은 책을 담지 않고 닫을까요?', ok: '담지 않고 닫기', cancel: '계속 고르기' }))) return;
    cancelBatch();
    document.body.classList.remove('has-batch');
    return ctx.render();
  }
  if (a === 'filter') {
    state.filter = !state.filter;
    return rerender();
  }
  if (a === 'save') return save(false);
  if (!card) return;
  if (a === 'toggle') {
    card.expanded = !card.expanded;
    return updateCard(card);
  }
  if (a === 'pick') {
    const r = card.ranked[Number(el.dataset.i)];
    if (!r) return;
    card.book = r.book;
    card.picked = true;
    card.expanded = false;
    card.alternates = card.ranked.filter((x) => x !== r && x.book.isbn13 && isSameBook(r.book, x.book)).map((x) => x.book.isbn13!);
    card.avail = null;
    updateCard(card);
    return void checkAvail(card);
  }
  if (a === 'remove') {
    card.removed = true;
    return rerender();
  }
  if (a === 'restore') {
    card.removed = false;
    return rerender();
  }
  if (a === 'up' || a === 'down') {
    const i = state.cards.indexOf(card);
    const j = a === 'up' ? i - 1 : i + 1;
    if (j < 0 || j >= state.cards.length) return;
    [state.cards[i], state.cards[j]] = [state.cards[j]!, state.cards[i]!];
    return rerender();
  }
  if (a === 'date') return dateSheet(card);
}

/** 날짜 바꾸기: 수업일(토요일 몇 개 + 직접), 또는 날짜 없이 순서대로 */
function dateSheet(card: Card) {
  const { esc } = ctx;
  const t = ctx.today();
  const dow = new Date(`${t}T12:00:00`).getDay();
  const firstSat = addDays(t, (6 - dow + 7) % 7 || 7);
  const sats = Array.from({ length: 10 }, (_, i) => addDays(firstSat, i * 7));
  const opts = settingsPlan();
  const weeks = weeksFor(state.cards);
  ctx.openSheet(`<h2>언제 필요해요?</h2>
    <p class="meta">${esc(tidyTitle(card.book?.title ?? card.entry.title ?? card.entry.raw))}</p>
    <p class="meta">수업일(토)을 고르면 ${esc(weekdayName(opts.applyWeekday))}요일 신청 · ${opts.leadWeeks}주 전으로 맞춰요</p>
    <div class="sat-grid">${sats
      .map((s) => {
        const p = needPlan(s, t, opts);
        return `<button class="chip ${card.needBy === s ? 'on' : ''}" data-d="${s}">${mdw(s)}<small class="chip-note">${p.late ? '지금 신청' : `신청 ${md(p.applyDate)}`}</small></button>`;
      })
      .join('')}</div>
    <label class="field"><span>다른 날</span><input type="date" id="need-date" value="${esc(card.needBy ?? '')}" /></label>
    ${card.needBy ? '' : `<p class="meta">지금: ${md(weeks.get(card.key) ?? weekStart(t))} 주에 신청</p>`}
    <div class="sheet-actions"><button class="btn ghost" data-d="none">날짜 없이 순서대로</button><button class="btn primary" data-d="ok">정하기</button></div>`);
  const d = document.getElementById('sheet')!;
  d.querySelectorAll<HTMLElement>('[data-d]').forEach((b) => {
    b.onclick = () => {
      const v = b.dataset.d!;
      if (v === 'none') {
        card.needBy = null;
        card.classDates = [];
        card.week = null;
      } else if (v === 'ok') {
        const x = d.querySelector<HTMLInputElement>('#need-date')!.value;
        if (x) {
          card.needBy = x;
          card.classDates = [x];
        }
      } else {
        card.needBy = v;
        card.classDates = [v];
      }
      card.unsure = card.unsure.filter((u) => u !== 'date');
      ctx.closeSheet();
      rerender();
    };
  });
}

function save(force: boolean) {
  const live = state.cards.filter((c) => !c.removed);
  const unresolved = live.filter((c) => (c.status === 'confirm' && !c.picked) || c.status === 'none' || c.status === 'searching');
  if (unresolved.length && !force) {
    ctx.openSheet(`<h2>확인 안 된 책이 ${unresolved.length}권 있어요</h2>
      <ul class="plain-list">${unresolved.map((c) => `<li>${ctx.esc(c.entry.title ?? c.entry.raw)} <small class="meta">${LABEL[c.status]}</small></li>`).join('')}</ul>
      <p class="meta">같이 담으면 '확인 필요'로 들어가고, 고르기 전엔 자동 신청하지 않아요</p>
      <div class="stack"><button class="btn primary" data-s="skip">이 책들 빼고 담기</button><button class="btn" data-s="with">확인 필요로 같이 담기</button><button class="btn ghost" data-sheet="close">돌아가서 고르기</button></div>`);
    document.getElementById('sheet')!.querySelectorAll<HTMLElement>('[data-s]').forEach((b) => {
      b.onclick = () => {
        if (b.dataset.s === 'skip') unresolved.forEach((c) => (c.removed = true));
        ctx.closeSheet();
        save(true);
      };
    });
    return;
  }
  const weeks = weeksFor(state.cards);
  const items = ctx.repo.readingList();
  let order = nextOrder(items);
  const src = state.src?.source ?? null;
  const add: ReadingItem[] = [];
  for (const c of state.cards) {
    if (c.removed) continue;
    const e = c.entry;
    // 제목이 비거나 글자가 없는 줄(기호·빈칸만)은 항목을 만들지 않는다
    if (!/[가-힣A-Za-z0-9]/.test(tidyTitle(c.book?.title ?? e.title ?? e.raw))) continue;
    const base: ReadingItem = {
      id: newId(),
      title: tidyTitle(c.book?.title ?? e.title ?? e.raw),
      order: order++,
      week: weeks.get(c.key) ?? null,
      needBy: c.needBy,
      classDates: c.classDates.length ? c.classDates : undefined,
      memo: c.memo,
      source: src,
      cover: c.book?.thumbnail ?? c.cover,
      anyEdition: e.anyEdition || undefined,
    };
    if (c.book) {
      add.push({ ...base, authors: c.book.authors, isbn13: c.book.isbn13, confirmedIsbn: c.book.isbn13, publisher: c.book.publisher, alternates: c.alternates.length ? c.alternates : undefined, needsChoice: c.book.isbn13 ? null : 'ISBN 이 없어 자동 신청을 못 해요' });
    } else {
      add.push({ ...base, authors: e.author ? [e.author] : undefined, publisher: e.publisher ?? null, isbn13: null, needsChoice: c.status === 'none' ? '못 찾은 책이에요. 찾기에서 골라 주세요' : (c.reason ?? '어느 책인지 골라 주세요') });
    }
  }
  if (!add.length) {
    cancelBatch();
    document.body.classList.remove('has-batch');
    return ctx.render();
  }
  ctx.repo.saveReadingList([...items, ...add]);
  const now = new Date().toISOString();
  const from = src?.kind === 'purple' ? '퍼플 추천도서에 들어옴' : src?.kind === 'photo' ? '커리큘럼 사진으로 들어옴' : '커리큘럼에 들어옴';
  if (src && src.kind !== 'paste') ctx.repo.addBookEvents(add.map((i) => ({ key: titleOf(i.title), title: i.title, at: now, kind: 'curriculum' as const, text: i.needBy ? `${from} · 수업 ${md(i.needBy)}` : from })));
  const onSaved = state.src?.onSaved;
  cancelBatch();
  document.body.classList.remove('has-batch');
  onSaved?.(add);
  ctx.toast(`${add.length}권 담았어요`);
  ctx.render();
}

/** 이력 키 (학원 커리큘럼 키와 같은 규칙) */
export const titleOf = (t: string) => t.replace(/\(\s*\d\s*\/\s*\d\s*\)/g, '').replace(/[\s·.,:;!?'"()\-]/g, '').toLowerCase();
