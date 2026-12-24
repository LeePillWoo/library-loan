// 로그인 관리 (설정 > 로그인 관리, #settings?view=accounts): 안양·의왕·퍼플·학원 계정을 사람별로 한눈에.
// 상태(로그인 유지·풀림·비밀번호 확인 필요·확인 중), 마지막 확인 시각, 다시 로그인·수정·지우기·순서 바꾸기, 자동 로그인 스위치.
// 실제 로그인·지우기는 원래 있던 동작(내 서재·퍼플·학원 시트)을 그대로 부른다. 아이디·비밀번호·번호는 화면에 일부만, 저장하지 않음.
import type { LibraryAccount } from '../../src/core/account.ts';
import { KIND_LABEL, groupPeople, maskLoginId, movePerson, sameNameIds, sortByPeople, type AccountKind, type Identity } from '../../src/core/people.ts';
import { LOGIN_STATUS_LABEL, accountLoginStatus, checkedText, purpleLoginStatus, type LoginStatus } from '../../src/core/session.ts';
import { applyMerge, libraryMergePlan, secretMergePlan, type MergeStep } from './account-dedupe.ts';
import { check as checkStudent, deleteStudent, displayName, isChecking as studentChecking, studentSheet } from './academy-ui.ts';
import { forgetStudentName, loadStudentNames, removeStudentSecret, studentLoginOf } from './academy-client.ts';
import { avatar, avatarPicker, familyGroups, saveAvatar } from './avatar.ts';
import type { BatchCtx } from './batch-ui.ts';
import { forgetSession, isNative, removeAutoLogin, savedLoginId } from './library.ts';
import { dragSort } from './drag-sort.ts';
import { mascot } from './mascot.ts';
import { purpleLoginOf, removePurpleSecret, setPurplePassword } from './purple-client.ts';
import { accountSheet as purpleSheet, deletePurpleAccount, fetchBooks, isFetching } from './purple-ui.ts';
import { LocalStorageStore } from './storage.ts';

/** 도서관 계정 동작은 main.ts 에 있는 것을 그대로 쓴다 */
export interface AccountsHooks {
  ctx: () => BatchCtx;
  isRefreshing: (id: string) => boolean;
  /** 로그인 (저장된 정보가 있으면 묻지 않고, 사람이 봐야 할 때만 입력 창) */
  login: (id: string) => void;
  /** 아이디·비밀번호 다시 넣기 */
  retype: (id: string) => void;
  refresh: (id: string) => void;
  autoOn: (id: string) => void;
  autoOff: (id: string) => void;
  remove: (id: string) => Promise<void>;
  /** 내 서재의 계정 추가로 (사이트 미리 고름) */
  addLibrary: (site: 'anyang' | 'uiwang') => void;
}
let hooks: AccountsHooks;
export function setAccountsHooks(h: AccountsHooks) {
  hooks = h;
}

interface Item extends Identity {
  status: LoginStatus;
  /** 상태 칩 글 (학원은 로그인이 없어 따로) */
  label: string;
  checkedAt: string | null;
  fail: string | null;
  autoLogin: boolean | null;
  hint: string | null;
}

/** 같은 이름 구분용 아이디 일부 (도서관·퍼플 아이디, 학생 번호 끝). 보관함에서 꺼내 메모리에만 */
const hints = new Map<string, string>();
let hintsLoading = false;
function loadHints(ids: Array<{ id: string; kind: AccountKind }>) {
  if (hintsLoading || !isNative()) return;
  const todo = ids.filter((x) => !hints.has(x.id));
  if (!todo.length) return;
  hintsLoading = true;
  void (async () => {
    for (const x of todo) {
      const v = x.kind === 'purple' ? await purpleLoginOf(x.id).catch(() => null) : x.kind === 'academy' ? await studentLoginOf(x.id).catch(() => null) : await savedLoginId(x.id).then((login) => (login ? { login } : null));
      hints.set(x.id, !v ? '' : x.kind === 'academy' ? `번호 끝 ${v.login.slice(-2)}` : maskLoginId(v.login));
    }
    hintsLoading = false;
    if (location.hash.includes('view=accounts')) hooks.ctx().render();
  })();
}

const academyStatus = (s: { lastCheckedAt?: string | null; lastError?: string | null }, busy: boolean): [LoginStatus, string] =>
  busy ? ['checking', LOGIN_STATUS_LABEL.checking] : s.lastError ? ['expired', '확인 필요'] : s.lastCheckedAt ? ['ok', '연결됨'] : ['none', '아직 확인 안 함'];

