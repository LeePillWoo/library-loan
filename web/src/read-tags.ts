// 빌린 책 '읽었어요' 체크 + 읽은 사람 태그 (아들·딸 등). 계산은 src/core/read-tags.ts, 저장은 Repo.reads().
// - 내 서재 대출 중·대출 이력: 작은 원형 토글 + 태그 칩 (readMarker). 누르면 '누가 읽었나요?' 다이얼로그
// - 읽을 목록·스케줄: 보기만 (readBadges). 같은 책 = ISBN 또는 제목
// - 읽음 체크 ↔ 읽을 목록 '다 읽음' 은 같은 상태로 맞춘다
// - 가족 이름(계정 별명·학생 이름·퍼플 별명)은 기본 태그로 추천, 같은 이름이면 칩에 작은 아바타
// 태그는 가족 데이터라 백업엔 넣고, 진단·서버엔 넣지 않는다.
import { cleanTag, deleteTag, findMark, mergeTags, renameTag, setMark, suggestTags, syncReadingDone, tagCounts, type BookLike, type ReadStore } from '../../src/core/read-tags.ts';
import { titleKey } from '../../src/core/account.ts';
import { avatar } from './avatar.ts';
import { studentName } from './academy-client.ts';
import { ask, showDialog } from './dialog.ts';
import type { Repo } from './storage.ts';

export interface ReadCtx {
  repo: Repo;
  esc: (s: unknown) => string;
  toast: (msg: string) => void;
  /** 읽을 목록 '다 읽음'이 바뀌었을 때 지금 화면을 다시 그림 */
  readingChanged: () => void;
  historyChanged?: () => void;
  openSheet: (html: string, opts?: { center?: boolean }) => void;
}

let ctx: ReadCtx | null = null;

const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** 가족 이름 → 아바타를 그릴 계정 id (같은 이름 여러 개면 처음 것) */
function familyIds(repo: Repo): Map<string, string> {
  const m = new Map<string, string>();
  const add = (name: string | null | undefined, id: string) => {
    const n = cleanTag(name ?? '');
    if (n && !m.has(n)) m.set(n, id);
  };
  for (const a of repo.accounts()) add(a.nickname, a.id);
  for (const s of repo.students()) add(studentName(s.id) || s.nickname, s.id);
  for (const p of repo.purpleAccounts()) add(p.nickname, p.id);
  return m;
}

function chipHtml(tag: string, ids: Map<string, string>, esc: ReadCtx['esc'], extra = ''): string {
  const id = ids.get(tag);
  return `<span class="read-who-chip${extra}">${id ? avatar(id, tag) : ''}${esc(tag)}</span>`;
}

function markerHtml(store: ReadStore, book: BookLike, ids: Map<string, string>, esc: ReadCtx['esc']): string {
  const m = findMark(store, book);
  const read = !!m?.read;
  const tags = m?.tags ?? [];
  const label = read ? '읽었어요' : '읽음 체크';
  const who = tags.length ? tags.map((t) => chipHtml(t, ids, esc)).join('') : read ? '<span class="read-who-add">누가 읽었나요</span>' : '';
  return `<span class="read-mark${read ? ' on' : ''}" data-read-key="${esc(titleKey(book.title))}" data-read-title="${esc(book.title)}" data-read-isbn="${esc(book.isbn13 ?? '')}">
    <button type="button" class="read-dot" data-read="toggle" role="switch" aria-checked="${read}" aria-label="${esc(book.title)} ${label}">${CHECK}</button>${
      who ? `<button type="button" class="read-who" data-read="pick" aria-label="${esc(book.title)} 읽은 사람 고르기">${who}</button>` : `<span class="read-hint" data-read="toggle">${label}</span>`
    }</span>`;
}

function badgesHtml(store: ReadStore, book: BookLike, ids: Map<string, string>, esc: ReadCtx['esc']): string {
  const m = findMark(store, book);
  if (!m?.tags.length) return `<span class="read-badges" data-read-key="${esc(titleKey(book.title))}" data-read-title="${esc(book.title)}" data-read-isbn="${esc(book.isbn13 ?? '')}"></span>`;
  return `<span class="read-badges" data-read-key="${esc(titleKey(book.title))}" data-read-title="${esc(book.title)}" data-read-isbn="${esc(book.isbn13 ?? '')}">${m.tags.map((t) => chipHtml(t, ids, esc, ' small')).join('')}</span>`;
}

