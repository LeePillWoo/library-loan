// 웹앱 진입점. 화면 5개(검색·읽을 목록·내 신청·도서관·설정)를 하단 탭으로 오간다.
// 원칙: 신청 버튼은 사용자가 도서관 홈페이지에서 직접 누른다. 앱은 그 화면을 열어 주고 기록만 돕는다.
import { LIBRARIES, isTemporarilyClosed, pickupProblem, toIsoDate } from '../../src/core/libraries.ts';
import { PICKUP_CONFIG } from '../../src/core/pickup.ts';
import { RULES, computeQuota, recordDates, type LoanRecord, type RecordKind, type RecordStatus } from '../../src/core/quota.ts';
import { groupByWeek, moveItem, nextOrder, renumber, weekStart, type ReadingItem } from '../../src/core/schedule.ts';
import { sortByMyLibraries, sortLibraries } from '../../src/core/sort.ts';
import type { Advice, BookCandidate, HoldingState, Library } from '../../src/core/types.ts';
import { LINKS } from '../../src/core/urls.ts';
import { Api, type AppConfig, type Availability } from './api.ts';
import { LocalStorageStore, Repo, newId } from './storage.ts';

const repo = new Repo(new LocalStorageStore());
const api = new Api(() => repo.settings().apiBase || (window as { LIBRARY_LOAN_API?: string }).LIBRARY_LOAN_API || '');

const FALLBACK_CONFIG: AppConfig = {
  libraries: LIBRARIES,
  pickup: PICKUP_CONFIG,
  rules: RULES,
  links: LINKS,
  mock: { book: true, holdings: true },
};
let config: AppConfig = repo.cachedConfig<AppConfig>() ?? FALLBACK_CONFIG;
let serverOk: boolean | null = null;

// ---------- 작은 도우미 ----------
const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const libs = () => config.libraries;
const lib = (id: string | null | undefined) => libs().find((l) => l.id === id);
const libName = (id: string | null | undefined) => lib(id)?.name ?? id ?? '-';
const today = () => toIsoDate(new Date());
const md = (iso: string | null | undefined) => (iso ? `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}` : '-');

function toast(msg: string) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2200);
}

function currentPickupId(): string {
  const s = repo.settings();
  const saved = s.defaultPickupId && lib(s.defaultPickupId);
  if (saved && !pickupProblem(saved)) return saved.id;
  return config.pickup.defaultPickupId;
}

function pickupSelect(name: string, selected: string | null, includeEmpty = false): string {
  const opts = libs().filter((l) => !pickupProblem(l));
  return `<select name="${name}">${includeEmpty ? '<option value="">설정 기본값 사용</option>' : ''}${opts
    .map((l) => `<option value="${l.id}" ${l.id === selected ? 'selected' : ''}>${esc(l.name)}</option>`)
    .join('')}</select>`;
}