function items(): Item[] {
  const { repo } = hooks.ctx();
  const lib = repo.accounts().map((a): Item => {
    const status = accountLoginStatus(a, hooks.isRefreshing(a.id));
    return { id: a.id, kind: a.site === 'uiwang' ? 'uiwang' : 'anyang', name: a.nickname, status, label: LOGIN_STATUS_LABEL[status], checkedAt: a.loginCheckedAt ?? a.sessionCheckedAt ?? null, fail: a.sessionState === 'expired' ? a.loginFail ?? null : null, autoLogin: !!a.autoLogin, hint: hints.get(a.id) || null };
  });
  const purple = repo.purpleAccounts().map((a): Item => {
    const status = purpleLoginStatus(a, isFetching(a.id));
    return { id: a.id, kind: 'purple', name: a.nickname || '퍼플 계정', status, label: LOGIN_STATUS_LABEL[status], checkedAt: a.lastFetchedAt ?? null, fail: a.lastError ?? null, autoLogin: a.autoLogin, hint: hints.get(a.id) || null };
  });
  const students = repo.students().map((s): Item => {
    const [status, label] = academyStatus(s, studentChecking(s.id));
    return { id: s.id, kind: 'academy', name: displayName(s), status, label, checkedAt: s.lastCheckedAt ?? null, fail: s.lastError ?? null, autoLogin: null, hint: hints.get(s.id) || null };
  });
  return [...lib, ...purple, ...students];
}

const needsHand = (s: LoginStatus) => s === 'expired' || s === 'needPassword';

/** 설정 첫 화면의 작은 카드: 요약 + 열기 */
export function accountsCardHtml(): string {
  const { esc, icon } = hooks.ctx();
  const list = items();
  const bad = list.filter((x) => needsHand(x.status) && x.kind !== 'academy');
  const people = groupPeople(list, familyGroups(), hooks.ctx().repo.settings().personOrder);
  return `<section class="card lb-card">
    <div class="row-between"><h2>로그인 관리</h2><a class="btn small" href="#settings?view=accounts">열기 ${icon('chevron')}</a></div>
    <p class="meta">${list.length ? `${people.length}명 · 계정 ${list.length}개 (안양·의왕·퍼플·학원)` : '아직 계정이 없어요'}</p>
    ${bad.length ? `<p class="warn-line">다시 로그인할 계정이 ${bad.length}개 있어요: ${esc(bad.map((x) => `${x.name}(${KIND_LABEL[x.kind]})`).join(', '))}</p>` : ''}
  </section>`;
}

function itemHtml(it: Item, showName: boolean, dupName: boolean): string {
  const { esc } = hooks.ctx();
  const id = esc(it.id);
  const k = it.kind;
  const lib = k === 'anyang' || k === 'uiwang';
  const busy = it.status === 'checking';
  const acts: string[] = [];
  if (k === 'academy') acts.push(`<button class="btn small" data-lb="check" data-k="${k}" data-id="${id}" ${busy ? 'disabled' : ''}>지금 확인</button>`);
  else if (needsHand(it.status) || it.status === 'none')
    acts.push(`<button class="btn small primary" data-lb="login" data-k="${k}" data-id="${id}" ${busy ? 'disabled' : ''}>${it.status === 'none' ? '로그인' : '다시 로그인'}</button>`);
  else acts.push(`<button class="btn small" data-lb="check" data-k="${k}" data-id="${id}" ${busy ? 'disabled' : ''}>지금 확인</button>`);
  acts.push(`<button class="btn small ghost" data-lb="edit" data-k="${k}" data-id="${id}">수정</button>`);
  acts.push(`<button class="btn small ghost lb-del" data-lb="delete" data-k="${k}" data-id="${id}">지우기</button>`);
  const sw =
    it.autoLogin == null || (lib && !isNative() && localStorage.getItem('ll:v1:ui-preview') !== 'true')
      ? ''
      : `<label class="lb-auto sw"><span>자동 로그인</span><input type="checkbox" role="switch" class="switch" data-lb-sw="${k}" data-id="${id}" ${it.autoLogin ? 'checked' : ''} aria-label="${esc(it.name)} ${KIND_LABEL[k]} 자동 로그인" /></label>`;
  return `<li class="lb-item">
    <div class="lb-line"><span class="lb-kind k-${k}">${KIND_LABEL[k]}</span>${showName ? `<b class="lb-name">${esc(it.name)}</b>` : ''}${it.hint ? `<small class="lb-hint">${esc(it.hint)}</small>` : ''}<span class="lb-st st-${it.status}">${esc(it.label)}</span></div>
    <small class="meta">확인 ${esc(checkedText(it.checkedAt))}</small>
    ${dupName ? '<small class="lb-dup">같은 이름 계정이 또 있어요. 안 쓰는 쪽을 지워 주세요</small>' : ''}
    ${it.fail && (needsHand(it.status) || k === 'academy' || k === 'purple') ? `<small class="warn-line">${esc(it.fail)}</small>` : ''}
    <div class="lb-acts">${acts.join('')}${sw}</div>
  </li>`;
}