/** 내 서재·대출 이력 줄: 원형 토글 + 읽은 사람 칩. 한 화면 그릴 때 한 번 만들어 책마다 부른다 */
export function readMarker(repo: Repo, esc: ReadCtx['esc']): (book: BookLike) => string {
  const store = repo.reads();
  const ids = familyIds(repo);
  return (book) => markerHtml(store, book, ids, esc);
}

/** 읽을 목록·스케줄 (버튼 안이라 보기만): 읽은 사람 칩 */
export function readBadges(repo: Repo, esc: ReadCtx['esc']): (book: BookLike) => string {
  const store = repo.reads();
  const ids = familyIds(repo);
  return (book) => badgesHtml(store, book, ids, esc);
}

/** 대출 이력 '읽은 사람' 필터에 쓸 태그 (쓰인 책이 있는 것만, 많이 쓴 순) */
export function readerFilterTags(repo: Repo): string[] {
  return tagCounts(repo.reads())
    .filter((t) => t.count > 0)
    .sort((a, b) => b.count - a.count)
    .map((t) => t.tag);
}

export function readerChipFace(repo: Repo, tag: string): string {
  const id = familyIds(repo).get(tag);
  return id ? avatar(id, tag) : '';
}

/** 화면에 있는 같은 책 표시를 다시 그린다 (시트를 닫지 않고) */
function refresh(book: BookLike) {
  if (!ctx) return;
  const { repo, esc } = ctx;
  const store = repo.reads();
  const ids = familyIds(repo);
  const k = titleKey(book.title);
  document.querySelectorAll<HTMLElement>('[data-read-key]').forEach((el) => {
    if (el.dataset.readKey !== k) return;
    const b = { title: el.dataset.readTitle ?? book.title, isbn13: el.dataset.readIsbn || null };
    el.outerHTML = el.classList.contains('read-badges') ? badgesHtml(store, b, ids, esc) : markerHtml(store, b, ids, esc);
  });
}

function save(book: BookLike, patch: { read?: boolean; tags?: string[] }) {
  if (!ctx) return;
  const { repo } = ctx;
  const next = setMark(repo.reads(), book, patch, new Date().toISOString());
  repo.saveReads(next);
  const read = !!findMark(next, book)?.read;
  const items = syncReadingDone(repo.readingList(), book, read);
  if (items) {
    repo.saveReadingList(items);
    ctx.readingChanged();
  }
  refresh(book);
  ctx.historyChanged?.();
}

/** 읽을 목록에서 '다 읽음'을 바꿨을 때 (편집 저장) 읽음 체크도 맞춘다 */
export function readingDoneChanged(repo: Repo, book: BookLike, done: boolean) {
  const m = findMark(repo.reads(), book);
  if (!!m?.read === done) return;
  repo.saveReads(setMark(repo.reads(), book, { read: done }, new Date().toISOString()));
}

function dialog(): HTMLDialogElement {
  let d = document.getElementById('read-pick') as HTMLDialogElement | null;
  if (!d) {
    d = document.createElement('dialog');
    d.id = 'read-pick';
    d.className = 'sheet center';
    d.setAttribute('aria-labelledby', 'read-pick-title');
    document.body.append(d);
  }
  return d;
}

/** 뒤로가기용 */
export function readPickOpen(): boolean {
  return (document.getElementById('read-pick') as HTMLDialogElement | null)?.open ?? false;
}
export function closeReadPick(): void {
  const d = document.getElementById('read-pick') as HTMLDialogElement | null;
  if (d?.open) d.close();
}

