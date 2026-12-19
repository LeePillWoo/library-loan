import { avatar, avatarPicker, forgetAvatar, saveAvatar } from './avatar.ts';
// 학원 커리큘럼 연결 (APK 전용). '확인하기'를 눌렀을 때만 학원 사이트에 묻는다(매일 자동 조회 없음).
// - 처음: 남은 수업의 책을 카드 화면으로 → 확인해서 읽을 목록에 담기
// - 다시 확인: 같으면 '바뀐 내용 없어요', 바뀌면 차이 화면 → 반영 (신청 전 책만 날짜 갱신, 신청한 책은 '커리큘럼이 바뀌었어요',
//   빠진 책은 지우지 않고 '커리큘럼에서 빠짐')
// - 시즌 알림: 다음 시즌 시작 2주 전부터 백그라운드가 날짜만 보고 알린다(auto-entry.ts)
// 학생 이름·부모님 전화번호는 폰 보관함에만. 화면엔 보관함에서 꺼낸 이름을 메모리로만 보여 주고, 저장소·이력·백업에는 id 만 남는다.
// (별명 칸은 없앴다. 예전에 저장된 별명은 이름을 못 꺼낼 때만 대신 보여 준다)
import {
  academyBooks,
  academyHash,
  academyWeeks,
  diffAcademy,
  diffEmpty,
  diffSummary,
  isDismissed,
  missingFromList,
  nextSeasonStart,
  pastNote,
  planAcademyUpdate,
  splitPast,
  undismiss,
  type AcademyBook,
  type AcademyDiff,
} from '../../src/core/academy.ts';
import { titleKey } from '../../src/core/account.ts';
import { academyGaps, gapNote, upcomingGaps, type AcademyGap } from '../../src/core/academy-gaps.ts';
import { ensurePairs } from './academy-weeks.ts';
import type { ReadingItem } from '../../src/core/schedule.ts';
import { fetchCurriculum, forgetStudentName, loadStudentNames, phoneDigits, rememberStudentName, removeStudentSecret, renameStudentSecret, saveStudentSecret, studentLoginOf, studentName } from './academy-client.ts';
import { startBatch, titleOf, type BatchCtx } from './batch-ui.ts';
import { ask } from './dialog.ts';
import { isNative } from './library.ts';
import { bindPurple, purpleCtxReady, purpleHtml } from './purple-ui.ts';
import { bookCardHtml, toolRowHtml } from './book-card.ts';
import { bindSegTabs, segTabsHtml } from './reading-tabs.ts';
import { printBooks } from './print-books.ts';
import { openTextPopup } from './text-popup.ts';
import { mscChips, mscPrintDoc, mscText, mscWeeks, type MscWeek } from '../../src/core/msc-view.ts';
import { emptyShelf } from './shelf.ts';
import { newId, type Student } from './storage.ts';

let ctx: BatchCtx;
const checking = new Set<string>();
export const isChecking = (id: string) => checking.has(id);

export function academyCtxReady(c: BatchCtx) {
  ctx = c;
  purpleCtxReady(c);
}

const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '아직 안 함';

/** 화면에 보일 학생 이름: 보관함의 이름 → (예전) 별명 → '학생' */
export const displayName = (s: Pick<Student, 'id' | 'nickname'> | null | undefined) => (s ? studentName(s.id) ?? (s.nickname?.trim() || '학생') : '학생');
let namesLoading = false;