// ---------- 라우터 ----------
type Tab = 'search' | 'reading' | 'records' | 'libraries' | 'settings';
const TABS: Array<[Tab, string, string]> = [
  ['search', '찾기', 'M10.5 18a7.5 7.5 0 1 1 5.3-2.2L21 21'],
  ['reading', '읽을 목록', 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11'],
  ['records', '내 신청', 'M7 3h10v18l-5-3.5L7 21zM10 8h4'],
  ['libraries', '도서관', 'M3 21h18M5 21V10l7-5 7 5v11M9 21v-6h6v6'],
  ['settings', '설정', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 12h2m12 0h2M12 4v2m0 12v2'],
];

function currentTab(): Tab {
  const t = location.hash.replace('#', '').split('?')[0] as Tab;
  return TABS.some(([k]) => k === t) ? t : 'search';
}

function renderNav() {
  const tab = currentTab();
  $('#tabs').innerHTML = TABS.map(
    ([k, label, path]) =>
      `<a href="#${k}" class="tab ${k === tab ? 'on' : ''}" ${k === tab ? 'aria-current="page"' : ''}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg><span>${label}</span></a>`,
  ).join('');
}

function render() {
  renderNav();
  const view = $('#view');
  const tab = currentTab();
  view.scrollTop = 0;
  if (tab === 'search') renderSearch(view);
  if (tab === 'reading') renderReading(view);
  if (tab === 'records') renderRecords(view);
  if (tab === 'libraries') renderLibraries(view);
  if (tab === 'settings') renderSettings(view);
}

// ---------- 찾기 ----------
interface SearchState {
  query: string;
  candidates: BookCandidate[] | null;
  chosen: BookCandidate | null;
  availability: Availability | null;
  pickupOverride: string | null;
  loading: boolean;
  error: string | null;
  showAll: boolean;
}
const search: SearchState = {
  query: '',
  candidates: null,
  chosen: null,
  availability: null,
  pickupOverride: null,
  loading: false,
  error: null,
  showAll: false,
};

function renderSearch(view: HTMLElement) {
  const s = search;
  view.innerHTML = `
    <header class="page-head"><h1>책 찾기</h1>${mockBadge()}</header>
    <form id="search-form" class="search-bar" role="search">
      <input name="q" type="search" inputmode="search" enterkeyhint="search" placeholder="제목, 저자 또는 ISBN" value="${esc(s.query)}" autocomplete="off" />
      <button class="btn primary" type="submit">찾기</button>
    </form>
    ${s.error ? `<p class="error">${esc(s.error)}</p>` : ''}
    ${s.loading ? '<p class="muted pad">찾는 중…</p>' : ''}
    ${!s.loading && s.availability && s.chosen ? availabilityHtml(s.chosen, s.availability) : ''}
    ${!s.loading && !s.availability && s.candidates ? candidatesHtml(s.candidates) : ''}
    ${!s.loading && !s.candidates && !s.availability ? searchHint() : ''}
  `;
  const form = $<HTMLFormElement>('#search-form', view);
  form.onsubmit = (e) => {
    e.preventDefault();
    const q = String(new FormData(form).get('q') ?? '').trim();
    if (q) void doSearch(q);
  };
  view.querySelectorAll<HTMLElement>('[data-pick]').forEach((el) => {
    el.onclick = () => void choose(s.candidates![Number(el.dataset.pick)]!);
  });
  bindAvailability(view);
}

function mockBadge() {
  if (serverOk === false) return '<span class="badge warn">서버 연결 안 됨</span>';
  return config.mock.holdings ? '<span class="badge warn" title="정보나루 키가 없어 샘플 데이터를 보여줘요">샘플 데이터</span>' : '';
}

function searchHint() {
  const q = computeQuota(repo.records(), repo.settings().loansNow, config.rules);
  return `
    <section class="card soft">
      <p><b>${esc(libName(currentPickupId()))}</b>에서 받기${config.pickup.defaultIsProvisional && !repo.settings().defaultPickupId ? ' <span class="badge">임시</span>' : ''}</p>
      <p class="muted">상호대차 ${q.interloanLeft}권 · 예약 ${q.reservationLeft}권 더 할 수 있어요</p>
    </section>
    <ol class="steps">
      <li>책을 찾아 고르면 안양·의왕 도서관별 상태가 나와요.</li>
      <li>"신청 화면 열기"를 누르면 안양시 도서관 홈페이지가 열려요. <b>신청 버튼은 직접</b> 누르세요.</li>
      <li>신청했으면 "신청함"으로 기록해 두면 남은 권수와 기한을 챙겨 드려요.</li>
    </ol>`;
}

function candidatesHtml(cands: BookCandidate[]) {
  if (!cands.length) return '<p class="muted pad">찾은 책이 없어요. 다른 검색어로 해 보세요.</p>';
  return `<p class="muted pad">${cands.length > 1 ? '어떤 책인가요? 골라 주세요.' : '이 책이 맞나요?'}</p>
    <ul class="list">${cands
      .map(
        (b, i) => `<li><button class="book-row" data-pick="${i}" ${b.isbn13 ? '' : 'disabled'}>
          ${cover(b)}
          <span class="book-meta"><b>${esc(b.title)}</b>
          <span>${esc(b.authors.join(', '))}</span>
          <span class="muted">${esc([b.publisher, b.year].filter(Boolean).join(' · '))}${b.isbn13 ? '' : ' · ISBN 없음'}</span></span>
        </button></li>`,
      )
      .join('')}</ul>`;
}

function cover(b: BookCandidate) {
  return b.thumbnail
    ? `<img class="cover" src="${esc(b.thumbnail)}" alt="" loading="lazy" />`
    : `<span class="cover blank" aria-hidden="true">${esc(b.title.slice(0, 1))}</span>`;
}

const STATE_LABEL: Record<HoldingState, [string, string]> = {
  available: ['대출가능', 'ok'],
  onLoan: ['대출중', 'busy'],
  notOwned: ['미소장', 'none'],
  unknown: ['확인 불가', 'none'],
};

function availabilityHtml(book: BookCandidate, a: Availability) {
  const s = repo.settings();
  const pickupId = a.pickupId;
  const rows = sortByMyLibraries(
    a.holdings.filter((h) => search.showAll || h.state !== 'notOwned' || s.myLibraryIds.includes(h.libraryId)),
    s.myLibraryIds,
    s.onlyMyLibraries && !search.showAll,
  );
  const hidden = a.holdings.length - rows.length;
  const quota = computeQuota(repo.records(), s.loansNow, config.rules);
  return `
    <section class="book-head">
      ${cover(book)}
      <div><h2>${esc(book.title)}</h2><p>${esc(book.authors.join(', '))}</p><p class="muted">${esc(book.publisher ?? '')} · ISBN ${esc(a.isbn13)}</p></div>
    </section>
    ${adviceHtml(a.advice, quota.interloanLeft, quota.reservationLeft)}
    <section class="card">
      <div class="row-between"><h3>도서관별 상태</h3>
        <button class="link" data-act="toggle-all">${search.showAll ? '간단히' : '전체 보기'}</button></div>
      <table class="status"><tbody>${rows
        .map((h) => {
          const l = lib(h.libraryId);
          const [label, cls] = STATE_LABEL[h.state];
          const reservable = h.state === 'onLoan' && l?.city === 'anyang' ? ' · 예약가능' : '';
          const closed = l && isTemporarilyClosed(l) ? ' <span class="badge">휴관</span>' : '';
          const mine = h.libraryId === pickupId ? ' <span class="badge accent">수령처</span>' : '';
          return `<tr><th>${esc(libName(h.libraryId))}${closed}${mine}<small>${l?.city === 'uiwang' ? '의왕' : '안양'}</small></th>
            <td><span class="state ${cls}">${label}${reservable}</span></td></tr>`;
        })
        .join('')}</tbody></table>
      ${hidden > 0 ? `<p class="muted small">미소장 ${hidden}곳 숨김</p>` : ''}
    </section>
    <section class="card">
      <label class="field"><span>받을 도서관</span>${pickupSelect('pickup', pickupId)}</label>
      ${a.pickupDecision.warnings.map((w) => `<p class="muted small">${esc(w)}</p>`).join('')}
    </section>
    <section class="actions-sticky">
      <button class="btn ghost" data-act="add-reading">읽을 목록에 추가</button>
    </section>
    <ul class="caveats">${a.caveats.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>`;
}

function adviceHtml(adv: Advice, interloanLeft: number, reservationLeft: number) {
  const open = (label: string) => `<a class="btn primary big" href="${esc(search.availability!.links.anyangSearch)}" target="_blank" rel="noopener" data-act="opened">${label}</a>`;
  let actions = '';
  let tone = 'ok';
  switch (adv.kind) {
    case 'interloan':
      actions = `${open('상호대차 신청 화면 열기')}
        <button class="btn" data-act="record" data-kind="interloan">신청함으로 기록</button>
        ${interloanLeft <= 0 ? '<p class="error small">지금은 상호대차 한도가 찼어요. 내 신청 탭을 확인하세요.</p>' : `<p class="muted small">상호대차 ${interloanLeft}권 더 가능</p>`}`;
      break;
    case 'walkIn':
      actions = `<a class="btn" href="#libraries">도서관 정보 보기</a>`;
      break;
    case 'reserveAtPickup':
    case 'reserveOrWatch':
      tone = 'busy';
      actions =
        adv.kind === 'reserveOrWatch' && adv.watchOnly
          ? '<p class="muted small">감시·알림은 다음 버전에서 지원해요.</p>'
          : `${open('예약 화면 열기')}<button class="btn" data-act="record" data-kind="reservation">예약함으로 기록</button>
             <p class="muted small">예약 ${reservationLeft}권 더 가능</p>`;
      break;
    case 'uiwangOnly':
      tone = 'busy';
      actions = `<a class="btn" href="${esc(search.availability!.links.chaekbada)}" target="_blank" rel="noopener">책바다 (국립중앙도서관)</a>
        <a class="btn ghost" href="#libraries">의왕 도서관 정보</a>`;
      break;
    case 'wishBook':
      tone = 'none';
      actions = `<a class="btn" href="${esc(search.availability!.links.wishBook)}" target="_blank" rel="noopener">희망도서 신청 안내</a>
        <a class="btn ghost" href="${esc(search.availability!.links.anyangSearch)}" target="_blank" rel="noopener">홈페이지에서 확인</a>`;
      break;
  }
  return `<section class="card advice ${tone}"><p>${esc(adv.message)}</p><div class="stack">${actions}</div></section>`;
}

function bindAvailability(view: HTMLElement) {
  const a = search.availability;
  if (!a) return;
  view.querySelector<HTMLElement>('[data-act="toggle-all"]')!.onclick = () => {
    search.showAll = !search.showAll;
    render();
  };
  const sel = view.querySelector<HTMLSelectElement>('select[name="pickup"]');
  if (sel)
    sel.onchange = () => {
      search.pickupOverride = sel.value;
      void choose(search.chosen!);
    };
  view.querySelectorAll<HTMLElement>('[data-act="record"]').forEach((btn) => {
    btn.onclick = () => recordFromAvailability(btn.dataset.kind as RecordKind);
  });
  view.querySelector<HTMLElement>('[data-act="add-reading"]')!.onclick = () => {
    const b = search.chosen!;
    const items = repo.readingList();
    if (items.some((i) => i.isbn13 && i.isbn13 === b.isbn13)) return toast('이미 읽을 목록에 있어요');
    items.push({ id: newId(), title: b.title, authors: b.authors, isbn13: b.isbn13, week: null, order: nextOrder(items) });
    repo.saveReadingList(items);
    toast('읽을 목록에 넣었어요');
  };
}

function recordFromAvailability(kind: RecordKind) {
  const a = search.availability!;
  const b = search.chosen!;
  const adv = a.advice;
  const libraryId =
    adv.kind === 'interloan'
      ? adv.sourceLibraryIds[0]!
      : adv.kind === 'reserveAtPickup'
        ? adv.pickupId
        : adv.kind === 'reserveOrWatch'
          ? (adv.reservableLibraryIds[0] ?? a.pickupId)
          : a.pickupId;
  const records = repo.records();
  records.unshift({
    id: newId(),
    kind,
    title: b.title,
    isbn13: b.isbn13,
    libraryId,
    pickupId: kind === 'interloan' ? a.pickupId : null,
    status: 'requested',
    requestedAt: today(),
  });
  repo.saveRecords(records);
  toast(kind === 'interloan' ? '상호대차 신청을 기록했어요' : '예약을 기록했어요');
  location.hash = '#records';
}

async function doSearch(q: string) {
  Object.assign(search, { query: q, candidates: null, chosen: null, availability: null, error: null, loading: true, showAll: false });
  render();
  try {
    const r = await api.search(q);
    search.candidates = r.candidates;
    search.loading = false;
    if (r.candidates.length === 1 && r.candidates[0]!.isbn13) return choose(r.candidates[0]!);
  } catch (e) {
    search.error = (e as Error).message;
    search.loading = false;
  }
  render();
}

async function choose(b: BookCandidate) {
  search.chosen = b;
  search.loading = true;
  search.error = null;
  render();
  try {
    search.availability = await api.availability(b.isbn13!, search.pickupOverride, repo.settings().defaultPickupId);
  } catch (e) {
    search.error = (e as Error).message;
  }
  search.loading = false;
  render();
}

/** 읽을 목록 등 다른 화면에서 바로 찾기 */
function searchFor(item: { title: string; isbn13?: string | null; authors?: string[] }) {
  location.hash = '#search';
  if (item.isbn13) {
    Object.assign(search, { query: item.title, candidates: null, availability: null, pickupOverride: null, showAll: false });
    void choose({ title: item.title, authors: item.authors ?? [], publisher: null, isbn13: item.isbn13, isbn10: null, thumbnail: null, year: null });
  } else void doSearch(item.title);
}

// ---------- 읽을 목록 (주차별) ----------
let editingId: string | null = null;

function renderReading(view: HTMLElement) {
  const items = repo.readingList();
  const groups = groupByWeek(items);
  const thisWeek = weekStart(today());
  view.innerHTML = `
    <header class="page-head"><h1>읽을 목록</h1><span class="muted">${items.filter((i) => !i.done).length}권</span></header>
    <form id="add-form" class="card add-form">
      <input name="title" placeholder="책 제목" required autocomplete="off" />
      <div class="row"><label class="field grow"><span>읽을 주</span><input name="week" type="date" /></label>
      <button class="btn primary" type="submit">추가</button></div>
    </form>
    ${groups.length ? '' : '<p class="muted pad">아직 없어요. 찾기 화면에서 "읽을 목록에 추가"를 누르거나 위에 제목을 적어 넣으세요.</p>'}
    ${groups
      .map(
        (g) => `<section class="week ${g.week === thisWeek ? 'now' : ''}">
        <h3>${esc(g.label)}${g.week === thisWeek ? ' <span class="badge accent">이번 주</span>' : ''}</h3>
        <ul class="list">${g.items.map((i) => readingItemHtml(i)).join('')}</ul></section>`,
      )
      .join('')}`;
  const form = $<HTMLFormElement>('#add-form', view);
  form.onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const title = String(fd.get('title') ?? '').trim();
    if (!title) return;
    const week = String(fd.get('week') ?? '') || null;
    items.push({ id: newId(), title, week: week ? weekStart(week) : null, order: nextOrder(items) });
    repo.saveReadingList(items);
    render();
  };
  view.querySelectorAll<HTMLElement>('[data-ri]').forEach((el) => {
    el.onclick = () => readingAction(el.dataset.ri!, el.dataset.id!, el);
  });
}

function readingItemHtml(i: ReadingItem) {
  if (editingId === i.id)
    return `<li class="item editing" data-item="${i.id}">
      <input name="title" value="${esc(i.title)}" />
      <label class="field"><span>읽을 주</span><input name="week" type="date" value="${esc(i.week ?? '')}" /></label>
      <input name="memo" placeholder="메모" value="${esc(i.memo ?? '')}" />
      <div class="row"><button class="btn primary" data-ri="save" data-id="${i.id}">저장</button>
      <button class="btn ghost" data-ri="cancel" data-id="${i.id}">취소</button>
      <button class="btn danger" data-ri="delete" data-id="${i.id}">삭제</button></div></li>`;
  return `<li class="item ${i.done ? 'done' : ''}">
    <button class="check" data-ri="done" data-id="${i.id}" aria-label="${i.done ? '다 읽음 취소' : '다 읽음'}">${i.done ? '✓' : ''}</button>
    <span class="item-main" data-ri="edit" data-id="${i.id}"><b>${esc(i.title)}</b>${i.memo ? `<small>${esc(i.memo)}</small>` : ''}</span>
    <span class="item-tools">
      <button class="icon" data-ri="up" data-id="${i.id}" aria-label="위로">▲</button>
      <button class="icon" data-ri="down" data-id="${i.id}" aria-label="아래로">▼</button>
      <button class="btn small" data-ri="find" data-id="${i.id}">찾기</button>
    </span></li>`;
}

function readingAction(act: string, id: string, el: HTMLElement) {
  let items = repo.readingList();
  const item = items.find((i) => i.id === id);
  if (!item) return;
  if (act === 'up' || act === 'down') items = moveItem(items, id, act === 'up' ? -1 : 1);
  if (act === 'done') item.done = !item.done;
  if (act === 'edit') editingId = id;
  if (act === 'cancel') editingId = null;
  if (act === 'delete') {
    if (!confirm(`"${item.title}"을(를) 목록에서 지울까요?`)) return;
    items = renumber(items.filter((i) => i.id !== id));
    editingId = null;
  }
  if (act === 'save') {
    const li = el.closest('[data-item]')!;
    item.title = ($<HTMLInputElement>('input[name=title]', li).value || item.title).trim();
    const w = $<HTMLInputElement>('input[name=week]', li).value;
    item.week = w ? weekStart(w) : null;
    item.memo = $<HTMLInputElement>('input[name=memo]', li).value.trim() || null;
    editingId = null;
  }
  if (act === 'find') return searchFor(item);
  repo.saveReadingList(items);
  render();
}

// ---------- 내 신청 (기록·남은 권수·기한) ----------
const STATUS_LABEL: Record<RecordStatus, string> = {
  requested: '신청함',
  arrived: '도착',
  borrowed: '대출중',
  returned: '반납',
  cancelled: '취소',
};

function renderRecords(view: HTMLElement) {
  const s = repo.settings();
  const records = repo.records();
  const q = computeQuota(records, s.loansNow, config.rules);
  const r = config.rules;
  const active = records.filter((x) => x.status !== 'returned' && x.status !== 'cancelled');
  const past = records.filter((x) => x.status === 'returned' || x.status === 'cancelled');
  view.innerHTML = `
    <header class="page-head"><h1>내 신청</h1></header>
    <section class="card quota">
      <div class="stepper"><span>지금 빌린 책</span>
        <button class="icon" data-q="-1" aria-label="한 권 빼기">−</button><b>${q.loansNow}</b>
        <button class="icon" data-q="1" aria-label="한 권 더하기">+</button></div>
      <p class="muted small">지금 더 할 수 있는 권수</p>
      <div class="quota-grid">
        <div><b>${q.interloanLeft}</b><span>상호대차</span><small>진행 ${q.activeInterloans}/${r.interloanMax}</small></div>
        <div><b>${q.reservationLeft}</b><span>예약</span><small>진행 ${q.activeReservations}/${r.reservationMax}</small></div>
        <div><b>${Math.max(0, r.loanMax - q.loansNow - q.activeInterloans)}</b><span>대출 여유</span><small>한도 ${r.loanMax}권</small></div>
      </div>
      ${q.warnings.map((w) => `<p class="error small">${esc(w)}</p>`).join('')}
      <p class="muted small">상호대차는 대출 한도에 포함 · 대출 ${r.loanDays}일, 연장 불가 · 배송 ${r.deliveryDaysMin}~${r.deliveryDaysMax}일(주말·휴관일 제외)</p>
      <div class="row wrap"><a class="btn small ghost" href="${esc(config.links.anyangInterloanStatus ?? '')}" target="_blank" rel="noopener">홈페이지 상호대차 조회</a>
      <a class="btn small ghost" href="${esc(config.links.anyangReservationStatus ?? '')}" target="_blank" rel="noopener">홈페이지 예약 현황</a></div>
    </section>
    <div class="row-between pad"><h3>진행 중</h3><button class="btn small" data-act="manual">직접 추가</button></div>
    <div id="manual"></div>
    ${active.length ? `<ul class="list">${active.map(recordHtml).join('')}</ul>` : '<p class="muted pad">진행 중인 신청이 없어요.</p>'}
    ${past.length ? `<details class="pad"><summary>지난 기록 ${past.length}건</summary><ul class="list">${past.map(recordHtml).join('')}</ul></details>` : ''}`;
  view.querySelectorAll<HTMLElement>('[data-q]').forEach((b) => {
    b.onclick = () => {
      repo.saveSettings({ loansNow: Math.max(0, s.loansNow + Number(b.dataset.q)) });
      render();
    };
  });
  $('[data-act="manual"]', view).onclick = () => {
    $('#manual', view).innerHTML = `<form class="card" id="manual-form">
      <input name="title" placeholder="책 제목" required />
      <label class="field"><span>종류</span><select name="kind"><option value="interloan">상호대차</option><option value="reservation">예약</option></select></label>
      <label class="field"><span>책 있는 도서관</span><select name="libraryId">${libs().filter((l) => l.city === 'anyang').map((l) => `<option value="${l.id}">${esc(l.name)}</option>`).join('')}</select></label>
      <label class="field"><span>받을 곳</span>${pickupSelect('pickupId', currentPickupId())}</label>
      <label class="field"><span>신청일</span><input name="requestedAt" type="date" value="${today()}" /></label>
      <button class="btn primary">추가</button></form>`;
    const f = $<HTMLFormElement>('#manual-form', view);
    f.onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData(f);
      const kind = fd.get('kind') as RecordKind;
      const list = repo.records();
      list.unshift({
        id: newId(),
        kind,
        title: String(fd.get('title')).trim(),
        libraryId: String(fd.get('libraryId')),
        pickupId: kind === 'interloan' ? String(fd.get('pickupId')) : null,
        status: 'requested',
        requestedAt: String(fd.get('requestedAt') || today()),
      });
      repo.saveRecords(list);
      render();
    };
  };
  view.querySelectorAll<HTMLElement>('[data-rec]').forEach((el) => {
    const ev = el.tagName === 'BUTTON' ? 'onclick' : 'onchange';
    (el as HTMLElement & Record<string, unknown>)[ev] = () => recordAction(el);
  });
}

