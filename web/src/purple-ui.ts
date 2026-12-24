import { emptyShelf } from './shelf.ts';
import { avatar, avatarPicker, forgetAvatar, saveAvatar } from './avatar.ts';
// 퍼플아카데미 추천도서 (APK 전용). 읽을 목록 > 학원 카드의 [MSC | 퍼플] 중 '퍼플'.
// 퍼플 책은 상호대차하지 않는다. "그 책이 어느 도서관에 있는지"만 본다 (안양 모든 도서관 + 의왕 글로벌도서관).
// - 계정: 별명·아이디·비밀번호·로그인 유지(기본 켜짐). 아이디·비밀번호는 보관함에만(purple-client.ts)
// - 매주 월요일 오전 11시 백그라운드가 가져와 알린다(auto-entry.ts mode=purple). '추천도서 가져오기' 버튼도 그대로
// - 책 카드: 표지·복습/단계/미션·F/NF·장르·AR 칩 + 소장 배지. 배지를 누르면 도서관별 상태·반납예정일·청구기호
// - 지난 주 책은 '지난 추천'으로 접는다. 탭 맨 위 도구 줄(MSC 탭과 같은 모양, book-card.ts): [추천도서 가져오기] · [텍스트로 보기] · [인쇄]
//   텍스트로 보기 = 도서관별로 묶은 글을 가운데 팝업에(text-popup.ts, 안에 [복사]), 인쇄 = 아래 책 카드 그대로 A4(print-books.ts). 둘 다 개인 정보 없음
// - 도서관 순서: 도서관 탭 즐겨찾기(내 순서) 먼저
import { combineEntries, holdingStateText, libName, ownedCount, purpleBadge, purpleCopyText, sortHoldings, splitPurpleWeeks, type PurpleEntry, type PurpleWeek } from '../../src/core/purple.ts';
import { parsePurpleList, purpleBadges, type PurpleBook } from '../../src/sources/purple.ts';
import type { BatchCtx } from './batch-ui.ts';
import { bookCardHtml, justNow, refreshBtnHtml, toolRowHtml } from './book-card.ts';
import { purplePrintDoc } from '../../src/core/print-books.ts';
import { printBooks } from './print-books.ts';
import { openTextPopup } from './text-popup.ts';
import { ask } from './dialog.ts';
import { isNative } from './library.ts';
import { bookCover, bookInfoData, bookTitleBtn, type BookRowRef } from './book-row.ts';
import { purpleLoginOf, purpleSecretState, removePurpleSecret, savePurpleSecret, setPurplePassword } from './purple-client.ts';
import { maskLoginId } from '../../src/core/people.ts';
import { purpleFailNotice } from '../../src/core/session.ts';
import { mergeAccounts } from './accounts-ui.ts';
import { shortAuthor } from '../../src/core/purple-similar.ts';
import { purpleLike } from '../../src/core/purple-match.ts';
import { compareWorks, SIMILAR_TEXT } from '../../src/core/same-book.ts';
import { openSimilar } from './purple-similar.ts';
import { bindEditionLinks, editionLinkHtml } from './purple-edition.ts';
import { refreshPurple } from './purple-sync.ts';
import { newId, type PurpleAccount } from './storage.ts';

let ctx: BatchCtx;
const busy = new Set<string>();
export const isFetching = (id: string) => busy.has(id);
/** 계정이 바뀌면(추가·지우기·로그인 유지) 백그라운드 예약을 다시 건다 (main.ts 가 넣음) */
const hooks = { changed: () => {} };
export function setPurpleHooks(h: { changed: () => void }) {
  hooks.changed = h.changed;
}

export function purpleCtxReady(c: BatchCtx) {
  ctx = c;
}

const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '아직 안 함';
const label = (a: PurpleAccount | undefined) => a?.nickname.trim() || '퍼플 계정';
const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
const myIds = () => ctx.repo.settings().myLibraryIds ?? [];