export function academyHtml(): string {
  const { esc, icon, repo } = ctx;
  const list = repo.students();
  // 이름은 보관함에서 한 번 꺼내 메모리에만. 다 꺼내면 한 번 다시 그린다. 꺼낸 사람은 예전 별명을 지운다(이름으로 옮김)
  if (!namesLoading && list.some((s) => !studentName(s.id))) {
    namesLoading = true;
    void loadStudentNames(list.map((s) => s.id)).then((changed) => {
      for (const s of repo.students()) if (studentName(s.id) && s.nickname) repo.updateStudent(s.id, { nickname: '' });
      if (changed) ctx.render();
    });
  }
  const accName = (id: string | null) => repo.accounts().find((a) => a.id === id)?.nickname ?? null;
  const rows = list
    .map((s) => {
      const busy = checking.has(s.id);
      const season = s.seasonStart && s.seasonStart > ctx.today() ? ` · 다음 시즌 ${md(s.seasonStart)} 시작 예상` : '';
      return `<li class="student">
        <div><b>${avatar(s.id,displayName(s),32)}${esc(displayName(s))}</b>${accName(s.accountId) ? ` <small class="meta">신청 계정 ${esc(accName(s.accountId))}</small>` : ''}
          <small class="meta">확인 ${esc(when(s.lastCheckedAt))}${esc(season)}</small>
          ${s.lastError ? `<small class="warn-line">${esc(s.lastError)}</small>` : ''}</div>
        <div class="row wrap">
          ${busy ? '<small class="meta">확인하는 중</small>' : ''}
          <button class="btn small ghost" data-ac="history" data-id="${s.id}">이력</button>
          <button class="btn small ghost" data-ac="edit" data-id="${s.id}">${icon('settings')}<span class="sr-only">학생 설정</span></button>
        </div></li>`;
    })
    .join('');
  // 처음엔 MSC, MSC 학생 없이 퍼플 계정만 있으면 퍼플
  if (!tab) tab = !list.length && repo.purpleAccounts().length ? 'purple' : 'msc';
  const weeks = list.length ? mscWeeksNow() : [];
  const body =
    tab === 'purple'
      ? purpleHtml()
      : `${toolRowHtml({ attr: 'ac', main: { action: 'check-all', label: '지금 확인하기', busyLabel: '확인하는 중', busy: checking.size > 0 }, empty: !weeks.length })}
    <div class="row-between"><p class="meta grow">MSC 커리큘럼 수업일에 맞춰 신청일을 정해요</p><button class="btn small" data-ac="add">${icon('plus')} 학생</button></div>
    ${list.length ? `<ul class="rows">${rows}</ul>` : '<p class="meta">학생 이름과 부모님 전화번호로 학원 커리큘럼을 읽어 와 수업일에 맞춰 신청일을 정해요. 이름·번호는 이 폰 보관함에만 둬요</p>'}
    ${list.length && !weeks.length && !checking.size ? emptyShelf('지금 확인하기를 누르면 수업 주차별 책이 보여요') : ''}
    ${weeks.map(mscWeekHtml).join('')}`;
  return `<section class="card academy" aria-label="학원">
    ${segTabsHtml({ label: '학원', tabs: [{ id: 'msc', name: 'MSC' }, { id: 'purple', name: '퍼플' }], current: tab, attr: 'ac-tab', panelId: 'ac-panel', body, esc })}
    <div class="academy-foot"><a class="link inline" href="#settings?view=accounts">로그인 관리 ${icon('chevron')}</a></div>
  </section>`;
}
let tab: 'msc' | 'purple' | null = null;

/** MSC 탭 책 카드: 이번 주부터 수업 주차 순 (학생 이름 없이, 퍼플 카드와 같은 모양) */
function mscWeeksNow(): MscWeek[] {
  const { repo } = ctx;
  return mscWeeks(
    repo.readingList(),
    repo.students().flatMap((s) => s.gaps ?? []),
    { accounts: repo.accounts(), applyLog: repo.applyLog(), history: repo.loanHistory() },
    ctx.today(),
    { applyWeekday: ctx.routineWeekday(), leadWeeks: repo.settings().leadWeeks || 2 },
  );
}

const STAGE_TONE: Record<string, string> = { 신청됨: 'accent', 도착: 'accent', 대출중: 'warn', '신청 늦음': 'warn' };