function recordHtml(r: LoanRecord) {
  const d = recordDates(r, config.rules);
  const where = r.kind === 'interloan' ? `${esc(libName(r.libraryId))} → ${esc(libName(r.pickupId))}` : esc(libName(r.libraryId));
  const dueSoon = d.dueDate && d.dueDate <= toIsoDate(new Date(Date.now() + 3 * 864e5));
  return `<li class="record">
    <div class="row-between"><span class="badge ${r.kind === 'interloan' ? 'accent' : ''}">${r.kind === 'interloan' ? '상호대차' : '예약'}</span>
      <select data-rec="status" data-id="${r.id}" aria-label="상태">${(Object.keys(STATUS_LABEL) as RecordStatus[])
        .map((k) => `<option value="${k}" ${k === r.status ? 'selected' : ''}>${STATUS_LABEL[k]}</option>`)
        .join('')}</select></div>
    <b>${esc(r.title)}</b>
    <p class="muted small">${where} · 신청 ${md(r.requestedAt)}</p>
    <dl class="dates">
      ${d.arrivalFrom && r.status === 'requested' ? `<div><dt>도착 예상</dt><dd>${md(d.arrivalFrom)}~${md(d.arrivalTo)}</dd></div>` : ''}
      ${r.status === 'requested' || r.status === 'arrived' ? `<div><dt>수령 기한</dt><dd><input type="date" data-rec="pickupDeadline" data-id="${r.id}" value="${esc(r.pickupDeadline ?? '')}" aria-label="수령 기한 (도착 문자 참고)" /></dd></div>` : ''}
      ${r.status === 'borrowed' || r.status === 'returned' ? `<div><dt>대출일</dt><dd><input type="date" data-rec="borrowedAt" data-id="${r.id}" value="${esc(r.borrowedAt ?? '')}" /></dd></div>` : ''}
      ${d.dueDate ? `<div><dt>반납 기한</dt><dd class="${dueSoon && r.status === 'borrowed' ? 'error' : ''}">${md(d.dueDate)}</dd></div>` : ''}
    </dl>
    <button class="link danger small" data-rec="delete" data-id="${r.id}">기록 지우기</button>
  </li>`;
}