/** 표지·제목을 누르면 책 정보: 도서관에서 찾은 책이 있으면 그 책(ISBN), 없으면 퍼플 제목으로 찾기 */
function refOf(e: PurpleEntry): BookRowRef {
  const b = e.book;
  const m = e.match;
  return m?.isbn13
    ? { title: m.title, isbn13: m.isbn13, authors: m.authors, cover: m.editions?.find((x) => x.isbn13 === m.isbn13)?.thumbnail }
    : { title: b.title, authors: b.author ? [b.author] : [], cover: b.cover };
}

/** 책 한 권: 표지·제목·저자·칩 + 소장 배지(누르면 도서관별) */
function bookHtml(e: PurpleEntry, key: string): string {
  const { esc, icon } = ctx;
  const b = e.book;
  const badge = purpleBadge(e);
  const libs = sortHoldings(e.holdings, myIds());
  const fav = new Set(myIds());
  const canOpen = libs.length > 0;
  const body = `${
        canOpen
          ? `<button type="button" class="bchip ${badge.tone} pbadge" data-pb="${esc(key)}" aria-expanded="false" aria-controls="pl-${esc(key)}">${esc(badge.text)}${icon('down', 'pchev')}</button>
      <ul class="plibs" id="pl-${esc(key)}" hidden>${e.match ? `<li class="plib-book"><small class="meta">도서관 책 · ${esc(e.match.title)}${e.match.authors[0] ? ` · ${esc(shortAuthor(e.match.authors[0]))}` : ''}</small></li>` : ''}${libs
        .map(
          (h) => `<li><span class="plib-name">${fav.has(h.libraryId) ? `<span class="pfav" title="즐겨찾기">${icon('star')}<span class="sr-only">즐겨찾기</span></span>` : ''}${esc(libName(h.libraryId))}${h.otherEdition ? ' <span class="tag">다른 판</span>' : ''}</span>
          <span class="lib-state ${h.state === 'available' ? 'ok' : h.state === 'onLoan' ? 'busy' : ''}">${esc(holdingStateText(h))}</span>
          <small class="meta">청구기호 ${h.callNos.length ? esc(h.callNos.join(', ')) : '정보 없음'}</small></li>`,
        )
        .join('')}</ul>`
          : `<span class="bchip ${badge.tone}">${esc(badge.text)}</span>${e.status === 'error' && e.note ? `<small class="meta">${esc(e.note)}</small>` : ''}`
      }
      ${similarHtml(e)}${editionLinkHtml(ctx.esc, e)}`;
  return bookCardHtml({ cover: b.cover, title: b.title, author: b.author ? `${b.author}${b.series.length ? ` · ${b.series.join(', ')}` : ''}` : null, chips: purpleBadges(b).map((x) => [x]), body, ref: refOf(e) }, esc);
}

/** 못 찾았거나 찾은 책이 범위 안 도서관에 없을 때: '비슷한 책 찾기' (purple-similar.ts). 직접 고른 책은 '고른 책 바꾸기' */
function similarHtml(e: PurpleEntry): string {
  const k = ctx.esc(e.book.kplbn);
  if (e.match?.picked) return `<small class="meta">직접 고른 책 · <button type="button" class="link inline psim" data-psim="${k}">바꾸기</button></small>`;
  // 비슷하지만 확실하지 않은 책이 있으면 붙이지 않고 묻는다
  if (e.status === 'none' && e.suggestions?.some((s) => compareWorks(purpleLike(e.book), s).level !== 'no')) return `<small class="meta">${SIMILAR_TEXT}</small><button type="button" class="link inline psim" data-psim="${k}">비슷한 책 보기</button>`;
  if (e.status === 'none' || (e.status === 'found' && !e.holdings.length)) return `<button type="button" class="link inline psim" data-psim="${k}">비슷한 책 찾기</button>`;
  return '';
}