function mscWeekHtml(w: MscWeek): string {
  const { esc } = ctx;
  const cards = w.books.map((b) =>
    bookCardHtml({ cover: b.cover, title: b.title, author: b.author, chips: mscChips(b).map((x) => [x, STAGE_TONE[x] ?? (x.startsWith('수업') ? 'when' : 'neutral')]), body: b.place ? `<small class="meta">${esc(b.place)}</small>` : '', ref: { title: b.title, isbn13: b.isbn13, authors: b.author ? [b.author] : [], cover: b.cover } }, esc),
  );
  const gaps = w.gaps.map((g) => `<li class="pgap"><b>책 없는 주${g.label !== '책 없음' ? ` · ${esc(g.label)}` : ''}</b><small class="meta">${esc(g.reason)}</small></li>`);
  return `<div class="pweek-head"><b>${esc(w.label)}${w.current ? ' <span class="tag accent">이번 주</span>' : ''}</b><small class="meta">${w.books.length ? `${w.books.length}권` : '책 없음'}</small></div>
    <ul class="pbooks">${cards.join('')}${gaps.join('')}</ul>`;
}

function checkedAt(): string | null {
  return ctx.repo.students().map((s) => s.lastCheckedAt ?? '').filter(Boolean).sort().pop() ?? null;
}

/** 도구 줄 [지금 확인하기]: 학생이 없으면 추가, 한 명이면 바로, 여럿이면 고르기 */
function checkAll() {
  const { esc, repo } = ctx;
  const list = repo.students();
  if (!list.length) return studentSheet(null);
  if (list.length === 1) return void check(list[0]!.id);
  ctx.openSheet(`<h2>누구 커리큘럼을 확인할까요</h2>
    <div class="stack">${list.map((s) => `<button type="button" class="btn wide" data-pick-student="${s.id}">${avatar(s.id, displayName(s), 32)}${esc(displayName(s))}</button>`).join('')}</div>
    <div class="sheet-actions"><button type="button" class="btn" data-sheet="close">닫기</button></div>`, { center: true });
  document.querySelectorAll<HTMLElement>('#sheet [data-pick-student]').forEach((b) => {
    b.onclick = () => {
      ctx.closeSheet();
      void check(b.dataset.pickStudent ?? '');
    };
  });
}

function showMscText() {
  const weeks = mscWeeksNow();
  if (!weeks.length) return ctx.toast('보여 줄 MSC 책이 없어요');
  openTextPopup(ctx, 'MSC 커리큘럼', mscText(weeks));
}

async function printMsc() {
  const weeks = mscWeeksNow();
  if (!weeks.length) return ctx.toast('보여 줄 MSC 책이 없어요');
  await printBooks(mscPrintDoc(weeks, checkedAt()), 'MSC 커리큘럼');
}
/** 알림에서 퍼플 탭으로 바로 */
export function showAcademyTab(t: 'msc' | 'purple') {
  tab = t;
}

export function bindAcademy(view: HTMLElement) {
  view.querySelectorAll<HTMLElement>('[data-ac-tab]').forEach((el) => {
    el.onclick = () => {
      tab = el.dataset.acTab as 'msc' | 'purple';
      ctx.render();
    };
  });
  bindSegTabs(view);
  bindPurple(view);
  view.querySelectorAll<HTMLElement>('[data-ac]').forEach((el) => {
    el.onclick = () => {
      const id = el.dataset.id ?? '';
      const a = el.dataset.ac;
      if (a === 'add') studentSheet(null);
      if (a === 'edit') studentSheet(id);
      if (a === 'check') void check(id);
      if (a === 'check-all') checkAll();
      if (a === 'text') showMscText();
      if (a === 'print') void printMsc();
      if (a === 'history') historySheet(id);
    };
  });
}

/** 알림(시즌)을 눌러 열었을 때 */
export function openAcademy(id: string) {
  location.hash = '#reading';
  if (ctx && ctx.repo.students().some((s) => s.id === id)) void check(id);
}