function recordAction(el: HTMLElement) {
  let list = repo.records();
  const r = list.find((x) => x.id === el.dataset.id);
  if (!r) return;
  const act = el.dataset.rec;
  const val = (el as HTMLInputElement).value;
  if (act === 'status') {
    const prev = r.status;
    r.status = val as RecordStatus;
    if (r.status === 'borrowed' && !r.borrowedAt) r.borrowedAt = today();
    // 대출로 넘어가면 지금 빌린 책 수도 하나 늘린다 (사용자가 고칠 수 있음)
    if (r.status === 'borrowed' && prev !== 'borrowed') repo.saveSettings({ loansNow: repo.settings().loansNow + 1 });
    if (prev === 'borrowed' && r.status === 'returned') repo.saveSettings({ loansNow: Math.max(0, repo.settings().loansNow - 1) });
  }
  if (act === 'pickupDeadline') r.pickupDeadline = val || null;
  if (act === 'borrowedAt') r.borrowedAt = val || null;
  if (act === 'delete') {
    if (!confirm('이 기록을 지울까요?')) return;
    list = list.filter((x) => x.id !== r.id);
  }
  repo.saveRecords(list);
  render();
}

// ---------- 도서관 (내 도서관 선택·정렬, 정보) ----------
function renderLibraries(view: HTMLElement) {
  const s = repo.settings();
  const sorted = sortLibraries(libs(), s.myLibraryIds);
  const pickupId = currentPickupId();
  view.innerHTML = `
    <header class="page-head"><h1>도서관</h1></header>
    <p class="muted pad">별표한 도서관이 "내 도서관"이에요. 상태표가 이 순서대로 나와요.</p>
    <label class="toggle pad"><input type="checkbox" id="only-mine" ${s.onlyMyLibraries ? 'checked' : ''} /> 상태표에 내 도서관만 보기</label>
    <ul class="list">${sorted.map((l) => libraryHtml(l, s.myLibraryIds, pickupId)).join('')}</ul>
    <p class="muted small pad">휴관 정보는 config/libraries.json 에서 고칠 수 있어요. 빈 칸은 아직 확인 전이에요.</p>`;
  $<HTMLInputElement>('#only-mine', view).onchange = (e) => {
    repo.saveSettings({ onlyMyLibraries: (e.target as HTMLInputElement).checked });
  };
  view.querySelectorAll<HTMLElement>('[data-lib]').forEach((b) => {
    b.onclick = () => {
      const id = b.dataset.id!;
      let mine = [...repo.settings().myLibraryIds];
      const i = mine.indexOf(id);
      if (b.dataset.lib === 'star') mine = i >= 0 ? mine.filter((x) => x !== id) : [...mine, id];
      if (b.dataset.lib === 'up' && i > 0) [mine[i - 1], mine[i]] = [mine[i]!, mine[i - 1]!];
      if (b.dataset.lib === 'down' && i >= 0 && i < mine.length - 1) [mine[i + 1], mine[i]] = [mine[i]!, mine[i + 1]!];
      if (b.dataset.lib === 'pickup') {
        repo.saveSettings({ defaultPickupId: id });
        toast(`${libName(id)}을(를) 기본 수령처로 정했어요`);
      }
      repo.saveSettings({ myLibraryIds: mine });
      render();
    };
  });
}