function weekHtml(w: PurpleWeek, multi: boolean, prefix: string, head = true): string {
  const { esc, repo } = ctx;
  const acc = repo.purpleAccounts().find((a) => a.id === w.accountId);
  const pending = w.entries.some((e) => e.status === 'pending');
  if (!head) return `<ul class="pbooks">${w.entries.map((e, i) => bookHtml(e, `${prefix}${i}`)).join('')}</ul>`;
  return `<div class="pweek-head"><b>${multi ? `${esc(label(acc))} · ` : ''}${md(w.week)} 주 추천 ${w.entries.length}권</b><small class="meta">${pending ? '도서관 찾는 중' : `도서관에 ${ownedCount(w.entries)}권`}</small></div>
    <ul class="pbooks">${w.entries.map((e, i) => bookHtml(e, `${prefix}${i}`)).join('')}</ul>`;
}

export function purpleHtml(): string {
  const { esc, icon, repo } = ctx;
  const list = repo.purpleAccounts();
  const { current, past } = splitPurpleWeeks(repo.purpleWeeks().filter((w) => list.some((a) => a.id === w.accountId)));
  const multi = list.length > 1;
  const rows = list
    .map((a) => {
      const b = busy.has(a.id);
      return `<li class="student">
        <div><b>${avatar(a.id,label(a),32)}${esc(label(a))}</b>${a.autoLogin ? '' : ' <small class="tag">로그인 유지 꺼짐</small>'}
          <small class="meta refresh-line">${b ? '가져오는 중' : justNow(a.lastFetchedAt) ? '방금 가져옴' : `가져옴 ${esc(when(a.lastFetchedAt))}`}${refreshBtnHtml({ attr: 'pp', action: 'fetch', id: a.id, busy: b, label: '추천도서 다시 가져오기' })}${a.lastFetchedAt && a.lastCount != null ? ` · ${a.lastCount}권` : ''}${a.autoLogin ? ' · 매주 월 오전 11시 자동' : ''}</small>
          ${a.lastError ? `<small class="warn-line">${esc(a.lastError)}</small>` : ''}</div>
        <div class="row wrap">
          <button class="btn small ghost" data-pp="edit" data-id="${a.id}">${icon('settings')}<span class="sr-only">퍼플 계정 설정</span></button>
        </div></li>`;
    })
    .join('');
  const thisWeek = combineEntries(current);
  return `${toolRowHtml({ attr: 'pp', empty: !thisWeek.length })}
    <div class="row-between"><p class="meta grow">퍼플 추천도서가 어느 도서관에 있는지 보여 줘요 (안양 모든 도서관 + 의왕 글로벌). 상호대차는 하지 않아요</p><button class="btn small" data-pp="add">${icon('plus')} 계정</button></div>
    ${list.length ? `<ul class="rows">${rows}</ul>` : '<p class="meta">퍼플 아이디·비밀번호는 이 폰 보관함(암호화)에만 두고, 이 폰에서 퍼플 서버로만 보내요</p>'}
    ${!thisWeek.length && !busy.size ? emptyShelf(list.length ? '이번 주 추천을 가져와 보세요' : '퍼플 계정을 추가하면 추천 책이 보여요') : ''}
    ${current.map((w, i) => weekHtml(w, multi, `c${i}-`)).join('')}
    ${
      past.length
        ? `<details class="ppast"><summary>지난 추천 (${past.length}주)</summary>${past
            .map((w, i) => `<details class="ppast-week"><summary>${multi ? `${esc(label(list.find((a) => a.id === w.accountId)))} · ` : ''}${md(w.week)} 주 · ${w.entries.length}권 · 도서관에 ${ownedCount(w.entries)}권</summary>${weekHtml(w, false, `p${i}-`, false)}</details>`)
            .join('')}</details>`
        : ''
    }`;
}