/** 로그인 관리 화면 */
export function accountsViewHtml(): string {
  const { esc, icon, repo } = hooks.ctx();
  const list = items();
  loadHints(list);
  // 학생 이름은 보관함에서 꺼내 메모리에만
  const st = repo.students();
  if (isNative() && st.length) void loadStudentNames(st.map((s) => s.id)).then((changed) => changed && location.hash.includes('view=accounts') && hooks.ctx().render());
  const people = groupPeople(list, familyGroups(), repo.settings().personOrder);
  const dup = sameNameIds(list);
  const cards = people
    .map((p, i) => {
      // 순서는 카드를 길게 눌러 끌어 옮긴다(drag-sort.ts). 화살표 없이, 화면 읽기 프로그램용 숨은 버튼만
      const moves = people.length > 1
        ? `${i > 0 ? `<button type="button" class="sr-only" data-lb-move="-1" data-key="${esc(p.key)}">${esc(p.name)} 한 칸 위로 옮기기</button>` : ''}${i < people.length - 1 ? `<button type="button" class="sr-only" data-lb-move="1" data-key="${esc(p.key)}">${esc(p.name)} 한 칸 아래로 옮기기</button>` : ''}`
        : '';
      return `<section class="card lb-person" data-sort-id="${esc(p.key)}">
        <div class="lb-head"><h2>${avatar(p.faceId, p.name, 48)}<span>${esc(p.name)}</span></h2>${moves}</div>
        <ul class="lb-items">${p.items.map((it) => itemHtml(it, it.name !== p.name, dup.has(it.id))).join('')}</ul>
      </section>`;
    })
    .join('');
  return `<div class="lb-top"><a class="link inline" href="#settings">${icon('chevron', 'back')} 설정</a></div>
    <div class="sheet-head lb-intro">${mascot('read', 56)}<div><h1 class="lb-title">로그인 관리</h1><p class="meta">가족 계정을 사람별로 모았어요. 같은 사람 연결은 '수정'의 가족 아이콘에서 해요${people.length > 1 ? '. 카드를 길게 눌러 끌면 순서를 바꿀 수 있어요' : ''}</p></div></div>
    ${cards ? `<div class="lb-people">${cards}</div>` : `<section class="card">${mascot('sleepy', 64)}<p class="meta">아직 계정이 없어요. 아래에서 추가해 주세요</p></section>`}
    <section class="card lb-add">
      <h2>계정 추가</h2>
      <div class="lb-add-row"><button class="btn small" data-lb-add="anyang">${icon('plus')} 안양</button><button class="btn small" data-lb-add="uiwang">${icon('plus')} 의왕</button><button class="btn small" data-lb-add="purple">${icon('plus')} 퍼플</button><button class="btn small" data-lb-add="academy">${icon('plus')} 학원</button></div>
      <p class="meta">아이디·비밀번호·전화번호는 이 폰 보관함(암호화)에만 두고 서버·백업·문제 내용 복사에 넣지 않아요. 같은 아이디로 다시 추가하면 새로 만들지 않고 원래 계정을 고쳐요</p>
    </section>`;
}