let savingStudent = false;
/** 학생 추가·설정 시트 (로그인 관리 화면에서도 연다) */
export function studentSheet(id: string | null) {
  const { esc, repo } = ctx;
  const s = id ? repo.students().find((x) => x.id === id) : null;
  const accs = repo.accounts();
  ctx.openSheet(`<h2>${s ? '학생 설정' : '학생 추가'}</h2>
    <form id="student-form" class="stack">
      ${avatarPicker(s?.id,s ? displayName(s) : '')}
      <label class="field"><span>학생 이름</span><input name="name" maxlength="20" required autocomplete="off" value="${esc(s ? studentName(s.id) ?? '' : '')}" /></label>
      <label class="field"><span>부모님 휴대폰 번호 ${s ? '(바꿀 때만)' : ''}</span><input name="phone" inputmode="numeric" maxlength="13" ${s ? '' : 'required'} autocomplete="off" placeholder="숫자만 입력" /></label>
      ${accs.length ? `<label class="field"><span>누구 도서관 계정으로 신청할까요</span><select name="account"><option value="">정하지 않음</option>${accs.map((a) => `<option value="${a.id}" ${s?.accountId === a.id ? 'selected' : ''}>${esc(a.nickname)}</option>`).join('')}</select></label>` : ''}
      <p class="meta">이름과 번호는 이 폰 보관함(암호화)에만 두고, 확인할 때 이 폰에서 학원 사이트로만 보내요. 백업·문제 내용 복사에는 안 들어가요</p>
      <div class="sheet-actions">${s ? '<button type="button" class="btn danger" data-st="delete">학생 지우기</button>' : '<button type="button" class="btn" data-sheet="close">닫기</button>'}<button class="btn primary">${s ? '저장' : '추가하고 확인하기'}</button></div>
    </form>`, { center: true });
  const f = document.getElementById('student-form') as HTMLFormElement;
  f.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(f);
    const name = String(fd.get('name') ?? '').trim();
    const phone = phoneDigits(String(fd.get('phone') ?? ''));
    if (!name) return ctx.toast('학생 이름을 넣어 주세요');
    if ((phone || !s) && phone.length < 10) return ctx.toast('부모님 휴대폰 번호를 숫자만 넣어 주세요');
    // 두 번 눌러 학생이 둘 생기지 않게, 같은 이름+번호 학생이 있으면 그 학생을 고친다
    if (savingStudent) return;
    savingStudent = true;
    try {
      const same = !s && phone ? await sameStudent(name, phone) : null;
      if (same) ctx.toast(`같은 학생(${displayName(same)})이 있어 그 학생을 고쳤어요`);
      const target = s ?? same;
      const sid = target?.id ?? newId();
      const renamed = !!target && name !== (studentName(sid) ?? '');
      try {
        if (phone) await saveStudentSecret(sid, name, phone);
        else if (renamed && !(await renameStudentSecret(sid, name))) return ctx.toast('번호도 다시 넣어 주세요');
      } catch {
        return ctx.toast('보관함에 저장하지 못했어요');
      }
      rememberStudentName(sid, name);
      const changed = !!phone || renamed;
      const accountId = String(fd.get('account') ?? '') || null;
      saveAvatar(fd,sid);
      if (target) repo.updateStudent(sid, { nickname: '', accountId: s ? accountId : accountId ?? target.accountId, ...(changed ? { hash: null, lastError: null } : {}) });
      else repo.saveStudents([...repo.students(), { id: sid, nickname: '', accountId, lastCheckedAt: null, hash: null }]);
      ctx.closeSheet();
      ctx.render();
      if (!target || changed) void check(sid);
    } finally {
      savingStudent = false;
    }
  };
  f.querySelector<HTMLElement>('[data-st="delete"]')?.addEventListener('click', async () => {
    if (s && (await deleteStudent(s.id))) ctx.closeSheet();
  });
}

