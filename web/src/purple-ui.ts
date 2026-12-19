// 퍼플아카데미 추천도서 (APK 전용). 읽을 목록 > 학원 카드의 [MSC | 퍼플] 중 '퍼플'.
// - 계정 추가: 별명·아이디·비밀번호·로그인 유지(기본 켜짐). 아이디·비밀번호는 보관함에만(purple-client.ts)
// - '가져오기'를 눌렀을 때만 로그인 + 목록 한 번 (자동 조회 없음)
// - 받은 책은 여러 권 넣기 카드 화면으로: 표지·복습/단계/미션·F/NF·장르·AR 칩 + 안양·의왕 소장 확인 → 담기
//   이미 읽을 목록에 있는 책은 빼고 보여 준다
import { titleKey } from '../../src/core/account.ts';
import { parsePurpleList, purpleBadges, purpleEntries, type PurpleBook } from '../../src/sources/purple.ts';
import { startBatch, type BatchCtx } from './batch-ui.ts';
import { ask } from './dialog.ts';
import { isNative } from './library.ts';
import { fetchPurpleBooks, purpleSecretState, removePurpleSecret, savePurpleSecret, setPurplePassword } from './purple-client.ts';
import { newId, type PurpleAccount } from './storage.ts';

let ctx: BatchCtx;
const busy = new Set<string>();

export function purpleCtxReady(c: BatchCtx) {
  ctx = c;
}

const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '아직 안 함';
const label = (a: PurpleAccount) => a.nickname.trim() || '퍼플 계정';

export function purpleHtml(): string {
  const { esc, icon, repo } = ctx;
  const list = repo.purpleAccounts();
  const rows = list
    .map((a) => {
      const b = busy.has(a.id);
      return `<li class="student">
        <div><b>${esc(label(a))}</b>${a.autoLogin ? '' : ' <small class="tag">로그인 유지 꺼짐</small>'}
          <small class="meta">가져옴 ${esc(when(a.lastFetchedAt))}${a.lastFetchedAt && a.lastCount != null ? ` · ${a.lastCount}권` : ''}</small>
          ${a.lastError ? `<small class="warn-line">${esc(a.lastError)}</small>` : ''}</div>
        <div class="row wrap">
          <button class="btn small primary" data-pp="fetch" data-id="${a.id}" ${b ? 'disabled' : ''}>${b ? '가져오는 중' : '추천도서 가져오기'}</button>
          <button class="btn small ghost" data-pp="edit" data-id="${a.id}">${icon('settings')}<span class="sr-only">퍼플 계정 설정</span></button>
        </div></li>`;
    })
    .join('');
  return `<div class="row-between"><p class="meta grow">퍼플아카데미 이번 주 추천도서를 읽어 와 도서관에 있는지 같이 보여 줘요</p><button class="btn small" data-pp="add">${icon('plus')} 계정</button></div>
    ${list.length ? `<ul class="rows">${rows}</ul>` : '<p class="meta">퍼플 아이디·비밀번호는 이 폰 보관함(암호화)에만 두고, 가져오기를 누를 때 이 폰에서 퍼플 서버로만 보내요</p>'}`;
}

export function bindPurple(view: HTMLElement) {
  view.querySelectorAll<HTMLElement>('[data-pp]').forEach((el) => {
    el.onclick = () => {
      const id = el.dataset.id ?? '';
      const a = el.dataset.pp;
      if (a === 'add') void accountSheet(null);
      if (a === 'edit') void accountSheet(id);
      if (a === 'fetch') void fetchBooks(id);
    };
  });
}