/** '누가 읽었나요?' 다이얼로그: 읽었어요 스위치 + 고른 사람 + 추천 칩 + 새 이름 */
export function openReadPicker(book: BookLike) {
  if (!ctx) return;
  const { repo, esc } = ctx;
  const d = dialog();
  const m = findMark(repo.reads(), book);
  const st = { read: m ? m.read : true, picked: [...(m?.tags ?? [])], typed: '' };
  const ids = familyIds(repo);
  const family = [...ids.keys()];
  const chipBtn = (t: string, on: boolean) =>
    `<button type="button" class="read-pick-chip${on ? ' on' : ''}" data-rp-tag="${esc(t)}" aria-pressed="${on}">${ids.get(t) ? avatar(ids.get(t), t) : ''}${esc(t)}${on ? '<span class="x" aria-hidden="true">×</span>' : ''}</button>`;
  const lists = () => {
    const sug = suggestTags(repo.reads(), family, st.picked, st.typed);
    const typed = cleanTag(st.typed);
    const fresh = typed && !st.picked.some((p) => p.toLowerCase() === typed.toLowerCase()) && !sug.some((s) => s.toLowerCase() === typed.toLowerCase());
    return `<div class="read-pick-row" aria-label="고른 사람">${st.picked.map((t) => chipBtn(t, true)).join('') || '<span class="meta">아직 아무도 안 골랐어요</span>'}</div>
      <p class="sheet-sub-mini">추천</p>
      <div class="read-pick-row">${fresh ? `<button type="button" class="read-pick-chip new" data-rp-tag="${esc(typed)}">+ ${esc(typed)}</button>` : ''}${sug.map((t) => chipBtn(t, false)).join('') || (fresh ? '' : '<span class="meta">이름을 쓰면 다음부터 여기 나와요</span>')}</div>`;
  };
  d.innerHTML = `<div class="sheet-body">
    <h2 id="read-pick-title" tabindex="-1">누가 읽었나요?</h2>
    <p class="meta read-pick-book">${esc(book.title)}</p>
    <label class="toggle sw"><span>읽었어요</span><input type="checkbox" class="switch" role="switch" data-rp="read" ${st.read ? 'checked' : ''}></label>
    <div class="read-pick-lists">${lists()}</div>
    <form class="read-pick-add" data-rp="add"><input type="text" name="tag" maxlength="20" placeholder="이름 쓰기 (예: 아들, 딸)" autocomplete="off" enterkeyhint="done" aria-label="읽은 사람 이름"><button class="btn small" type="submit">더하기</button></form>
    <div class="sheet-actions"><button type="button" class="btn" data-rp="close">닫기</button><button type="button" class="btn primary" data-rp="save">저장</button></div>
  </div>`;
  const box = d.querySelector<HTMLElement>('.read-pick-lists')!;
  const input = d.querySelector<HTMLInputElement>('input[name=tag]')!;
  const redraw = () => (box.innerHTML = lists());
  const toggle = (t: string) => {
    const i = st.picked.findIndex((p) => p.toLowerCase() === t.toLowerCase());
    if (i >= 0) st.picked.splice(i, 1);
    else {
      st.picked.push(t);
      st.read = true;
      d.querySelector<HTMLInputElement>('[data-rp=read]')!.checked = true;
    }
  };
  box.onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-rp-tag]');
    if (!b) return;
    toggle(b.dataset.rpTag!);
    if (b.classList.contains('new')) {
      st.typed = '';
      input.value = '';
    }
    redraw();
  };
  input.oninput = () => {
    st.typed = input.value;
    redraw();
  };
  d.querySelector<HTMLFormElement>('[data-rp=add]')!.onsubmit = (e) => {
    e.preventDefault();
    const t = cleanTag(input.value);
    if (t && !st.picked.some((p) => p.toLowerCase() === t.toLowerCase())) toggle(t);
    st.typed = '';
    input.value = '';
    redraw();
  };
  d.querySelector<HTMLInputElement>('[data-rp=read]')!.onchange = (e) => (st.read = (e.target as HTMLInputElement).checked);
  d.querySelector<HTMLElement>('[data-rp=close]')!.onclick = () => d.close();
  d.querySelector<HTMLElement>('[data-rp=save]')!.onclick = () => {
    const t = cleanTag(input.value);
    if (t && !st.picked.some((p) => p.toLowerCase() === t.toLowerCase())) st.picked.push(t);
    save(book, { read: st.read, tags: st.picked });
    d.close();
  };
  showDialog(d);
  // 키보드가 바로 올라오지 않게 제목에 포커스 (이름은 칩으로 고르는 게 먼저)
  d.querySelector<HTMLElement>('#read-pick-title')?.focus();
}

/** 문서 전체에서 한 번: 원형 토글·칩 누르기 */
export function bindReadTags(c: ReadCtx) {
  ctx = c;
  document.addEventListener('click', (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-read]');
    const box = el?.closest<HTMLElement>('.read-mark');
    if (!el || !box || !ctx) return;
    e.preventDefault();
    e.stopPropagation();
    const book = { title: box.dataset.readTitle ?? '', isbn13: box.dataset.readIsbn || null };
    if (el.dataset.read === 'pick') return openReadPicker(book);
    const read = !findMark(ctx.repo.reads(), book)?.read;
    save(book, { read });
    // 처음 읽음으로 바꾸면 누가 읽었는지 바로 물어본다 (닫아도 읽음은 남음)
    if (read && !findMark(ctx.repo.reads(), book)?.tags.length) openReadPicker(book);
  });
}