function libraryHtml(l: Library, mine: string[], pickupId: string) {
  const starred = mine.includes(l.id);
  const closedNow = isTemporarilyClosed(l);
  const problem = pickupProblem(l);
  const info = (label: string, v: string | null | undefined) => `<div><dt>${label}</dt><dd>${v ? esc(v) : '<span class="muted">확인 전</span>'}</dd></div>`;
  return `<li class="lib ${starred ? 'mine' : ''}">
    <div class="row-between">
      <button class="star" data-lib="star" data-id="${l.id}" aria-pressed="${starred}" aria-label="내 도서관">${starred ? '★' : '☆'}</button>
      <details class="grow"><summary><b>${esc(l.name)}</b> <small class="muted">${l.city === 'uiwang' ? '의왕' : '안양'}${l.kind === 'small' ? ' · 작은도서관' : l.kind === 'smart' ? ' · 스마트' : ''}</small>
        ${closedNow ? '<span class="badge warn">임시휴관</span>' : ''}${l.id === pickupId ? '<span class="badge accent">수령처</span>' : ''}</summary>
        <dl class="info">
          ${info('주소', l.address)}
          <div><dt>전화</dt><dd>${l.tel ? `<a href="tel:${esc(l.tel)}">${esc(l.tel)}</a>` : '<span class="muted">확인 전</span>'}</dd></div>
          ${info('개관 시간', l.hours)}
          ${info('정기 휴관', l.closedDays?.length ? `매주 ${l.closedDays.join('·')}요일` : (l.closedText ?? null))}
          ${l.temporaryClosure ? info('임시 휴관', l.temporaryClosure.note + (l.temporaryClosure.until ? ` (~${l.temporaryClosure.until})` : '')) : ''}
          <div><dt>수령처</dt><dd>${problem ? esc(problem) : l.id === pickupId ? '기본 수령처' : `<button class="btn small" data-lib="pickup" data-id="${l.id}">기본 수령처로</button>`}</dd></div>
        </dl></details>
      ${starred ? `<span class="item-tools"><button class="icon" data-lib="up" data-id="${l.id}" aria-label="위로">▲</button><button class="icon" data-lib="down" data-id="${l.id}" aria-label="아래로">▼</button></span>` : ''}
    </div></li>`;
}