export function bindPurple(view: HTMLElement) {
  view.querySelectorAll<HTMLElement>('[data-pp]').forEach((el) => {
    el.onclick = () => {
      const id = el.dataset.id ?? '';
      const a = el.dataset.pp;
      if (a === 'add') void accountSheet(null);
      if (a === 'edit') void accountSheet(id);
      if (a === 'fetch') void fetchBooks(id);
      if (a === 'text') showThisWeekText();
      if (a === 'print') void printThisWeek();
    };
  });
  view.querySelectorAll<HTMLElement>('[data-psim]').forEach((b) => {
    b.onclick = () => openSimilar(ctx, b.dataset.psim ?? '');
  });
  bindEditionLinks(ctx, view);
  // 배지 → 도서관별 펼치기 (다시 그리지 않고 그 자리에서)
  view.querySelectorAll<HTMLButtonElement>('[data-pb]').forEach((b) => {
    b.onclick = () => {
      const list = document.getElementById(b.getAttribute('aria-controls') ?? '');
      if (!list) return;
      const open = b.getAttribute('aria-expanded') !== 'true';
      b.setAttribute('aria-expanded', String(open));
      list.hidden = !open;
    };
  });
}

function thisWeekWeeks() {
  const { repo } = ctx;
  const accs = repo.purpleAccounts();
  return splitPurpleWeeks(repo.purpleWeeks().filter((w) => accs.some((a) => a.id === w.accountId))).current;
}

/** 이번 주 퍼플 도서 전체를 도서관별로 묶은 글 (텍스트로 보기) */
export function thisWeekText(): string | null {
  const current = thisWeekWeeks();
  const entries = combineEntries(current);
  if (!entries.length) return null;
  const week = current.map((w) => w.week).sort().pop()!;
  return purpleCopyText(week, entries, myIds());
}

function showThisWeekText() {
  const text = thisWeekText();
  if (!text) return ctx.toast('이번 주 추천도서가 없어요');
  openTextPopup(ctx, '이번 주 퍼플 도서', text);
}

/** 인쇄: 화면의 이번 주 책 카드 그대로 (계정이 여럿이면 화면처럼 계정별 묶음, 이름 대신 순서 번호) */
async function printThisWeek() {
  const current = thisWeekWeeks();
  if (!current.some((w) => w.entries.length)) return ctx.toast('이번 주 추천도서가 없어요');
  const week = current.map((w) => w.week).sort().pop()!;
  const fetchedAt = current.map((w) => w.fetchedAt).sort().pop() ?? null;
  const doc = purplePrintDoc(week, current.map((w, i) => ({ label: `추천 ${i + 1} · ${md(w.week)} 주 ${w.entries.length}권`, entries: w.entries })), { myIds: myIds(), fetchedAt });
  await printBooks(doc, `퍼플 ${md(week)} 주 추천 도서`);
}