/** 같은 이름+번호로 이미 있는 학생 */
async function sameStudent(name: string, phone: string): Promise<Student | null> {
  const want = `${name.trim()} ${phoneDigits(phone)}`.toLowerCase();
  for (const x of ctx.repo.students()) {
    const v = await studentLoginOf(x.id).catch(() => null);
    if (v && v.login.toLowerCase() === want) return x;
  }
  return null;
}

/** 학생 지우기 (묻고). 지웠으면 true */
export async function deleteStudent(id: string): Promise<boolean> {
  const { repo } = ctx;
  const s = repo.students().find((x) => x.id === id);
  if (!s || !(await ask({ title: `${displayName(s)} 학생을 지울까요?`, body: '읽을 목록의 책은 그대로 둬요', ok: '지우기', danger: true }))) return false;
  await removeStudentSecret(s.id).catch(() => {});
  forgetStudentName(s.id);
  forgetAvatar(s.id);
  repo.saveStudents(repo.students().filter((x) => x.id !== s.id));
  ctx.render();
  return true;
}

/** 이미 신청했거나 빌린 책인지 (신청 기록·내 서재) */
function appliedCheck(): (i: ReadingItem) => boolean {
  const { repo } = ctx;
  const keys = new Set<string>();
  for (const l of repo.applyLog()) if (l.ok && !l.test) keys.add(titleKey(l.title));
  for (const a of repo.accounts()) {
    for (const x of a.status?.interloans ?? []) keys.add(titleKey(x.title));
    for (const x of a.status?.loans ?? []) keys.add(titleKey(x.title));
    for (const x of a.status?.reservations ?? []) keys.add(titleKey(x.title));
  }
  for (const r of repo.records()) keys.add(titleKey(r.title));
  return (i) => !!i.done || keys.has(titleKey(i.title));
}

export async function check(id: string) {
  const { repo } = ctx;
  const s = repo.students().find((x) => x.id === id);
  if (!s || checking.has(id)) return;
  if (!isNative()) return ctx.toast('학원 커리큘럼은 앱에서만 확인할 수 있어요');
  checking.add(id);
  ctx.render();
  const now = new Date().toISOString();
  let books: AcademyBook[];
  let resp;
  let gaps: AcademyGap[];
  try {
    resp = await fetchCurriculum(id);
    books = academyBooks(academyWeeks(resp));
    // 책 없는 주(테스트 주간·휴강 등)는 빼지 않고 빈 칸으로 기억 (읽을 목록·스케줄에 이유와 함께)
    gaps = academyGaps(resp);
  } catch (e) {
    checking.delete(id);
    repo.updateStudent(id, { lastCheckedAt: now, lastError: (e as Error).message });
    ctx.render();
    return ctx.toast((e as Error).message);
  }
  checking.delete(id);
  const hash = academyHash(books);
  // 이력: 사이트 내용이 바뀐 때만 한 판 더
  const hist = repo.academyHistory(id);
  const prevApplied = hist.find((v) => v.hash === s.hash) ?? null;
  if (hist[0]?.hash !== hash) {
    const d = hist[0] ? diffSummary(diffAcademy(hist[0].books, books)) : `처음 ${books.length}권`;
    repo.addAcademyVersion({ studentId: id, at: now, hash, summary: d, books });
  }
  // 시즌: 다음 시즌 시작일 (바뀌면 알림 다시)
  const last = books.flatMap((b) => b.classDates).sort().pop() ?? null;
  const start = nextSeasonStart(last, resp);
  repo.updateStudent(id, { lastCheckedAt: now, lastError: null, gaps, ...(start !== s.seasonStart ? { seasonStart: start, seasonSent: [] } : {}) });

  const t = ctx.today();
  gapMsg = gapNote(upcomingGaps(gaps, t));
  // 2주 연속 책: 이미 담긴 책에도 둘째 주 항목을 맞춘다
  ensurePairs(repo, t, ctx.routineWeekday());
  const { upcoming: future, past } = splitPast(books, t);
  const upcoming = (list: AcademyBook[]) => splitPast(list, t).upcoming;
  if (!s.hash || !prevApplied) {
    // 처음 (또는 지난 기준을 잃음): 남은 수업 책을 카드로. 사람이 지운 책은 빼고(아래 '다시 담기'로)
    const auto = future.filter((b) => !isDismissed(b, s.dismissed));
    if (!auto.length) {
      repo.updateStudent(id, { hash });
      return missingOrToast(s, books, hash, future.length ? '바뀐 내용 없어요' : '남은 수업 책이 없어요');
    }
    openCards(s, auto, hash, past);
    return;
  }
  if (hash === s.hash) return missingOrToast(s, books, hash, '바뀐 내용 없어요');
  diffSheet(s, diffAcademy(upcoming(prevApplied.books), future), hash, books);
}