// ---------- 설정 ----------
function renderSettings(view: HTMLElement) {
  const s = repo.settings();
  view.innerHTML = `
    <header class="page-head"><h1>설정</h1></header>
    <form id="settings" class="card">
      <label class="field"><span>기본 수령처</span>${pickupSelect('defaultPickupId', s.defaultPickupId, true)}</label>
      <p class="muted small">설정 기본값: ${esc(libName(config.pickup.defaultPickupId))}${config.pickup.defaultIsProvisional ? ` (${esc(config.pickup.provisionalNote)})` : ''}</p>
      <label class="field"><span>집 주소·메모 (이 폰에만 저장)</span><input name="homeMemo" value="${esc(s.homeMemo)}" placeholder="가까운 도서관 고를 때 참고용" /></label>
      <label class="field"><span>서버 주소</span><input name="apiBase" value="${esc(s.apiBase)}" placeholder="비우면 이 웹앱과 같은 주소" inputmode="url" /></label>
      <button class="btn primary">저장</button>
    </form>
    <section class="card">
      <h3>데이터</h3>
      <p class="muted small">읽을 목록·신청 기록·설정은 이 폰에만 저장돼요. 다른 폰으로 옮길 땐 내보내기/가져오기를 쓰세요.</p>
      <div class="row wrap"><button class="btn small" data-act="export">내보내기</button>
      <label class="btn small ghost">가져오기<input type="file" accept="application/json" hidden id="import" /></label></div>
    </section>
    <section class="card">
      <h3>앱 정보</h3>
      <p class="small">서버: ${serverOk === false ? '<span class="error">연결 안 됨</span>' : serverOk ? '연결됨' : '확인 중'} · 데이터: ${config.mock.holdings ? '샘플(정보나루 키 없음)' : '정보나루'}</p>
      <p class="muted small">이 앱은 조회만 해요. 도서관 로그인·신청 버튼은 항상 직접 누르세요.</p>
    </section>`;
  const f = $<HTMLFormElement>('#settings', view);
  f.onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(f);
    repo.saveSettings({
      defaultPickupId: String(fd.get('defaultPickupId') || '') || null,
      homeMemo: String(fd.get('homeMemo') ?? ''),
      apiBase: String(fd.get('apiBase') ?? '').trim(),
    });
    toast('저장했어요');
    void loadConfig();
  };
  $('[data-act="export"]', view).onclick = () => {
    const blob = new Blob([JSON.stringify(repo.exportAll(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `library-loan-${today()}.json`;
    a.click();
  };
  $<HTMLInputElement>('#import', view).onchange = async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      repo.importAll(JSON.parse(await file.text()));
      toast('가져왔어요');
      render();
    } catch {
      toast('파일을 읽지 못했어요');
    }
  };
}

// ---------- 시작 ----------
async function loadConfig() {
  try {
    config = await api.config();
    repo.cacheConfig(config);
    serverOk = true;
  } catch {
    serverOk = false;
  }
  render();
}

window.addEventListener('hashchange', render);
render();
void loadConfig();

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