export function bindAccountsView(view: HTMLElement) {
  const { repo, render, toast } = hooks.ctx();
  // 사람 순서 저장: 내 서재 계정 칩·퍼플·학생 목록도 같은 순서로
  const saveOrder = (order: string[]) => {
    repo.saveSettings({ personOrder: order });
    const rows = groupPeople(items(), familyGroups(), order);
    repo.saveAccounts(sortByPeople(repo.accounts(), rows));
    repo.savePurpleAccounts(sortByPeople(repo.purpleAccounts(), rows));
    repo.saveStudents(sortByPeople(repo.students(), rows));
    render();
  };
  // 길게 누르면 카드가 떠오르고(톡), 끌면 다른 카드가 비켜 준다. 짧게 누르기는 원래 버튼 그대로
  const box = view.querySelector<HTMLElement>('.lb-people');
  // 사람 카드는 높이가 제각각이라 손가락 위치로 자리를 정한다
  if (box) dragSort(box, { onOrder: saveOrder, by: 'pointer' });
  // 화면 읽기 프로그램용 숨은 '위로·아래로'
  view.querySelectorAll<HTMLButtonElement>('[data-lb-move]').forEach((b) => {
    b.onclick = () => {
      const people = groupPeople(items(), familyGroups(), repo.settings().personOrder);
      saveOrder(movePerson(people, b.dataset.key!, Number(b.dataset.lbMove) as -1 | 1));
      view.querySelector<HTMLElement>(`[data-sort-id="${CSS.escape(b.dataset.key!)}"] [data-lb-move]`)?.focus({ preventScroll: false });
    };
  });
  view.querySelectorAll<HTMLElement>('[data-lb]').forEach((b) => {
    b.onclick = () => void act(b.dataset.lb!, b.dataset.k as AccountKind, b.dataset.id!);
  });
  view.querySelectorAll<HTMLInputElement>('[data-lb-sw]').forEach((el) => {
    el.onchange = async () => {
      const k = el.dataset.lbSw as AccountKind;
      const id = el.dataset.id!;
      if (k === 'purple') {
        if (el.checked) void purpleSheet(id); // 켜려면 비밀번호가 필요
        else {
          await setPurplePassword(id, null).catch(() => false);
          repo.updatePurpleAccount(id, { autoLogin: false });
          toast('퍼플 로그인 유지를 끄고 저장된 비밀번호를 지웠어요');
        }
      } else if (el.checked) hooks.autoOn(id);
      else hooks.autoOff(id);
      render();
    };
  });
  view.querySelectorAll<HTMLElement>('[data-lb-add]').forEach((b) => {
    b.onclick = () => {
      const k = b.dataset.lbAdd as AccountKind;
      if (k === 'purple') void purpleSheet(null);
      else if (k === 'academy') studentSheet(null);
      else hooks.addLibrary(k);
    };
  });
}

async function act(a: string, k: AccountKind, id: string) {
  const { repo } = hooks.ctx();
  if (k === 'academy') {
    if (a === 'check') void checkStudent(id);
    if (a === 'edit') studentSheet(id);
    if (a === 'delete') await deleteStudent(id);
    return;
  }
  if (k === 'purple') {
    const p = repo.purpleAccounts().find((x) => x.id === id);
    if (a === 'login') {
      // 비밀번호 문제면 시트에서 다시 넣고, 아니면 다시 가져와 본다(401 → 새로 로그인)
      if (p && purpleLoginStatus(p) === 'needPassword') void purpleSheet(id);
      else void fetchBooks(id);
    }
    if (a === 'check') void fetchBooks(id);
    if (a === 'edit') void purpleSheet(id);
    if (a === 'delete') await deletePurpleAccount(id);
    return;
  }
  const acc = repo.accounts().find((x) => x.id === id);
  if (!acc) return;
  if (a === 'login') hooks.login(id);
  if (a === 'check') hooks.refresh(id);
  if (a === 'edit') librarySheet(acc);
  if (a === 'delete') await hooks.remove(id);
}

/** 도서관 계정 이름·가족 아이콘 고치기 */
function librarySheet(acc: LibraryAccount) {
  const { esc, openSheet, closeSheet, repo, render } = hooks.ctx();
  openSheet(`<h2>${esc(acc.nickname)} 계정 수정</h2>
    <form id="lb-edit" class="stack">
      ${avatarPicker(acc.id, acc.nickname)}
      <label class="field"><span>이름 (앱에서만 보여요)</span><input name="nickname" maxlength="12" required autocomplete="off" value="${esc(acc.nickname)}" /></label>
      <p class="meta">${acc.site === 'uiwang' ? '의왕시 도서관' : '안양시 통합회원'}${hints.get(acc.id) ? ` · 아이디 ${esc(hints.get(acc.id))}` : ''}</p>
      ${isNative() || localStorage.getItem('ll:v1:ui-preview') === 'true' ? '<button type="button" class="link inline" data-lb-retype>아이디·비밀번호 다시 넣기</button>' : ''}
      <div class="sheet-actions"><button type="button" class="btn" data-sheet="close">닫기</button><button class="btn primary">저장</button></div>
    </form>`, { center: true });
  const f = document.getElementById('lb-edit') as HTMLFormElement;
  f.querySelector<HTMLElement>('[data-lb-retype]')?.addEventListener('click', () => {
    closeSheet();
    hooks.retype(acc.id);
  });
  f.onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(f);
    const nickname = String(fd.get('nickname') ?? '').trim();
    if (!nickname) return;
    repo.updateAccount(acc.id, { nickname });
    saveAvatar(fd, acc.id);
    closeSheet();
    render();
  };
}