/**
 * 사이트는 그대로여도 읽을 목록에 없는 커리큘럼 책(지운 책 포함)이 있으면 '다시 담기'를 권한다.
 * 없으면 토스트만
 */
/** 마지막 확인에서 본 책 없는 주 (확인 결과에 한 줄로) */
let gapMsg = '';

function missingOrToast(s: Student, books: AcademyBook[], hash: string, msg: string) {
  const { esc } = ctx;
  const { upcoming, past } = splitPast(books, ctx.today());
  const missing = missingFromList(upcoming, ctx.repo.readingList(), s.id);
  ctx.render();
  if (!missing.length) return ctx.toast(gapMsg ? `${msg} · ${gapMsg}` : msg);
  ctx.openSheet(
    `<h2>${esc(msg.replace('바뀐 내용 없어요', '바뀐 내용은 없어요'))}</h2>
    <p>읽을 목록에 없는 커리큘럼 책 <b class="num">${missing.length}</b>권이 있어요</p>
    <ul class="plain-list">${missing.map((b) => `<li>${esc(b.title)} <small class="meta">수업 ${md(b.classDate)}</small></li>`).join('')}</ul>
    ${gapMsg ? `<p class="meta">${esc(gapMsg)}</p>` : ''}
    <div class="sheet-actions"><button class="btn" data-sheet="close">닫기</button><button class="btn primary" data-ac-readd>다시 담기</button></div>`,
    { center: true },
  );
  document.querySelector<HTMLElement>('[data-ac-readd]')!.onclick = () => openCards(s, missing, hash, past);
}

function openCards(s: Student, books: AcademyBook[], hash: string, past = 0) {
  const entries = books.map((b) => ({
    raw: b.title,
    title: b.title,
    author: b.author,
    publisher: b.publisher,
    isbn13: null,
    needBy: b.classDate,
    memo: b.classDates.length > 1 ? `${b.classDates.length}주 나눠 읽기 · 둘째 주 분은 다른 도서관에서 따로 신청` : null,
  }));
  startBatch(ctx, entries, {
    title: `${displayName(s)} 커리큘럼 ${books.length}권`,
    note: [pastNote(past), gapMsg].filter(Boolean).join(' · ') || undefined,
    source: { kind: 'academy', studentId: s.id },
    extras: books.map((b) => ({ cover: b.cover, classDates: b.classDates })),
    // 다시 담은 책은 지운 표시에서 뺀다 (담은 뒤 저장이 끝나 지운 표시가 새로 생기지 않게 마지막에)
    onSaved: () => {
      const cur = ctx.repo.students().find((x) => x.id === s.id);
      ctx.repo.updateStudent(s.id, { hash, dismissed: undismiss(cur?.dismissed, books) });
      // 2주 연속 책은 둘째 주 항목을 하나 더 (첫 주와 다른 도서관에서 따로 신청)
      ensurePairs(ctx.repo, ctx.today(), ctx.routineWeekday());
    },
  });
}