let saving = false;
/** 퍼플 계정 추가·설정 시트 (로그인 관리 화면에서도 연다) */
export async function accountSheet(id: string | null) {
  const { esc, repo } = ctx;
  const a = id ? repo.purpleAccounts().find((x) => x.id === id) ?? null : null;
  const st = a ? await purpleSecretState(a.id).catch(() => ({ saved: false, password: false })) : null;
  const hint = a ? await purpleLoginOf(a.id).then((x) => (x ? maskLoginId(x.login) : ''), () => '') : '';
  ctx.openSheet(`<h2>${a ? '퍼플 계정 설정' : '퍼플 계정 추가'}</h2>
    <form id="purple-form" class="stack">
      ${avatarPicker(a?.id,a?.nickname)}
      <label class="field"><span>별명 (화면에만)</span><input name="nickname" maxlength="12" autocomplete="off" placeholder="예: 첫째" value="${esc(a?.nickname ?? '')}" /></label>
      <label class="field"><span>퍼플 아이디 ${a ? '(바꿀 때만)' : ''}</span><input name="loginId" maxlength="40" ${a ? '' : 'required'} autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${a && st?.saved ? esc(hint ? `저장됨 ${hint}` : '저장되어 있어요') : ''}" /></label>
      <label class="field"><span>비밀번호 ${a ? '(바꿀 때만)' : ''}</span><input name="password" type="password" autocomplete="off" /></label>
      <label class="toggle sw"><span class="sw-text">로그인 유지 (자동 로그인)<small class="meta">비밀번호를 이 폰 안에서만 암호화해 두고, 로그인이 풀리면 앱이 알아서 다시 로그인해요. 끄면 가져올 때마다 비밀번호를 물어요</small></span><input type="checkbox" role="switch" class="switch" name="keep" ${a ? (a.autoLogin ? 'checked' : '') : 'checked'} /></label>
      <p class="meta">아이디·비밀번호는 우리 서버·백업·문제 내용 복사에 넣지 않아요</p>
      <div class="sheet-actions">${a ? '<button type="button" class="btn danger" data-pf="delete">계정 지우기</button>' : '<button type="button" class="btn" data-sheet="close">닫기</button>'}<button class="btn primary">${a ? '저장' : '추가하고 가져오기'}</button></div>
    </form>`, { center: true });
  const f = document.getElementById('purple-form') as HTMLFormElement;
  f.onsubmit = async (e) => {
    e.preventDefault();
    // 두 번 눌러 계정이 두 개 생기지 않게 (보관함 저장을 기다리는 사이)
    if (saving) return;
    const fd = new FormData(f);
    const nickname = String(fd.get('nickname') ?? '').trim();
    const loginId = String(fd.get('loginId') ?? '').trim();
    const password = String(fd.get('password') ?? '');
    const keep = fd.get('keep') === 'on';
    if (!a && !loginId) return ctx.toast('퍼플 아이디를 넣어 주세요');
    if (keep && !password && (loginId || !st?.password)) return ctx.toast('로그인 유지를 하려면 비밀번호를 넣어 주세요');
    saving = true;
    try {
      // 같은 퍼플 아이디 계정이 이미 있으면 새로 만들지 않고 그 계정을 고친다
      const same = loginId ? await samePurpleAccount(loginId, a?.id ?? null) : null;
      const target = a ?? same;
      const pid = target?.id ?? newId();
      try {
        if (loginId) await savePurpleSecret(pid, loginId, keep ? password : null);
        else if (password || !keep) {
          if (!(await setPurplePassword(pid, keep ? password : null))) return ctx.toast('퍼플 아이디를 다시 넣어 주세요');
        }
      } catch {
        return ctx.toast('보관함에 저장하지 못했어요');
      }
      saveAvatar(fd, pid);
      if (target) repo.updatePurpleAccount(pid, { nickname: nickname || target.nickname, autoLogin: keep, ...(loginId || password ? { lastError: null, loginIssue: null } : {}) });
      else repo.savePurpleAccounts([...repo.purpleAccounts(), { id: pid, nickname, autoLogin: keep, lastFetchedAt: null }]);
      // 아이디를 바꿔 다른 계정과 같아졌으면 그 계정을 이 계정으로 합친다
      if (a && same) await mergeAccounts([{ kind: 'purple', keep: a.id, drop: same.id }]);
      if (!a && same) ctx.toast(`같은 퍼플 아이디 계정(${label(same)})이 있어 그 계정을 고쳤어요`);
      ctx.closeSheet();
      hooks.changed();
      ctx.render();
      if (!a) void fetchBooks(pid, keep ? undefined : password || undefined);
    } finally {
      saving = false;
    }
  };
  f.querySelector<HTMLElement>('[data-pf="delete"]')?.addEventListener('click', async () => {
    if (a && (await deletePurpleAccount(a.id))) ctx.closeSheet();
  });
}

/** 같은 퍼플 아이디로 이미 있는 계정 (보관함 아이디 비교, 대소문자 무시) */
async function samePurpleAccount(loginId: string, except: string | null): Promise<PurpleAccount | null> {
  for (const x of ctx.repo.purpleAccounts()) {
    if (x.id === except) continue;
    const s = await purpleLoginOf(x.id).catch(() => null);
    if (s && s.login.trim().toLowerCase() === loginId.trim().toLowerCase()) return x;
  }
  return null;
}