// ---------- 같은 아이디 계정 합치기 ----------

/** 합치고 지운 계정의 보관함 열쇠를 정리한다 */
export async function mergeAccounts(steps: MergeStep[]): Promise<number> {
  if (!steps.length) return 0;
  const { repo } = hooks.ctx();
  const out = applyMerge(repo, new LocalStorageStore(), steps);
  if (isNative()) {
    for (const id of out.library) {
      await forgetSession(id).catch(() => {});
      await removeAutoLogin(id).catch(() => {});
    }
    for (const id of out.purple) await removePurpleSecret(id).catch(() => {});
    for (const id of out.academy) await removeStudentSecret(id).catch(() => {});
  }
  for (const id of out.academy) forgetStudentName(id);
  return out.library.length + out.purple.length + out.academy.length;
}

let deduped = false;
/** 앱 시작 때 한 번: 이미 생긴 중복(같은 서비스 + 같은 아이디)을 합친다 */
export async function dedupeOnStart(): Promise<number> {
  if (deduped || !isNative()) return 0;
  deduped = true;
  const { repo } = hooks.ctx();
  const purpleIds = repo.purpleAccounts().map((a) => a.id);
  const ps: Record<string, { login: string; hasPassword: boolean } | null> = {};
  for (const id of purpleIds) ps[id] = await purpleLoginOf(id).catch(() => null);
  const weeks = repo.purpleWeeks();
  const studentIds = repo.students().map((s) => s.id);
  const ss: Record<string, { login: string } | null> = {};
  for (const id of studentIds) ss[id] = await studentLoginOf(id).catch(() => null);
  const libIds: Record<string, string | null> = {};
  for (const a of repo.accounts()) libIds[a.id] = a.autoLogin ? await savedLoginId(a.id) : null;
  const steps = [
    ...libraryMergePlan(repo.accounts(), libIds),
    ...secretMergePlan('purple', purpleIds, ps, (id) => weeks.filter((w) => w.accountId === id).length / 100),
    ...secretMergePlan('academy', studentIds, ss, (id) => (repo.students().find((s) => s.id === id)?.lastCheckedAt ? 1 : 0)),
  ];
  return mergeAccounts(steps);
}

/**
 * 도서관 아이디로 로그인하기 직전: 같은 도서관·같은 아이디(보관함에 저장된 것)로 이미 있는 계정이 있으면
 * 새로 만든 쪽을 원래 계정으로 합치고 원래 계정 id 를 돌려준다(그 계정으로 로그인). 아이디는 비교만 하고 적지 않는다.
 */
export async function claimLibraryLogin(id: string, loginId: string): Promise<string> {
  const { repo, toast } = hooks.ctx();
  const acc = repo.accounts().find((a) => a.id === id);
  const want = loginId.trim().toLowerCase();
  if (!acc || !want || !isNative()) return id;
  const site = acc.site ?? 'anyang';
  let other: LibraryAccount | null = null;
  for (const a of repo.accounts()) {
    if (a.id === id || (a.site ?? 'anyang') !== site || !a.autoLogin) continue;
    if ((await savedLoginId(a.id))?.trim().toLowerCase() === want) {
      other = a;
      break;
    }
  }
  hints.set(id, maskLoginId(loginId));
  if (!other) return id;
  // 이미 있는 계정을 남긴다 (이력·신청 기록이 그쪽에 있음). 방금 만든 쪽의 데이터는 옮긴다
  await mergeAccounts([{ kind: site, keep: other.id, drop: id }]);
  hints.set(other.id, maskLoginId(loginId));
  if (repo.settings().activeAccountId !== other.id) repo.saveSettings({ activeAccountId: other.id });
  toast(`같은 아이디 계정(${other.nickname})이 있어 그 계정으로 로그인해요`);
  return other.id;
}