/** 이름 한 줄 입력 / 태그 하나 고르기 (태그 관리용, 같은 다이얼로그) */
function promptTag(title: string, opts: { value?: string; choices?: string[] }): Promise<string | null> {
  const { esc } = ctx!;
  const d = dialog();
  d.innerHTML = `<form class="sheet-body" data-rp="form">
    <h2 id="read-pick-title" tabindex="-1">${esc(title)}</h2>
    ${opts.choices ? `<div class="read-pick-row">${opts.choices.map((t) => `<button type="button" class="read-pick-chip" data-rp-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div><p class="sheet-sub-mini">또는 새 이름</p>` : ''}
    <input type="text" name="tag" maxlength="20" value="${esc(opts.value ?? '')}" autocomplete="off" aria-label="태그 이름">
    <div class="sheet-actions"><button type="button" class="btn" data-rp="close">취소</button><button class="btn primary" type="submit">확인</button></div>
  </form>`;
  return new Promise((resolve) => {
    let out: string | null = null;
    const f = d.querySelector<HTMLFormElement>('form')!;
    f.onsubmit = (e) => {
      e.preventDefault();
      out = cleanTag(f.querySelector<HTMLInputElement>('input')!.value) || null;
      d.close();
    };
    f.querySelectorAll<HTMLElement>('[data-rp-tag]').forEach((b) => (b.onclick = () => ((out = b.dataset.rpTag!), d.close())));
    f.querySelector<HTMLElement>('[data-rp=close]')!.onclick = () => d.close();
    d.addEventListener('close', () => resolve(out), { once: true });
    showDialog(d);
  });
}

/** 설정 > 태그 관리 카드 */
export function tagManagerCardHtml(repo: Repo): string {
  const n = tagCounts(repo.reads()).length;
  return `<section class="card">
    <h2>읽은 사람 태그</h2>
    <p class="meta">내 서재에서 책마다 '읽었어요'와 누가 읽었는지 붙여요. ${n ? `태그 ${n}개` : '아직 태그가 없어요'} · 이 폰과 백업 파일에만 있어요</p>
    <div class="row wrap"><button class="btn small" data-act="read-tags">태그 관리</button></div>
  </section>`;
}

/** 태그 관리 시트: 쓰인 책 수, 이름 바꾸기·지우기·합치기 */
export function openTagManager() {
  if (!ctx) return;
  const { repo, esc, openSheet, toast } = ctx;
  const ids = familyIds(repo);
  const list = tagCounts(repo.reads());
  const rows = list
    .map(
      ({ tag, count }) => `<li class="tag-row">${chipHtml(tag, ids, esc)}<span class="meta num">${count}권</span>
        <span class="tag-row-acts"><button class="link inline" data-tm="rename" data-tag="${esc(tag)}">이름 바꾸기</button>${list.length > 1 ? `<button class="link inline" data-tm="merge" data-tag="${esc(tag)}">합치기</button>` : ''}<button class="link inline danger" data-tm="delete" data-tag="${esc(tag)}">지우기</button></span></li>`,
    )
    .join('');
  openSheet(`<h2>읽은 사람 태그</h2>
    <p class="meta">한 번 쓴 이름은 다음부터 칩으로 추천돼요. 가족 계정 이름도 함께 추천해요</p>
    ${rows ? `<ul class="tag-list">${rows}</ul>` : '<p class="note">내 서재에서 책의 동그라미를 눌러 읽음 체크하고 이름을 붙여 보세요</p>'}
    <div class="sheet-actions one"><button class="btn" data-sheet="close">닫기</button></div>`);
  const d = document.getElementById('sheet')!;
  d.querySelectorAll<HTMLElement>('[data-tm]').forEach((b) => {
    b.onclick = async () => {
      const tag = b.dataset.tag!;
      const store = repo.reads();
      if (b.dataset.tm === 'rename') {
        const to = await promptTag(`'${tag}' 이름 바꾸기`, { value: tag });
        if (!to || to === tag) return;
        repo.saveReads(renameTag(store, tag, to));
        toast(`'${to}'(으)로 바꿨어요`);
      } else if (b.dataset.tm === 'merge') {
        const to = await promptTag(`'${tag}'을(를) 어느 태그로 합칠까요?`, { choices: list.map((x) => x.tag).filter((t) => t !== tag) });
        if (!to || to === tag) return;
        repo.saveReads(mergeTags(store, [tag, to], to));
        toast(`'${to}'(으)로 합쳤어요`);
      } else {
        const n = list.find((x) => x.tag === tag)?.count ?? 0;
        if (!(await ask({ title: `'${tag}' 태그를 지울까요?`, body: n ? `책 ${n}권에서 빠져요. 읽음 체크는 그대로예요` : undefined, ok: '지우기', danger: true }))) return;
        repo.saveReads(deleteTag(store, tag));
      }
      openTagManager();
    };
  });
}