async function accountSheet(id: string | null) {
  const { esc, repo } = ctx;
  const a = id ? repo.purpleAccounts().find((x) => x.id === id) ?? null : null;
  const st = a ? await purpleSecretState(a.id).catch(() => ({ saved: false, password: false })) : null;
  ctx.openSheet(`<h2>${a ? '퍼플 계정 설정' : '퍼플 계정 추가'}</h2>
    <form id="purple-form" class="stack">
      <label class="field"><span>별명 (화면에만)</span><input name="nickname" maxlength="12" autocomplete="off" placeholder="예: 첫째" value="${esc(a?.nickname ?? '')}" /></label>
      <label class="field"><span>퍼플 아이디 ${a ? '(바꿀 때만)' : ''}</span><input name="loginId" maxlength="40" ${a ? '' : 'required'} autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${a && st?.saved ? '저장되어 있어요' : ''}" /></label>
      <label class="field"><span>비밀번호 ${a ? '(바꿀 때만)' : ''}</span><input name="password" type="password" autocomplete="off" /></label>
      <label class="toggle sw"><span class="sw-text">로그인 유지 (자동 로그인)<small class="meta">비밀번호를 이 폰 안에서만 암호화해 두고, 로그인이 풀리면 앱이 알아서 다시 로그인해요. 끄면 가져올 때마다 비밀번호를 물어요</small></span><input type="checkbox" role="switch" class="switch" name="keep" ${a ? (a.autoLogin ? 'checked' : '') : 'checked'} /></label>
      <p class="meta">아이디·비밀번호는 우리 서버·백업·문제 내용 복사에 넣지 않아요</p>
      <div class="sheet-actions">${a ? '<button type="button" class="btn danger" data-pf="delete">계정 지우기</button>' : '<button type="button" class="btn" data-sheet="close">닫기</button>'}<button class="btn primary">${a ? '저장' : '추가하고 가져오기'}</button></div>
    </form>`, { center: true });
  const f = document.getElementById('purple-form') as HTMLFormElement;
  f.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(f);
    const nickname = String(fd.get('nickname') ?? '').trim();
    const loginId = String(fd.get('loginId') ?? '').trim();
    const password = String(fd.get('password') ?? '');
    const keep = fd.get('keep') === 'on';
    if (!a && !loginId) return ctx.toast('퍼플 아이디를 넣어 주세요');
    if (keep && !password && (loginId || !st?.password)) return ctx.toast('로그인 유지를 하려면 비밀번호를 넣어 주세요');
    const pid = a?.id ?? newId();
    try {
      if (loginId) await savePurpleSecret(pid, loginId, keep ? password : null);
      else if (password || !keep) {
        if (!(await setPurplePassword(pid, keep ? password : null))) return ctx.toast('퍼플 아이디를 다시 넣어 주세요');
      }
    } catch {
      return ctx.toast('보관함에 저장하지 못했어요');
    }
    if (a) repo.updatePurpleAccount(pid, { nickname, autoLogin: keep, ...(loginId || password ? { lastError: null } : {}) });
    else repo.savePurpleAccounts([...repo.purpleAccounts(), { id: pid, nickname, autoLogin: keep, lastFetchedAt: null }]);
    ctx.closeSheet();
    ctx.render();
    if (!a) void fetchBooks(pid, keep ? undefined : password || undefined);
  };
  f.querySelector<HTMLElement>('[data-pf="delete"]')?.addEventListener('click', async () => {
    if (!a || !(await ask({ title: `${label(a)} 퍼플 계정을 지울까요?`, body: '저장된 아이디·비밀번호를 지워요. 읽을 목록의 책은 그대로 둬요', ok: '지우기', danger: true }))) return;
    await removePurpleSecret(a.id).catch(() => {});
    repo.savePurpleAccounts(repo.purpleAccounts().filter((x) => x.id !== a.id));
    ctx.closeSheet();
    ctx.render();
  });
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

async function fetchBooks(id: string, passwordOnce?: string) {
  const { repo } = ctx;
  const a = repo.purpleAccounts().find((x) => x.id === id);
  if (!a || busy.has(id)) return;
  // 스크린샷 미리보기(웹, ui-preview)에선 스크립트가 넣어 둔 가짜 목록으로
  const fake = !isNative() && localStorage.getItem('ll:v1:ui-preview') === 'true' ? (window as { __purpleFake?: unknown }).__purpleFake : undefined;
  if (!isNative() && !fake) return ctx.toast('퍼플 추천도서는 앱에서만 가져올 수 있어요');
  busy.add(id);
  ctx.render();
  const now = new Date().toISOString();
  let books: PurpleBook[];
  try {
    books = fake ? parsePurpleList(fake) : await fetchPurpleBooks(id, passwordOnce);
  } catch (e) {
    busy.delete(id);
    if ((e as Error).message === 'need-password') {
      ctx.render();
      const pw = await askPassword(a);
      if (pw) void fetchBooks(id, pw);
      return;
    }
    repo.updatePurpleAccount(id, { lastFetchedAt: now, lastError: (e as Error).message });
    ctx.render();
    return ctx.toast((e as Error).message);
  }
  busy.delete(id);
  repo.updatePurpleAccount(id, { lastFetchedAt: now, lastError: null, lastCount: books.length });
  if (!books.length) {
    ctx.render();
    return ctx.toast('이번 주 추천도서가 없어요');
  }
  openCards(a, books);
}

function openCards(a: PurpleAccount, all: PurpleBook[]) {
  const have = new Set(ctx.repo.readingList().map((i) => titleKey(i.title)));
  const books = all.filter((b) => !have.has(titleKey(b.title)));
  if (!books.length) {
    ctx.render();
    return ctx.toast(`추천도서 ${all.length}권이 모두 읽을 목록에 있어요`);
  }
  startBatch(ctx, purpleEntries(books), {
    title: `${label(a)} 퍼플 추천 ${books.length}권`,
    source: { kind: 'purple', accountId: a.id },
    extras: books.map((b) => ({ cover: b.cover, badges: purpleBadges(b) })),
  });
  if (books.length < all.length) ctx.toast(`이미 담은 ${all.length - books.length}권은 뺐어요`);
}