function diffSheet(s: Student, d: AcademyDiff, hash: string, books: AcademyBook[]) {
  const { esc, repo } = ctx;
  if (diffEmpty(d)) {
    // 지난 수업만 바뀜
    repo.updateStudent(s.id, { hash });
    return missingOrToast(s, books, hash, '바뀐 내용 없어요 (지난 수업만 달라졌어요)');
  }
  const items = repo.readingList();
  const planned = planAcademyUpdate(items, s.id, d, appliedCheck());
  // 사람이 지운 책은 새 책으로 다시 넣지 않는다
  const plan = { ...planned, toAdd: planned.toAdd.filter((b) => !isDismissed(b, s.dismissed)) };
  const li = (t: string) => `<li>${t}</li>`;
  ctx.openSheet(`<h2>${esc(displayName(s))} 커리큘럼이 바뀌었어요</h2>
    <p class="meta">${esc(diffSummary(d))}</p>
    ${gapMsg ? `<p class="meta">${esc(gapMsg)}</p>` : ''}
    <ul class="plain-list diff">
      ${d.added.map((b) => li(`<b>추가</b> ${esc(b.title)} <small class="meta">수업 ${md(b.classDate)}</small>`)).join('')}
      ${d.replaced.map((r) => li(`<b>바뀜</b> ${md(r.classDate)} ${esc(r.from.title)} → ${esc(r.to.title)}`)).join('')}
      ${d.moved.map((m) => li(`<b>날짜</b> ${esc(m.book.title)} <small class="meta">${md(m.from)} → ${md(m.to)}</small>`)).join('')}
      ${d.removed.map((b) => li(`<b>빠짐</b> ${esc(b.title)} <small class="meta">목록에서 지우지 않고 표시만 해요</small>`)).join('')}
    </ul>
    <p class="meta">아직 신청 안 한 책만 날짜를 바꿔요. 이미 신청한 책은 '커리큘럼이 바뀌었어요'로 표시해요${plan.toAdd.length ? `. 새 책 ${plan.toAdd.length}권은 다음 화면에서 확인해요` : ''}</p>
    <div class="sheet-actions"><button class="btn" data-sheet="close">나중에</button><button class="btn primary" data-df="apply">반영하기</button></div>`);
  document.querySelector<HTMLElement>('[data-df="apply"]')!.onclick = () => {
    const list = repo.readingList();
    const now = new Date().toISOString();
    const events = [];
    for (const u of plan.updates) {
      const it = list.find((i) => i.id === u.id);
      if (!it) continue;
      Object.assign(it, u.patch);
      if (u.patch.needBy) it.week = null; // 아래에서 다시 계산
      events.push({ key: titleOf(it.title), title: it.title, at: now, kind: 'change' as const, text: u.patch.flag ?? (u.patch.needBy ? `수업일 ${md(u.patch.needBy)}로 바뀜` : '커리큘럼 바뀜') });
    }
    // 날짜가 바뀐 책은 신청 주도 다시
    for (const it of list) if (!it.week && it.needBy) it.week = weekOf(it.needBy);
    repo.saveReadingList(list);
    ensurePairs(repo, ctx.today(), ctx.routineWeekday());
    repo.addBookEvents(events);
    ctx.closeSheet();
    if (plan.toAdd.length) openCards(s, plan.toAdd, hash);
    else {
      repo.updateStudent(s.id, { hash });
      ctx.toast('반영했어요');
      ctx.render();
    }
  };
}