/** 퍼플 계정 지우기 (묻고). 지웠으면 true */
export async function deletePurpleAccount(id: string): Promise<boolean> {
  const { repo } = ctx;
  const a = repo.purpleAccounts().find((x) => x.id === id);
  if (!a || !(await ask({ title: `${label(a)} 퍼플 계정을 지울까요?`, body: '저장된 아이디·비밀번호와 이 계정의 추천 목록을 지워요', ok: '지우기', danger: true }))) return false;
  await removePurpleSecret(a.id).catch(() => {});
  forgetAvatar(a.id);
  repo.savePurpleAccounts(repo.purpleAccounts().filter((x) => x.id !== a.id));
  repo.savePurpleWeeks(repo.purpleWeeks().filter((w) => w.accountId !== a.id));
  hooks.changed();
  ctx.render();
  return true;
}

/** 로그인 유지가 꺼진 계정: 이번에만 쓸 비밀번호 */
function askPassword(a: PurpleAccount): Promise<string | null> {
  return new Promise((resolve) => {
    let done = false;
    ctx.openSheet(`<h2>${ctx.esc(label(a))} 퍼플 비밀번호</h2>
      <form id="purple-pw" class="stack">
        <label class="field"><span>비밀번호 (저장하지 않아요)</span><input name="password" type="password" autocomplete="off" required /></label>
        <div class="sheet-actions"><button type="button" class="btn" data-sheet="close">닫기</button><button class="btn primary">가져오기</button></div>
      </form>`, { center: true });
    const f = document.getElementById('purple-pw') as HTMLFormElement;
    f.onsubmit = (e) => {
      e.preventDefault();
      const pw = String(new FormData(f).get('password') ?? '');
      if (!pw) return;
      done = true;
      ctx.closeSheet();
      resolve(pw);
    };
    f.closest('dialog')?.addEventListener('close', () => !done && resolve(null), { once: true });
  });
}

export async function fetchBooks(id: string, passwordOnce?: string) {
  const { repo } = ctx;
  const a = repo.purpleAccounts().find((x) => x.id === id);
  if (!a || busy.has(id)) return;
  // 스크린샷 미리보기(웹, ui-preview)에선 스크립트가 넣어 둔 가짜 목록으로
  const fake = !isNative() && localStorage.getItem('ll:v1:ui-preview') === 'true' ? (window as { __purpleFake?: unknown }).__purpleFake : undefined;
  if (!isNative() && !fake) return ctx.toast('퍼플 추천도서는 앱에서만 가져올 수 있어요');
  busy.add(id);
  ctx.render();
  const now = new Date().toISOString();
  let w: PurpleWeek;
  try {
    const books: PurpleBook[] | undefined = fake ? parsePurpleList(fake) : undefined;
    w = await refreshPurple(repo, ctx.api, id, { today: ctx.today(), pickup: ctx.pickupId(), passwordOnce, books, onUpdate: () => ctx.render() });
  } catch (e) {
    busy.delete(id);
    if ((e as Error).message === 'need-password') {
      ctx.render();
      const pw = await askPassword(a);
      if (pw) void fetchBooks(id, pw);
      return;
    }
    const n = purpleFailNotice((e as Error).message, '');
    repo.updatePurpleAccount(id, { lastFetchedAt: now, lastError: n.text, loginIssue: n.issue });
    ctx.render();
    return ctx.toast(n.issue ? `${label(a)}: 다시 로그인해 주세요 (${n.text})` : n.text);
  }
  busy.delete(id);
  repo.updatePurpleAccount(id, { lastFetchedAt: now, lastError: null, loginIssue: null, lastCount: w.entries.length });
  ctx.render();
  ctx.toast(w.entries.length ? `추천 ${w.entries.length}권, 도서관에 ${ownedCount(w.entries)}권 있어요` : '이번 주 추천도서가 없어요');
}