function weekOf(needBy: string): string {
  // batch-ui 와 같은 규칙: 신청일이 든 주 (지났으면 이번 주)
  const s = ctx.repo.settings();
  const wd = ctx.routineWeekday();
  const lead = s.leadWeeks || 2;
  const [y, m, d] = needBy.split('-').map(Number);
  const cls = new Date(Date.UTC(y!, m! - 1, d!));
  const mon = new Date(cls);
  mon.setUTCDate(cls.getUTCDate() - ((cls.getUTCDay() + 6) % 7) - lead * 7);
  const apply = new Date(mon);
  apply.setUTCDate(mon.getUTCDate() + ((wd + 6) % 7));
  const t = ctx.today();
  const applyIso = apply.toISOString().slice(0, 10);
  if (applyIso < t) {
    const [ty, tm, td] = t.split('-').map(Number);
    const tt = new Date(Date.UTC(ty!, tm! - 1, td!));
    tt.setUTCDate(tt.getUTCDate() - ((tt.getUTCDay() + 6) % 7));
    return tt.toISOString().slice(0, 10);
  }
  return mon.toISOString().slice(0, 10);
}

function historySheet(id: string) {
  const { esc, repo } = ctx;
  const s = repo.students().find((x) => x.id === id);
  const hist = repo.academyHistory(id);
  ctx.openSheet(`<h2>${esc(displayName(s))} 커리큘럼 이력</h2>
    ${
      hist.length
        ? `<ul class="plain-list">${hist
            .map(
              (v, i) => `<li><details><summary><b>${esc(when(v.at))}</b> · ${esc(v.summary)}${v.hash === s?.hash ? ' <span class="tag accent">목록에 반영</span>' : ''}</summary>
              <ul class="plain-list small">${v.books.map((b) => `<li>${md(b.classDate)} ${esc(b.title)}${hist[i + 1] && !hist[i + 1]!.books.some((x) => titleOf(x.title) === titleOf(b.title)) ? ' <small class="tag">새로</small>' : ''}</li>`).join('')}</ul></details></li>`,
            )
            .join('')}</ul>`
        : '<p class="meta">아직 확인한 적이 없어요</p>'
    }
    <div class="sheet-actions"><button class="btn" data-sheet="close">닫기</button></div>`);
}

/** 책 한 권의 이력: 커리큘럼 → 신청 → 도착 → 대출 → 반납·연장·취소 */
export function timelineSheet(item: ReadingItem) {
  const { esc, repo } = ctx;
  const k = titleKey(item.title);
  const rows: Array<{ at: string; text: string }> = [];
  for (const e of repo.bookEvents(titleOf(item.title))) rows.push({ at: e.at, text: e.text });
  for (const l of repo.applyLog()) if (titleKey(l.title) === k && !l.test) rows.push({ at: l.at, text: `${l.ok ? '신청' : '신청 안 됨'} · ${l.accountName}${l.libraryName ? ` · ${l.libraryName}` : ''}${l.message ? ` · ${l.message}` : ''}` });
  for (const a of repo.accounts()) {
    for (const x of a.status?.interloans ?? []) if (titleKey(x.title) === k) rows.push({ at: x.requestedAt ?? a.status!.fetchedAt, text: `상호대차 ${x.status ?? ''} · ${a.nickname}` });
    for (const x of a.status?.loans ?? []) if (titleKey(x.title) === k) rows.push({ at: x.loanDate ?? a.status!.fetchedAt, text: `대출 중 · 반납 ${x.dueDate ? md(x.dueDate) : '-'} · ${a.nickname}` });
  }
  for (const r of repo.records()) if (titleKey(r.title) === k) rows.push({ at: r.borrowedAt ?? r.requestedAt, text: `기록 · ${r.status}` });
  rows.sort((a, b) => a.at.localeCompare(b.at));
  ctx.openSheet(`<h2>${esc(item.title)}</h2>
    ${rows.length ? `<ol class="timeline">${rows.map((r) => `<li><small class="meta num">${esc(r.at.slice(0, 10).slice(5).replace('-', '/'))}</small> ${esc(r.text)}</li>`).join('')}</ol>` : '<p class="meta">아직 기록이 없어요</p>'}
    <div class="sheet-actions"><button class="btn" data-sheet="close">닫기</button></div>`);
}
