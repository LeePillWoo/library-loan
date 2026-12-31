import { observeCovers } from './cover-loader.ts';
import { greetSituations, greetingPool, pickGreeting, rememberGreeting, seoulParts, withName } from '../../src/core/greeting.ts';
import { GREETINGS } from './greetings.ts';
import { emptyShelf, shelfCovers } from './shelf.ts';
import { bindBookTitles as bindBookTitleClicks, bookCover, bookLine, bookRow, bookTitleBtn as bookTitleButton, coverLookup, type BookRowRef } from './book-row.ts';
import { avatar, avatarPicker, forgetAvatar, saveAvatar, bindAvatars } from './avatar.ts';
// 웹앱 진입점. 화면 6개(찾기·읽을 목록·내 서재·기록·도서관·설정)를 하단 탭으로 오간다.
// 신청: APK 에서는 확인 화면을 거쳐 "신청"을 한 번 누르면 앱이 도서관에 보낸다(사용자 세션, 비밀번호 저장 없음).
//       웹 브라우저에서는 안양시 도서관 검색 화면을 열어 준다.
import { accountQuota, dLabel, duplicateWarnings, homeSummary, libraryFull, renewInfo, siteName, type LibraryAccount } from '../../src/core/account.ts';
import { runErrorNotice } from '../../src/core/run-notice.ts';
import { arrivalShort, arrivalText } from '../../src/core/arrival.ts';
import { LIBRARIES, isTemporarilyClosed, localDay, localStamp, pickupProblem, toIsoDate, weekdayName } from '../../src/core/libraries.ts';
import { booksForWeek, fillFoundBooks, routineLine, routinePhase, routineTitle } from '../../src/core/routine.ts';
import { PICKUP_CONFIG } from '../../src/core/pickup.ts';
import { RULES, UIWANG_RULES, computeQuota, recordDates, rulesFor, type LoanRecord, type RecordKind, type RecordStatus } from '../../src/core/quota.ts';
import { groupByWeek, reorderWithin, nextOrder, renumber, weekStart, type ReadingItem } from '../../src/core/schedule.ts';
import { sortByMyLibraries, sortLibraries } from '../../src/core/sort.ts';
import type { BookCandidate, CopyRef, HoldingState, Library, LibraryHolding } from '../../src/core/types.ts';
import { LINKS, anyangSearchUrl, appIntentUrl, bookShareUrl, parseBookLink } from '../../src/core/urls.ts';
import { appliedNotice, dedupe, noticePayload, type AppliedBook, type Notice, type WatchItem } from '../../src/core/notify.ts';
import { loanRule, recheckLine } from '../../src/core/loanrule.ts';
import { appliedBooks, holdUnsure, noticeForRun, runWeekly, saveAutoRun, saveFailedRun, weeklyInputFrom, weeklyMissed, type AutoRunResult } from './autorun.ts';
import { ANYANG_MYPAGE, interloanPopupUrl, maskValue } from '../../src/sources/anyang-mypage.ts';
import { UNMANNED, UNMANNED_RULES, UW_PAGES, UW_RESERVE_RULES, manageCodeOf, unmannedByLibrary, unmannedLoadDay, unmannedPickupUntil, unmannedState } from '../../src/sources/uiwang-loan.ts';
import { Api, type AppConfig, type Availability } from './api.ts';
import { siteOf, prepareUnmanned, prepareUwReserve, findUwRef, type UwPlan } from './library.ts';
import { hasAutoLogin, openPasswordChangeInApp, savedLoginId, takeLoginProblem } from './library.ts';
import { mountLoginProblemBanner } from './login-problem-ui.ts';
import { loginProblemNotice, nextLoginProblem } from '../../src/core/login-failure.ts';
import { accountsToRecheck, accountsToRevive, useSavedLogin, updateLoginNotice, versionChanged } from '../../src/core/session.ts';
import { EXPIRED_AT_SEND, UNSURE_NOW, sendInterloan, sendUwPlan } from './apply-once.ts';
import { flowText, allowAutoLogin, loginNeedsInput, loginStopOf, debugNote, openInApp, openPlainInApp, SessionExpired, autoLogin, diagnosticReport, forgetSession, isNative, loginInApp, removeAutoLogin, saveAutoLogin, withSession, openPopupInApp, openPopupAndWait, prepareApply, prepareAction, runAction, readMyLibrary, readLoanHistory, readMemberCard, openMyInfoInApp, submitApply, resetActive, setDebug, debugEntries, debugForms, type ApplyPlan } from './library.ts';
import { mascot } from './mascot.ts';
import { Background, syncSchedule } from './background.ts';
import { parseBookList, type ListEntry } from '../../src/core/batch.ts';
import { curriculumBooks, parseCurriculum } from '../../src/core/curriculum.ts';
import { pastNote, splitPast } from '../../src/core/academy.ts';
import { needPlan } from '../../src/core/needby.ts';
import { batchActive, cancelBatch, renderBatch, startBatch, titleOf, type BatchCtx } from './batch-ui.ts';
import { App } from '@capacitor/app';
import { bindReadingRows, exitReadingSelection, readingRow, readingEditor, selectionBar } from './reading-row.ts';
import { backStep } from './back.ts';
import { academyCtxReady, academyHtml, academyTabsHtml, readingAcademy, bindAcademy, openAcademy, showAcademyTab, timelineSheet } from './academy-ui.ts';
import { accountsCardHtml, accountsViewHtml, bindAccountsView, claimLibraryLogin, dedupeOnStart, setAccountsHooks } from './accounts-ui.ts';
import { existingLibraryLogin } from './account-dedupe.ts';
import { ensurePairs, readingGapRows, withGapGroups } from './academy-weeks.ts';
import { setPurpleHooks } from './purple-ui.ts';
import { isPurpleItem } from '../../src/core/purple.ts';
import { sourceTagger } from './source-tags.ts';
import { backupFileName, parseBackup } from '../../src/core/backup.ts';
import { DEFAULT_AUTO_APPLY, canEnableAutoApply, type AutoApplySettings } from '../../src/core/autoapply.ts';
import { ACTION_NAMES, type ActionKind } from '../../src/sources/anyang-actions.ts';
import { Share } from './share.ts';
import { ask, askOpen, closeAsk, showDialog, trackKeyboard } from './dialog.ts';
import { LATEST_APK_URL, NEED_PERMISSION, canInstall, compareVersions, currentVersion, downloadAndInstall, fetchLatestRelease, type LatestRelease } from './update.ts';
import { LocalStorageStore, Repo, newId } from './storage.ts';
import { applyInfoAll, closureNotices, todayStatus, type LibInfoDoc } from '../../src/core/libinfo.ts';
import { libInfoSheetHtml, statusChip, statusLine } from './libinfo-ui.ts';
import { walkInOptions } from '../../src/core/walkin.ts';
import { walkInSheetHtml } from './walkin-ui.ts';
import { cardOpen, closeCard, openCardLink, openMemberCards, type CardCtx, type CardLoad } from './membercard-ui.ts';
import { candidateListHtml, isOtherEdition, libraryBook, openBookInfo, rememberAvailability, type BookInfoCtx, type BookRef } from './bookinfo.ts';
import type { BookAction } from '../../src/core/bookinfo.ts';
import { bindSchedule, scheduleHtml, type ScheduleCtx } from './schedule.ts';
import { renderJournal } from './journal.ts';
import type { HistoryCtx } from './history.ts';
import { bindReadTags, closeReadPick, openTagManager, readBadges, readingDoneChanged, readMarker, readPickOpen, tagManagerCardHtml } from './read-tags.ts';
import { bookInfoExtras } from './bookinfo.ts';
import { dayText, seedLoanHistory } from '../../src/core/history.ts';
import { needText } from '../../src/core/weekplan.ts';
import { unreadList } from '../../src/core/account.ts';
import { openAnyangReserve, type AyReserveDeps } from './anyang-reserve-ui.ts';
import { findBook } from './find-book.ts';
import { repairLinks } from './repair-links.ts';
import { compareAuthors, compareTitles, linkBroken, otherVolume, sameTitle, SIMILAR_TEXT, titleFinder } from '../../src/core/same-book.ts';
import { sendAnyangReserve } from './anyang-reserve-client.ts';

bindAvatars();
const repo = new Repo(new LocalStorageStore());
/** 계정·앱 안 신청 화면을 보일지. APK 이거나, 스크린샷용 미리보기(localStorage ll:v1:ui-preview)일 때 */
const nativeUi = () => isNative() || localStorage.getItem('ll:v1:ui-preview') === 'true';
/** 서버 주소: 설정값 > (APK) config.js 의 기본값 > (웹) 이 웹앱과 같은 주소 */
const api = new Api(() => repo.settings().apiBase || (isNative() ? ((window as { LIBRARY_LOAN_API?: string }).LIBRARY_LOAN_API ?? '') : ''));
observeCovers((r, skip) => api.cover(r.isbn13 ?? '', r.title, r, skip), (title, isbn, url) => repo.rememberLoanCover(title, isbn, url));

const FALLBACK_CONFIG: AppConfig = { libraries: LIBRARIES, pickup: PICKUP_CONFIG, rules: RULES, links: LINKS, source: 'site' };
/** 서버(또는 예전 캐시)가 준 도서관에 운영 시간·휴관 요일이 비어 있으면 앱에 든 값으로 채운다 (의왕 '오늘' 배지가 빠지지 않게) */
function withBundledInfo(c: AppConfig): AppConfig {
  const byId = new Map(LIBRARIES.map((l) => [l.id, l]));
  const keys = ['hours', 'closedDays', 'closedText', 'address', 'tel'] as const;
  return {
    ...c,
    libraries: c.libraries.map((l) => {
      const b = byId.get(l.id);
      if (!b) return l;
      const out = { ...l } as Record<string, unknown>;
      for (const k of keys) if ((out[k] === null || out[k] === undefined) && b[k] != null) out[k] = b[k];
      return out as unknown as Library;
    }),
  };
}
let config: AppConfig = withBundledInfo(repo.cachedConfig<AppConfig>() ?? FALLBACK_CONFIG);
let serverOk: boolean | null = null;

// ---------- 작은 도우미 ----------
const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
// 도서관 정보: config(처음 모은 값) 위에 서버 자동 갱신(/api/libinfo) 값을 얹은 것. 둘 중 하나가 바뀔 때만 다시 합친다
let libInfo: LibInfoDoc | null = repo.cachedLibInfo<LibInfoDoc>()?.doc ?? null;
let mergedLibs: { src: Library[]; info: LibInfoDoc | null; out: Library[] } | null = null;
const libs = () => {
  if (mergedLibs?.src !== config.libraries || mergedLibs.info !== libInfo) mergedLibs = { src: config.libraries, info: libInfo, out: applyInfoAll(config.libraries, libInfo) };
  return mergedLibs.out;
};
const lib = (id: string | null | undefined) => libs().find((l) => l.id === id);
const libName = (id: string | null | undefined) => lib(id)?.name ?? id?.replace(/^unlisted:/, '') ?? '-';
/** "귀인동(꿈드림)작은도서관" → "귀인동(꿈드림)" (버튼처럼 좁은 곳에서) */
const shortName = (id: string | null | undefined) => libName(id).replace(/(작은)?도서관$/, '') || libName(id);
const searchable = (l: Library) => l.city === 'uiwang' || l.kind !== 'small';
const routineWeekday = () => repo.settings().routineWeekday ?? config.pickup.defaultRoutineWeekday ?? 3;
const today = () => toIsoDate(new Date());
const md = (iso: string | null | undefined) => (iso ? `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}` : '-');
/** 받침에 따라 (으)로 */
function ro(word: string): string {
  const ch = [...word].reverse().find((c) => /[가-힣]/.test(c));
  if (!ch) return `${word}(으)로`;
  const jong = (ch.charCodeAt(0) - 0xac00) % 28;
  return `${word}${jong === 0 || jong === 8 ? '로' : '으로'}`;
}

// 선 아이콘 한 벌 (24 격자, 1.6 선)
const ICONS: Record<string, string> = {
  search: 'M10.5 18a7.5 7.5 0 1 1 5.3-2.2L21 21',
  book: 'M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3',
  history: 'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l4 2',
  shelf: 'M4 20h16M6 20V6M10 20V4M14 20V8l3-1 3 13',
  building: 'M3 21h18M5 21V10l7-5 7 5v11M9 21v-6h6v6',
  settings: 'M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  star: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  reorder: 'M7 20V4l-4 4m4-4 4 4M17 4v16l-4-4m4 4 4-4',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  external: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  copy: 'M9 9h10v11H9zM5 15V4h10',
  pencil: 'M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4',
  trash: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7',
  barcode: 'M3 8V4h5M16 4h5v4M3 16v4h5M16 20h5v-4M7 8v8m3-8v8m4-8v8m3-8v8',
  card: 'M2 6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2zM10.5 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0M5 16q3.5-5 7 0M14 10h5M14 14h4',
  pin: 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z',
  chevron: 'M9 6l6 6-6 6',
};
/** 도서관 홈페이지 링크 표시: 앱에서는 앱 안에서 열림(화살표), 웹은 바깥 열기 */
const siteIcon = () => (isNative() ? icon('arrow') : icon('external'));
const icon = (name: string, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

/** 콩이 한마디: 빈 화면·완료·실패에 짧게 한 줄 */
function kongi(mood: 'read' | 'happy' | 'sleepy', line: string): string {
  return `<div class="kongi">${mascot(mood, 40)}<p>${esc(line)}</p></div>`;
}

function toast(msg: string) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2400);
}

function currentPickupId(): string {
  const s = repo.settings();
  const saved = s.defaultPickupId && lib(s.defaultPickupId);
  if (saved && !pickupProblem(saved)) return saved.id;
  return config.pickup.defaultPickupId;
}

function pickupSelect(name: string, selected: string | null, includeEmpty = false): string {
  const opts = libs().filter((l) => !pickupProblem(l));
  const opt = (l: Library) => `<option value="${l.id}" ${l.id === selected ? 'selected' : ''}>${esc(l.name)}</option>`;
  const fav = repo.settings().favoritePickupIds.map((id) => opts.find((l) => l.id === id)).filter((l): l is Library => !!l);
  return `<select name="${name}">${includeEmpty ? '<option value="">처음 설정값 사용</option>' : ''}
    ${fav.length ? `<optgroup label="자주 쓰는 곳">${fav.map(opt).join('')}</optgroup>` : ''}
    <optgroup label="공공도서관">${opts.filter((l) => l.kind !== 'small').map(opt).join('')}</optgroup>
    <optgroup label="작은도서관">${opts.filter((l) => l.kind === 'small').map(opt).join('')}</optgroup></select>`;
}

/** 처음 켰을 때 가족 기본값: 내 도서관 = 안양 공공도서관(운영 중), 상태표는 내 도서관만 */
function ensureDefaults() {
  if (!repo.isFirstRun()) return;
  const cities = config.pickup.defaultMyLibraryCities ?? ['anyang'];
  repo.saveSettings({
    myLibraryIds: libs().filter((l) => searchable(l) && l.kind === 'public' && cities.includes(l.city) && !isTemporarilyClosed(l)).map((l) => l.id),
    onlyMyLibraries: true,
  });
}

// ---------- 계정 (APK) ----------
const accounts = () => repo.accounts();
function activeAccount(): LibraryAccount | null {
  const list = accounts();
  return list.find((a) => a.id === repo.settings().activeAccountId) ?? list[0] ?? null;
}

// ---------- 라우터 ----------
type Tab = 'search' | 'reading' | 'records' | 'history' | 'libraries' | 'settings';
const TABS: Array<[Tab, string, string]> = [
  ['search', '찾기', 'search'],
  ['reading', '읽을 목록', 'book'],
  ['records', '내 서재', 'shelf'],
  ['history', '기록', 'history'],
  ['libraries', '도서관', 'building'],
  ['settings', '설정', 'settings'],
];

function currentTab(): Tab {
  const t = location.hash.replace('#', '').split('?')[0] as Tab;
  return TABS.some(([k]) => k === t) ? t : 'search';
}

function renderNav() {
  const tab = currentTab();
  $('#tabs').innerHTML = TABS.map(([k, label, ic]) => {
    const unread = k === 'records' ? repo.notices().filter((n) => !n.read).length : 0;
    const dot =
      k === 'settings' && hasUpdate()
        ? '<i class="badge-dot" aria-label="새 버전 있음"></i>'
        : unread
          ? `<i class="badge-dot" aria-label="새 알림 ${unread}개"></i>`
          : '';
    return `<a href="#${k}" class="tab ${k === tab ? 'on' : ''}" ${k === tab ? 'aria-current="page"' : ''}>${icon(ic)}${dot}<span>${label}</span></a>`;
  }).join('');
}

// ---------- 앱 업데이트 (APK) ----------
interface UpdateState {
  current: string | null;
  latest: LatestRelease | null;
  checking: boolean;
  /** 내려받는 중 % (null 이면 안 받는 중) */
  percent: number | null;
  message: string | null;
  needPermission: boolean;
}
const upd: UpdateState = { current: null, latest: null, checking: false, percent: null, message: null, needPermission: false };
const hasUpdate = () => !!(upd.current && upd.latest && compareVersions(upd.latest.version, upd.current) > 0);

async function checkUpdate(quiet: boolean) {
  if (!isNative() || upd.checking) return;
  upd.checking = true;
  if (!quiet) upd.message = null;
  if (currentTab() === 'settings') render();
  try {
    upd.current ??= await currentVersion();
    upd.latest = await fetchLatestRelease();
    repo.setDayCache('update', today(), upd.latest);
    if (!quiet) upd.message = hasUpdate() ? null : '지금 최신 버전이에요';
  } catch (e) {
    if (!quiet) upd.message = `확인하지 못했어요 (${(e as Error).message}). 인터넷 연결을 확인해 주세요`;
  }
  upd.checking = false;
  render();
}

async function installUpdate() {
  if (!upd.latest || upd.percent !== null) return;
  upd.message = null;
  upd.needPermission = false;
  try {
    if (!(await canInstall())) upd.needPermission = true;
    upd.percent = 0;
    render();
    await downloadAndInstall(upd.latest.apkUrl, (p) => {
      upd.percent = p;
      const el = document.querySelector('[data-upd-progress]');
      if (el) el.textContent = `내려받는 중 ${p}%`;
    });
    upd.needPermission = false;
    upd.message = '설치 화면이 열렸어요. "업데이트"(또는 "설치")를 누르면 끝나요';
  } catch (e) {
    const err = e as { code?: string; message?: string };
    if (err.code === NEED_PERMISSION) {
      upd.needPermission = true;
      upd.message = null;
    } else upd.message = err.message ?? '업데이트를 내려받지 못했어요';
  }
  upd.percent = null;
  render();
}

function updateCardHtml(): string {
  if (!isNative()) {
    return `<section class="card"><h2>안드로이드 앱</h2>
      <p class="meta">갤럭시에서 앱으로 쓰면 가족 계정으로 바로 신청할 수 있어요. 처음 한 번만 내려받으면, 그다음부터는 앱 설정의 "업데이트 확인"으로 새 버전을 받아요.</p>
      <a class="btn small" href="${LATEST_APK_URL}" rel="noopener">앱(APK) 내려받기</a></section>`;
  }
  const newer = hasUpdate();
  const busy = upd.percent !== null;
  const status = upd.checking
    ? '확인하는 중…'
    : newer
      ? `<b class="upd-new">새 버전 ${esc(upd.latest!.version)}이 나왔어요</b>`
      : upd.latest
        ? '최신 버전이에요'
        : '';
  return `<section class="card update-card${newer ? ' has-new' : ''}" id="update">
      <h2>앱 버전</h2>
      <p class="meta" data-ver>지금 ${esc(upd.current ?? '확인 중')}${status ? ` · ${status}` : ''}</p>
      ${newer && upd.latest!.notes ? `<ul class="upd-notes" tabindex="0" aria-label="바뀐 점">${upd.latest!.notes.split('\n').map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
      ${
        upd.needPermission
          ? `<div class="notice lemon"><b>설치 권한을 한 번 켜 주세요</b>
              <ol class="steps-list"><li>방금 열린 화면에서 "이 출처 허용"(출처를 알 수 없는 앱)을 켜요</li><li>뒤로 가기로 앱에 돌아와요</li><li>"새 버전 받기"를 다시 눌러요</li></ol>
              <p class="meta">이 앱의 업데이트 파일만 받아요 (github.com/LeePillWoo/library-loan 릴리스).</p></div>`
          : ''
      }
      ${busy ? `<p class="meta" data-upd-progress aria-live="polite">내려받는 중 ${upd.percent}%</p>` : ''}
      ${upd.message ? `<p class="meta" aria-live="polite">${esc(upd.message)}</p>` : ''}
      <div class="row wrap">${
        newer
          ? `<button class="btn small primary" data-upd="install" ${busy ? 'disabled' : ''}>${busy ? '내려받는 중' : '새 버전 받기'}</button>`
          : `<button class="btn small" data-upd="check" ${upd.checking ? 'disabled' : ''}>업데이트 확인</button>`
      }</div>
    </section>`;
}

const memberButton = () => `<button class="btn small card-entry" type="button" data-act="cards" aria-label="모바일 회원증">${icon('card')} 회원증</button>`;

function tabHeader(title: string, tools = '', selection = '') {
  return `<header class="page-head tab-head"><h1 class="brand">${esc(title)}</h1><div class="hero-tools">${tools}</div>${selection}</header>`;
}

function render() {
  exitReadingSelection();
  renderNav();
  const view = $('#view');
  view.style.minHeight = '';
  const tab = currentTab();
  if (tab === 'search') renderSearch(view);
  if (tab === 'reading') renderReading(view);
  if (tab === 'records') renderRecords(view);
  if (tab === 'history') renderJournal(view, historyCtx(), tabHeader('기록'));
  if (tab === 'libraries') renderLibraries(view);
  if (tab === 'settings') renderSettings(view);
  if (tab !== 'settings') mountLoginProblemBanner(view, accounts(), loginProblemHooks);
  renderActionBar();
}

/** 비밀번호가 바뀌었거나 변경이 필요한 계정 배너 (web/src/login-problem-ui.ts) */
const loginProblemHooks = {
  esc,
  login: (id: string) => void loginAccount(id),
  retype: (id: string) => void retypeLogin(id),
  recheck: (id: string) => {
    allowAutoLogin(id);
    repo.updateAccount(id, { loginProblem: null });
    void refreshAccount(id, true);
  },
  // 안양은 로그인해야 변경·약관 화면이 나온다 → 도서관 로그인 창을 연다
  openChange: (acc: LibraryAccount, url: string | null) => (url ? openPasswordChangeInApp(acc, url) : loginInApp(acc.id, siteOf(acc))),
  dismiss: (id: string) => {
    repo.updateAccount(id, { loginProblem: null });
    render();
  },
};

// ---------- 찾기 ----------
interface SearchState {
  query: string;
  candidates: BookCandidate[] | null;
  chosen: BookCandidate | null;
  availability: Availability | null;
  pickupOverride: string | null;
  /** 상태 목록에서 고른 도서관 (그 도서관 책으로 신청) */
  selectedLib: string | null;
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
  selectedLib: null,
  loading: false,
  error: null,
  showAll: false,
};

function renderSearch(view: HTMLElement) {
  const s = search;
  const result = !s.loading && s.availability && s.chosen;
  const home = !s.loading && !s.candidates && !s.availability;
  view.innerHTML = `
    <div class="hero ${home ? 'home' : 'compact'}">
      ${tabHeader('콩이의 도서관', nativeUi() ? memberButton() : '')}
      ${sourceBadge()}
      ${home ? `<div class="hero-greet"><p class="hero-title">${esc(greeting())}</p><p class="hero-sub">${esc(libName(currentPickupId()))}에서 받아요</p></div>${mascot('read', 112)}` : ''}
      <form id="search-form" class="search-bar" role="search">
        ${icon('search', 'search-i')}
        <input name="q" type="search" inputmode="search" enterkeyhint="search" placeholder="책 제목, 저자, ISBN" value="${esc(s.query)}" autocomplete="off" aria-label="검색어" />
        ${nativeUi() ? `<button class="icon-btn scan-btn" type="button" data-act="scan" aria-label="바코드로 책 찾기">${icon('barcode')}</button>` : ''}
        <button class="btn primary" type="submit">찾기</button>
      </form>
    </div>
    ${s.error ? `<p class="note error">${esc(s.error)}</p>` : ''}
    ${linkOpened && !isNative() ? `<p class="note">가족이 보낸 책이에요. 앱이 있으면 <a class="link inline" href="${esc(appIntentUrl(linkOpened.isbn13, linkOpened.title, location.href))}">앱에서 열기</a></p>` : ''}
    ${s.loading ? `<div class="loading">${mascot('read', 88)}<p>도서관 서가를 살펴보는 중이에요</p></div>` : ''}
    ${result ? availabilityHtml(s.chosen!, s.availability!) : ''}
    ${!s.loading && !s.availability && s.candidates ? candidatesHtml(s.candidates) : ''}
    ${home ? homeHtml() : ''}
  `;
  document.body.classList.toggle('has-action', !!result);
  const form = $<HTMLFormElement>('#search-form', view);
  form.onsubmit = (e) => {
    e.preventDefault();
    const q = String(new FormData(form).get('q') ?? '').trim();
    if (q) void doSearch(q);
  };
  view.querySelector<HTMLElement>('[data-act="scan"]')?.addEventListener('click', () => void scanAndOpen());
  view.querySelector<HTMLElement>('[data-act="cards"]')?.addEventListener('click', () => openMemberCards(cardCtx()));
  view.querySelectorAll<HTMLElement>('[data-pick]').forEach((el) => {
    el.onclick = () => void openBookInfo(s.candidates![Number(el.dataset.pick)]!, bookInfoCtx(true));
  });
  const rc = view.querySelector<HTMLElement>('[data-act="routine-check"]');
  if (rc) rc.onclick = () => void checkRoutine();
  view.querySelectorAll<HTMLElement>('[data-act="routine-open"]').forEach((el) => {
    el.onclick = () => {
      const it = repo.readingList().find((i) => i.id === el.dataset.id);
      if (it) searchFor(it);
    };
  });
  bindAvailability(view);
}

function sourceBadge() {
  if (serverOk === false) return '<span class="tag warn">서버 연결 안 됨</span>';
  return config.source === 'mock' ? '<span class="tag warn" title="MOCK=1 로 켠 샘플 데이터">샘플 데이터</span>' : '';
}

/** 계정 도서관에 맞는 규정 (의왕 계정은 의왕 규정) */
const rulesOf = (acc: Pick<LibraryAccount, 'site'> | null | undefined) => rulesFor(siteOf(acc), config.rules);

type ShelfStatus = NonNullable<LibraryAccount['status']>;
/** 권수 글자. 그 목록을 못 읽었으면 0 이 아니라 '?' */
const countText = (st: ShelfStatus, key: 'loans' | 'interloans' | 'reservations', n: number) => (unreadList(st, key) ? '?' : String(n));
/** "상호대차 2권, 예약 1권" 남은 권수. 못 읽은 목록 것은 '?권' */
function leftText(st: ShelfStatus, q: ReturnType<typeof accountQuota>, uw = false): string {
  const first = uw ? `무인예약 ${countText(st, 'reservations', q.unmannedLeft)}권` : `상호대차 ${unreadList(st, 'loans') ? '?' : countText(st, 'interloans', q.interloanLeft)}권`;
  return `${first}, 예약 ${countText(st, 'reservations', q.reservationLeft)}권`;
}

function quotaLine(): string {
  const acc = nativeUi() ? activeAccount() : null;
  if (acc?.status) {
    const uw = siteOf(acc) === 'uiwang';
    return `${esc(acc.nickname)}${uw ? '(의왕)' : ''} · ${leftText(acc.status, accountQuota(acc.status, today(), rulesOf(acc)), uw)} 더 가능`;
  }
  const q = computeQuota(repo.records(), repo.settings().loansNow, config.rules);
  return `상호대차 ${q.interloanLeft}권, 예약 ${q.reservationLeft}권 더 가능`;
}

/**
 * 콩이 인사 (문구 web/src/greetings.ts, 고르기 src/core/greeting.ts). 앱을 열 때·앱으로 돌아올 때 하나 골라 두고,
 * 그 사이 다시 그릴 땐 같은 문구. 상황(오늘 반납·도착·신청일·수업일) → 명절 → 시간대·요일·계절 랜덤, 최근 문구는 피한다
 */
let greetLine: string | null = null;
function newGreeting() {
  const now = new Date();
  const { date, weekday } = seoulParts(now);
  const statuses = nativeUi() ? repo.accounts().map((a) => a.status).filter((x): x is NonNullable<typeof x> => !!x) : [];
  const situations = greetSituations({
    today: date,
    tomorrow: new Date(Date.parse(`${date}T12:00:00Z`) + 864e5).toISOString().slice(0, 10),
    dueDates: statuses.flatMap((st) => st.loans.map((l) => l.dueDate).filter((d): d is string => !!d)),
    arrived: statuses.reduce((n, st) => n + homeSummary(st).arrived, 0),
    weekday,
    applyWeekday: routineWeekday(),
    booksThisWeek: booksForWeek(repo.readingList().filter((i) => !isPurpleItem(i) && !i.done), date).length,
    classDates: repo.readingList().filter((i) => !i.done && i.source?.kind === 'academy').flatMap((i) => [i.needBy ?? '', ...(i.classDates ?? [])]),
  });
  const recent = repo.greetRecent();
  greetLine = pickGreeting(greetingPool(GREETINGS, now, situations), recent);
  repo.saveGreetRecent(rememberGreeting(recent, greetLine));
}
function greeting(): string {
  if (greetLine == null) newGreeting();
  const acc = nativeUi() ? activeAccount() : null;
  return withName(acc?.nickname, greetLine ?? '');
}

/** 남은 권수 요약 (큰 숫자) */
function homeHtml() {
  const reading = repo.readingList().filter((i) => !i.done);
  const thisWeek = booksForWeek(repo.readingList().filter((i) => !isPurpleItem(i)), today()).length;
  const tile = (href: string, ic: string, tone: string, title: string, sub: string) =>
    `<a class="tile ${tone}" href="${href}"><span class="tile-icon">${icon(ic)}</span><b>${title}</b><small>${sub}</small></a>`;
  const acc = nativeUi() ? activeAccount() : null;
  const r = config.rules;
  let tiles: string[];
  if (acc?.status) {
    // 앱: 도서관에서 읽어 온 내 서재 기준
    const sm = homeSummary(acc.status);
    const q = accountQuota(acc.status, today(), rulesOf(acc));
    const pickup = lib(repo.settings().defaultPickupId ?? config.pickup.defaultPickupId);
    const uw = siteOf(acc) === 'uiwang';
    // 못 읽은 목록은 '0권'이라고 하지 않는다
    const st = acc.status;
    const noLoans = unreadList(st, 'loans');
    const noRes = unreadList(st, 'reservations');
    const UNREAD = '목록을 못 읽었어요';
    tiles = uw ? [
      tile('#records', 'shelf', 'coral', `빌린 책 ${countText(st, 'loans', sm.loans)}권`, noLoans ? UNREAD : sm.nearestDue ? `반납 ${dLabel(today(), sm.nearestDue)} (${md(sm.nearestDue)})` : `도서관마다 ${UIWANG_RULES.loanMax}권까지`),
      tile('#records', 'arrow', 'main', `무인예약 ${countText(st, 'reservations', q.activeUnmanned)}권`, noRes ? UNREAD : `${q.unmannedLeft}권 더 가능`),
      tile('#records', 'star', 'lemon', `예약 ${countText(st, 'reservations', q.activeReservations)}권`, noRes ? UNREAD : `${q.reservationLeft}권 더 가능`),
      tile('#reading', 'book', 'sky', `읽을 목록 ${reading.length}권`, thisWeek ? `이번 주 ${thisWeek}권` : '이번 주 책 없음'),
    ] : [
      tile('#records', 'shelf', 'coral', `빌린 책 ${countText(st, 'loans', sm.loans)}권`, noLoans ? UNREAD : sm.nearestDue ? `반납 ${dLabel(today(), sm.nearestDue)} (${md(sm.nearestDue)})` : `${r.loanMax}권까지 빌릴 수 있어요`),
      tile('#records', 'arrow', 'main', `오는 중 ${countText(st, 'interloans', sm.incoming)}권`, unreadList(st, 'interloans') ? UNREAD : sm.arrived ? `${sm.arrived}권 도착, 찾으러 가요` : sm.earliestRequest ? arrivalShort(sm.earliestRequest, pickup) : `상호대차 ${q.interloanLeft}권 더 가능`),
      tile('#records', 'star', 'lemon', `예약 ${countText(st, 'reservations', sm.reservations)}권`, noRes ? UNREAD : `${q.reservationLeft}권 더 가능`),
      tile('#reading', 'book', 'sky', `읽을 목록 ${reading.length}권`, thisWeek ? `이번 주 ${thisWeek}권` : '이번 주 책 없음'),
    ];
  } else {
    const q = computeQuota(repo.records(), repo.settings().loansNow, r);
    const needLogin = nativeUi() && acc && !acc.status;
    tiles = [
      tile('#records', 'shelf', 'coral', `빌린 책 ${q.loansNow}권`, needLogin ? '로그인하면 반납일이 보여요' : `${r.loanMax}권까지`),
      tile('#records', 'arrow', 'main', `오는 중 ${q.activeInterloans}권`, `상호대차 ${q.interloanLeft}권 더 가능`),
      tile('#records', 'star', 'lemon', `예약 ${q.activeReservations}권`, `${q.reservationLeft}권 더 가능`),
      tile('#reading', 'book', 'sky', `읽을 목록 ${reading.length}권`, thisWeek ? `이번 주 ${thisWeek}권` : '이번 주 책 없음'),
    ];
  }
  const who = acc ? `<p class="meta tiles-who">${esc(acc.nickname)} 기준 · <a class="link inline" href="#records">내 서재</a></p>` : '';
  return `
    ${routineCardHtml()}
    <nav class="tiles" aria-label="내 현황">${tiles.join('')}</nav>
    ${who}`;
}

// ---------- 주간 신청 카드 (기본 매주 화요일) ----------
interface RoutineRow {
  itemId: string;
  title: string;
  isbn13: string | null;
  tone: 'go' | 'wait' | 'none' | 'error';
  text: string;
  uiwang: string | null;
}
let routineChecking = false;

function routineCardHtml() {
  const day = today();
  const wd = routineWeekday();
  const books = booksForWeek(repo.readingList().filter((i) => !isPurpleItem(i)), day);
  const rows = repo.dayCache<RoutineRow[]>('routine', day) ?? [];
  const byId = new Map(rows.map((r) => [r.itemId, r]));
  const phase = routinePhase(day, wd);
  return `<section class="card routine ${phase}">
    <div class="row-between"><div><h2>이번 주 읽을 책</h2><p class="meta">${esc(routineTitle(day, wd))}</p></div>
      ${books.length ? `<button class="btn small ${phase === 'today' ? 'primary' : ''}" data-act="routine-check" ${routineChecking ? 'disabled' : ''}>${routineChecking ? '확인 중' : rows.length ? '다시 확인' : '확인하기'}</button>` : ''}</div>
    ${
      books.length
        ? `<ul class="routine-list">${books
            .map((b) => {
              const r = byId.get(b.id);
              return `<li><button class="routine-row" data-act="routine-open" data-id="${b.id}">
                <span class="grow"><b>${esc(b.title)}</b>
                ${r ? `<span class="rline ${r.tone}"><i class="dot ${r.tone}"></i>${esc(r.text)}</span>${r.uiwang ? `<span class="rline sub">${esc(r.uiwang)}</span>` : ''}` : '<span class="rline sub">아직 확인 전</span>'}</span>
                ${icon('arrow', 'muted')}</button></li>`;
            })
            .join('')}</ul>`
        : `<p class="note">이번 주로 정한 책이 없어요. <a href="#reading">읽을 목록</a>에서 책마다 읽을 주를 정해 두세요.</p>`
    }
    <p class="meta">매주 ${weekdayName(wd)}요일 · 요일은 설정에서 바꿔요</p>
  </section>`;
}

async function checkRoutine() {
  if (routineChecking) return;
  routineChecking = true;
  render();
  const day = today();
  const out: RoutineRow[] = [];
  const s = repo.settings();
  const foundBooks = new Map<string, { isbn13: string | null; authors: string[] }>();
  const none = (b: ReadingItem, text: string) => out.push({ itemId: b.id, title: b.title, isbn13: null, tone: 'none', text, uiwang: null });
  for (const b of booksForWeek(repo.readingList().filter((i) => !isPurpleItem(i)), day)) {
    try {
      let isbn = b.isbn13 ?? null;
      let authors = b.authors ?? [];
      if (!isbn) {
        // 확실히 같은 책만 붙인다 (첫 검색 결과를 그냥 쓰지 않는다)
        const { book: found, similar } = await findBook(searchCandidates, b);
        if (!found) {
          none(b, similar.length ? SIMILAR_TEXT : '책을 찾지 못했어요');
          continue;
        }
        isbn = found.isbn13!;
        authors = found.authors;
        foundBooks.set(b.id, { isbn13: isbn, authors });
      }
      const a = await api.availability({ isbn, title: b.title, authors, savedPickup: s.defaultPickupId, uiwang: hasUiwang() });
      if (b.confirmedIsbn !== isbn && linkBroken({ title: b.title, authors }, a.book)) {
        none(b, SIMILAR_TEXT);
        continue;
      }
      const line = routineLine(a.advice);
      const uw = a.uiwangChecked ? a.holdings.filter((h) => lib(h.libraryId)?.city === 'uiwang' && h.state === 'available') : [];
      out.push({
        itemId: b.id,
        title: b.title,
        isbn13: isbn,
        tone: line.tone,
        text: line.text,
        uiwang: a.uiwangChecked && line.tone !== 'go' ? (uw.length ? `의왕 대출가능 ${uw.length}곳: ${uw.map((h) => libName(h.libraryId).replace(/^의왕\s*/, '')).join(', ')}` : '의왕에도 대출가능한 곳 없음') : null,
      });
    } catch (e) {
      out.push({ itemId: b.id, title: b.title, isbn13: b.isbn13 ?? null, tone: 'error', text: (e as Error).message, uiwang: null });
    }
  }
  // 확인하는 몇 초 사이에 목록을 바꿨을 수 있으니, 지금 목록에 찾은 값만 채운다
  const filled = fillFoundBooks(repo.readingList(), foundBooks);
  if (filled) repo.saveReadingList(filled);
  repo.setDayCache('routine', day, out);
  routineChecking = false;
  render();
}

const hasUiwang = () => repo.settings().myLibraryIds.some((id) => lib(id)?.city === 'uiwang');

function candidatesHtml(cands: BookCandidate[]) {
  if (!cands.length) return emptyShelf('다른 제목이나 지은이로 찾아보세요');
  return `<p class="note">${cands.length > 1 ? `${cands.length}권 찾았어요. 어떤 책인가요?` : '이 책이 맞나요?'}</p>
    <ul class="rows">${cands
      .map(
        (b, i) => `<li><button class="book-row" data-pick="${i}" ${b.isbn13 ? '' : 'disabled'}>
          ${cover(b)}
          <span class="book-meta"><b>${esc(b.title)}</b>
          <span>${esc(b.authors.join(', '))}</span>
          <span class="meta">${esc([b.publisher, b.year].filter(Boolean).join(', '))}${b.isbn13 ? '' : ' ISBN 없음'}</span></span>
        </button></li>`,
      )
      .join('')}</ul>`;
}

function cover(b: BookCandidate, cls = '') {
  return bookCover(b.thumbnail, esc, cls === 'big' ? 'xl' : 'sm', { ref: b });
}

const STATE_LABEL: Record<HoldingState, [string, string]> = {
  available: ['대출가능', 'ok'],
  onLoan: ['대출중', 'busy'],
  unavailable: ['대출불가', 'none'],
  notOwned: ['없음', 'none'],
  unknown: ['확인 못 함', 'none'],
};

type ActionMode = 'interloan' | 'reservation' | 'walkIn' | 'uiwang' | 'wish';

/** 이 결과에서 할 일과 고를 수 있는 도서관 */
function actionModel(a: Availability) {
  const adv = a.advice;
  let mode: ActionMode = 'wish';
  let selectable: string[] = [];
  if (adv.kind === 'interloan') {
    mode = 'interloan';
    selectable = adv.sourceLibraryIds;
  } else if (adv.kind === 'walkIn') mode = 'walkIn';
  else if (adv.kind === 'reserveAtPickup') {
    mode = 'reservation';
    selectable = [adv.pickupId];
  } else if (adv.kind === 'reserveOrWatch' && !adv.watchOnly) {
    mode = 'reservation';
    selectable = adv.reservableLibraryIds;
  } else if (adv.kind === 'uiwangOnly' || adv.kind === 'reserveOrWatch') mode = 'uiwang';
  // 고른 순서: 사용자가 누른 곳 > 내 도서관 순서 첫 곳
  const order = repo.settings().myLibraryIds;
  const sorted = [...selectable].sort((x, y) => (order.indexOf(x) + 1 || 99) - (order.indexOf(y) + 1 || 99));
  const selected = search.selectedLib && selectable.includes(search.selectedLib) ? search.selectedLib : (sorted[0] ?? null);
  return { mode, selectable, selected };
}

function holdingRow(h: LibraryHolding, pickupId: string, selectable: boolean, selected: boolean, tap: { kind: 'unmanned' | 'reserve' | 'ayReserve' } | null = null) {
  const l = lib(h.libraryId);
  const [label, cls] = STATE_LABEL[h.state];
  const st = l ? todayStatus(l, libInfo?.libs[l.id]) : null;
  const closed = st?.state === 'closed' ? `<span class="tag">${st.label === '임시 휴관' ? '휴관' : '오늘 휴관'}</span>` : '';
  const mine = h.libraryId === pickupId ? '<span class="tag accent">받는 곳</span>' : '';
  const count = h.copies ? (h.state === 'available' ? `${h.availableCopies}/${h.copies}권` : `${h.copies}권`) : '';
  const sub =
    h.state === 'onLoan' && h.earliestDue
      ? `반납예정 ${md(h.earliestDue)}${h.earliestDue < today() ? ' 연체' : ''}${h.waiting !== undefined ? ` · 예약 ${h.waiting}명` : ''}`
      : selected
        ? callLabel(h.items)
        : '';
  const inner = `<span class="lib-name">${esc(libName(h.libraryId))}${closed}${mine}</span>
      <span class="lib-state ${cls}"><i class="dot ${cls}"></i>${label}${count ? ` <span class="num">${count}</span>` : ''}</span>
      ${sub ? `<span class="lib-sub">${sub}</span>` : ''}`;
  if (tap?.kind === 'ayReserve') {
    // 안양 대출중: 줄 전체가 버튼 → 앱 안 대출예약 시트 (web/src/anyang-reserve-ui.ts)
    return `<li><button class="lib-row tap" data-ay="reserve" data-lib="${esc(h.libraryId)}" aria-label="${esc(libName(h.libraryId))} ${label}, 대출예약 신청">${inner}<span class="tap-go">예약 ${icon('arrow')}</span></button></li>`;
  }
  if (tap) {
    // 의왕 무인예약·예약: 줄 전체가 버튼 (도서관 이름이 들어간 이름표)
    const what = tap.kind === 'unmanned' ? '무인예약대출 신청' : '예약 신청';
    return `<li><button class="lib-row tap" data-uw="${tap.kind}" data-lib="${esc(h.libraryId)}" aria-label="${esc(libName(h.libraryId))} ${label}, ${what}">${inner}<span class="tap-go">${tap.kind === 'unmanned' ? '무인예약' : '예약'} ${icon('arrow')}</span></button></li>`;
  }
  if (!selectable) return `<li class="lib-row">${inner}</li>`;
  return `<li><button class="lib-row pick ${selected ? 'on' : ''}" role="radio" aria-checked="${selected}" data-select="${esc(h.libraryId)}">
      <span class="radio" aria-hidden="true">${selected ? icon('check') : ''}</span>${inner}</button></li>`;
}

/** 고른 도서관의 청구기호를 서가 라벨처럼 */
function callLabel(items: CopyRef[] | undefined): string {
  const c = items?.find((i) => i.state === 'available') ?? items?.[0];
  if (!c?.callNo) return '';
  return `<span class="spine" title="청구기호">${esc(c.callNo)}</span>`;
}

/** 이 책이 읽을 목록(안 읽음)에 있으면 그 항목 */
function readingItemFor(book: { title: string; isbn13: string | null; authors?: string[] }): ReadingItem | null {
  const items = repo.readingList().filter((i) => !i.done);
  return (
    items.find((i) => book.isbn13 && (i.isbn13 === book.isbn13 || i.alternates?.includes(book.isbn13))) ??
    items.find((i) => sameTitle(i.title, book.title) && compareAuthors(i.authors, book.authors) !== false) ??
    null
  );
}

function availabilityHtml(book: BookCandidate, a: Availability) {
  const s = repo.settings();
  const pickupId = a.pickupId;
  const city = (id: string) => lib(id)?.city ?? (id.startsWith('unlisted:') ? null : 'anyang');
  const owned = (h: LibraryHolding) => h.state !== 'notOwned';
  const mineOnly = s.onlyMyLibraries && !search.showAll;
  const { mode, selectable, selected } = actionModel(a);
  const anyangRows = sortByMyLibraries(
    a.holdings.filter((h) => city(h.libraryId) !== 'uiwang' && (search.showAll || owned(h) || s.myLibraryIds.includes(h.libraryId))),
    s.myLibraryIds,
    mineOnly,
  );
  const uiwangRows = a.uiwangChecked
    ? sortByMyLibraries(a.holdings.filter((h) => city(h.libraryId) === 'uiwang' && (search.showAll || owned(h))), s.myLibraryIds, false)
    : [];
  const hidden = a.holdings.filter((h) => city(h.libraryId) !== 'uiwang').length - anyangRows.length;
  const pub = [book.publisher, book.year].filter(Boolean).join(', ');
  // 대출 규칙: 읽을 목록 책은 예약을 보이지 않는다. 의왕 내손·글로벌 대출가능 = 무인예약, 의왕·안양 대출중 = 예약 (앱에서만)
  const reading = readingItemFor(book);
  const rule = loanRule({ holdings: a.holdings, reading: !!reading, needBy: reading?.needBy ?? null, today: today(), pickupId });
  const row = (h: LibraryHolding) =>
    nativeUi() && h.state === 'onLoan' && rule.anyangReserve.includes(h.libraryId)
      ? holdingRow(h, pickupId, false, false, { kind: 'ayReserve' })
      : holdingRow(h, pickupId, selectable.includes(h.libraryId), h.libraryId === selected);
  const uwRow = (h: LibraryHolding) => {
    const tap = !nativeUi() ? null : rule.unmanned.includes(h.libraryId) ? ({ kind: 'unmanned' } as const) : h.state === 'onLoan' && rule.reserve.includes(h.libraryId) ? ({ kind: 'reserve' } as const) : null;
    return holdingRow(h, pickupId, false, false, tap);
  };
  return `
    <section class="book-head">
      ${cover(book, 'big')}
      <div class="grow"><h2>${esc(book.title)}</h2>
        <p>${esc(book.authors.join(', '))}</p>
        ${pub ? `<p class="meta">${esc(pub)}</p>` : ''}
        <p class="meta num">ISBN ${esc(book.isbn13 ?? a.isbn13)}${isOtherEdition(a) ? ' <span class="tag">다른 판</span>' : ''}</p>
        <button class="link inline" data-act="book-info">책 소개 보기</button></div>
    </section>
    <p class="summary">${esc(summaryLine(a))}</p>
    ${reading && (rule.deadline === 'tight' || rule.deadline === 'late') ? `<p class="warn-line">수업 ${md(reading.needBy!)}까지 늦어질 수 있어요${rule.alternatives.length ? ` · ${esc(rule.alternatives.join(' / '))}` : ''}</p>` : ''}
    ${allOnLoanKongi(a)}
    <section class="group">
      <div class="group-head"><h3>안양</h3><span class="row"><a class="link" href="${esc(a.links.anyangSearch)}" target="_blank" rel="noopener">소장정보 ${siteIcon()}</a>
        <button class="link" data-act="toggle-all">${search.showAll ? '내 도서관만' : '모두 보기'}</button></span></div>
      ${selectable.length > 1 && !(mode === 'reservation' && nativeUi() && rule.anyangReserve.length) ? `<p class="hint">${mode === 'reservation' ? '예약할' : '빌려 올'} 도서관을 눌러 고르세요</p>` : ''}
      ${nativeUi() && rule.anyangReserve.length ? '<p class="hint">대출중인 도서관을 누르면 앱에서 바로 대출예약해요</p>' : ''}
      <ul class="lib-list" ${selectable.length ? 'role="radiogroup" aria-label="책을 가져올 도서관"' : ''}>${anyangRows.map(row).join('') || '<li class="lib-row empty">내 도서관에 소장 정보가 없어요</li>'}</ul>
      ${hidden > 0 ? `<p class="meta">${mineOnly ? '내 도서관이 아니거나 ' : ''}소장하지 않은 ${hidden}곳은 숨겼어요</p>` : ''}
    </section>
    ${
      a.uiwangChecked
        ? `<section class="group"><div class="group-head"><h3>의왕</h3>${a.links.uiwangSearch ? `<a class="link" href="${esc(a.links.uiwangSearch)}" target="_blank" rel="noopener">홈페이지 ${siteIcon()}</a>` : ''}</div>
            <ul class="lib-list">${uiwangRows.map(uwRow).join('') || '<li class="lib-row empty">의왕 도서관에도 없어요</li>'}</ul>
            <p class="meta">${rule.unmanned.length && nativeUi() ? '내손·글로벌은 무인예약대출로 바로 신청할 수 있어요' : '의왕 책은 안양 상호대차로 못 받아요. 직접 가거나 책바다(유료)로 신청해요.'}</p></section>`
        : ''
    }
    ${
      a.holdings.some((h) => h.state === 'onLoan' && h.earliestDue)
        ? '<p class="due-note">반납예정일은 예정이라 늦어지거나 빨라질 수 있어요. 먼저 예약한 사람이 있으면 그 사람에게 먼저 가요.</p>'
        : ''
    }
    <section class="group">
      <label class="field inline"><span>받는 곳</span>${pickupSelect('pickup', pickupId)}</label>
      ${a.pickupDecision.warnings.map((w) => `<p class="meta">${esc(w)}</p>`).join('')}
      <div class="row wrap">
        ${a.holdings.some((h) => h.state === 'available') ? `<button class="link" data-act="walk-in">${icon('pin')} 직접 빌리러 가기</button>` : ''}
        <button class="link" data-act="add-reading">${icon('plus')} 읽을 목록에 넣기</button>
        ${book.isbn13 && !anyangAvailable(a) ? (reading ? '<span class="meta">읽을 목록 책이라 반납되면 자동으로 다시 확인해요</span>' : `<button class="link" data-act="watch">${repo.watch().some((w) => w.isbn13 === book.isbn13 && !w.notifiedAt) ? '반납되면 알려 드려요' : '반납되면 알려줘'}</button>`) : ''}
        <button class="link" data-act="share-book">가족에게 보내기</button>
      </div>
    </section>
    <ul class="caveats">${a.caveats.map((c) => `<li>${esc(c)}</li>`).join('')}<li>${esc(new Date(a.checkedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }))} 확인</li></ul>`;
}

/** 결과 한 줄 요약 (긴 안내 문장 대신) */
function allOnLoanKongi(a: Availability): string {
  const owned = a.holdings.filter((h) => h.state !== 'notOwned' && h.state !== 'unknown');
  if (!owned.length || owned.some((h) => h.state === 'available')) return '';
  const due = owned.map((h) => h.earliestDue).filter((d): d is string => !!d && d >= today()).sort()[0];
  return due ? kongi('sleepy', `조금만 기다려요, ${md(due)}쯤 돌아와요`) : '';
}

function summaryLine(a: Availability): string {
  const adv = a.advice;
  if (adv.kind === 'interloan') return `안양 ${adv.sourceLibraryIds.length}곳에 대출가능해요. 고른 도서관 책을 ${libName(a.pickupId)}에서 받아요 (보통 3~5일).`;
  return adv.message;
}

/** 하단 고정 버튼 (탭바 위). 책 결과 화면에서만 */
/** 무인예약대출로 빌릴 수 있는 의왕 도서관 (읽을 목록 여부와 상관없이 같은 규칙) */
function unmannedFor(a: Availability): string | null {
  const reading = search.chosen ? readingItemFor(search.chosen) : null;
  return loanRule({ holdings: a.holdings, reading: !!reading, needBy: reading?.needBy ?? null, today: today(), pickupId: a.pickupId }).unmanned[0] ?? null;
}

function renderActionBar() {
  const bar = $('#action');
  const a = search.availability;
  if (currentTab() !== 'search' || !a || !search.chosen || search.loading) {
    bar.hidden = true;
    bar.innerHTML = '';
    return;
  }
  const { mode, selected } = actionModel(a);
  const pickup = a.pickupId;
  let main = '';
  let sub = quotaLine();
  if (mode === 'interloan' && selected) {
    main = `<button class="btn primary wide" data-act="apply" data-kind="interloan">${esc(libName(selected))} 책 ${icon('arrow')} ${esc(ro(shortName(pickup)))} 신청</button>`;
  } else if (mode === 'reservation' && selected && search.chosen && readingItemFor(search.chosen)) {
    // 읽을 목록 책은 예약하지 않고, 반납되면 다시 확인해서 상호대차로 받는다
    main = `<a class="btn wide" href="#reading">읽을 목록에서 기다려요</a>`;
    sub = '예약 대신 반납예정일 뒤에 다시 확인해서 상호대차를 신청해요';
  } else if (mode === 'reservation' && selected) {
    main = `<button class="btn primary wide" data-act="apply" data-kind="reservation">${esc(libName(selected))}에 예약</button>`;
    sub = `대출중이라 예약해요 · ${sub}`;
  } else if (mode === 'walkIn') {
    main = `<button class="btn primary wide" data-act="walk-in-bar">${esc(shortName(pickup))}에 있어요, 가서 빌리기</button>`;
    sub = '받는 곳에 대출가능한 책이 있어 상호대차가 필요 없어요';
  } else if (mode === 'uiwang' && nativeUi() && unmannedFor(a)) {
    // 대출 규칙 A: 의왕 내손·글로벌에 비치중이면 무인예약대출이 먼저
    const id = unmannedFor(a)!;
    main = `<button class="btn primary wide" data-act="uw-bar" data-lib="${esc(id)}">무인예약대출 신청 · ${esc(UNMANNED[unmannedByLibrary(id) ?? '']?.short ?? libName(id))} 기기</button>`;
    sub = '안양엔 대출가능한 곳이 없어요. 의왕 무인예약대출로 빌려요';
  } else if (mode === 'uiwang') {
    main = `<a class="btn wide" href="${esc(a.links.chaekbada)}" target="_blank" rel="noopener">책바다로 신청 (국립중앙도서관)</a>`;
    sub = '안양에서 바로 빌릴 수 있는 곳이 없어요';
  } else {
    main = `<a class="btn wide" href="${esc(a.links.wishBook)}" target="_blank" rel="noopener">희망도서 신청 안내</a>`;
    sub = '빌릴 수 있는 곳이 없어요';
  }
  bar.hidden = false;
  const change = mode === 'interloan' ? ' <button class="link inline" data-act="change-pickup">받는 곳 바꾸기</button>' : '';
  const source = a.holdings.find((h) => h.libraryId === selected);
  let choice = '';
  if (source) {
    const [label, tone] = STATE_LABEL[source.state];
    choice = `<div class="action-choice" aria-live="polite"><b>${esc(libName(source.libraryId))}</b>
      <span class="lib-state ${tone}"><i class="dot ${tone}"></i>${label}</span>${change}</div>`;
  }
  bar.innerHTML = `${choice}<p class="action-sub">${sub}${choice ? '' : change}</p>${main}`;
  // 큰 글씨에선 하단 바가 높아진다 → 본문 아래 여백을 실제 높이에 맞춤
  requestAnimationFrame(() => document.documentElement.style.setProperty('--action-h', `${bar.offsetHeight}px`));
  bar.querySelector<HTMLElement>('[data-act="change-pickup"]')?.addEventListener('click', () => {
    const sel = document.querySelector<HTMLSelectElement>('select[name="pickup"]');
    sel?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    sel?.focus();
  });
  bar.querySelector<HTMLElement>('[data-act="walk-in-bar"]')?.addEventListener('click', () => openWalkIn(search.chosen, a.holdings, pickup));
  bar.querySelector<HTMLElement>('[data-act="uw-bar"]')?.addEventListener('click', (e) => uwSheet('unmanned', (e.currentTarget as HTMLElement).dataset.lib!));
  bar.querySelector<HTMLElement>('[data-act="apply"]')?.addEventListener('click', (e) => {
    const kind = (e.currentTarget as HTMLElement).dataset.kind as 'interloan' | 'reservation';
    if (nativeUi() && kind === 'reservation') ayReserve(selected!);
    else if (nativeUi()) openConfirm(kind, selected!);
    else openOnSite(kind);
  });
}

/** 웹: 홈페이지 검색 화면을 열고, 신청했으면 기록 */
function openOnSite(kind: 'interloan' | 'reservation') {
  const a = search.availability!;
  if (isNative()) void openLibrarySite(a.links.anyangSearch);
  else window.open(a.links.anyangSearch, '_blank', 'noopener');
  openSheet(`<h2>홈페이지에서 신청했나요?</h2>
    <p class="note">웹에서는 안양시 도서관 홈페이지를 열어 드려요. 로그인하고 ${kind === 'interloan' ? '상호대차' : '예약'} 버튼을 누른 뒤 여기서 기록해 두면 남은 권수를 챙겨 드려요. 앱(APK)에서는 앱 안에서 바로 신청돼요.</p>
    <div class="sheet-actions"><button class="btn" data-sheet="close">아직</button><button class="btn primary" data-sheet="record">신청함으로 기록</button></div>`, { center: true });
  $('[data-sheet="record"]', $('#sheet')).onclick = () => {
    closeSheet();
    recordFromAvailability(kind);
  };
}

function bindAvailability(view: HTMLElement) {
  const a = search.availability;
  if (!a) return;
  view.querySelector<HTMLElement>('[data-act="book-info"]')?.addEventListener('click', () => void openBookInfo(search.chosen!, bookInfoCtx(false), a));
  const t = view.querySelector<HTMLElement>('[data-act="toggle-all"]');
  if (t)
    t.onclick = () => {
      search.showAll = !search.showAll;
      render();
    };
  const walk = view.querySelector<HTMLElement>('[data-act="walk-in"]');
  if (walk) walk.onclick = () => openWalkIn(search.chosen, a.holdings);
  view.querySelectorAll<HTMLElement>('[data-uw]').forEach((el) => {
    el.onclick = () => uwSheet(el.dataset.uw as 'unmanned' | 'reserve', el.dataset.lib!);
  });
  view.querySelectorAll<HTMLElement>('[data-ay]').forEach((el) => {
    el.onclick = () => ayReserve(el.dataset.lib!);
  });
  view.querySelectorAll<HTMLElement>('[data-select]').forEach((el) => {
    el.onclick = () => {
      search.selectedLib = el.dataset.select!;
      const y = window.scrollY;
      render();
      window.scrollTo(0, y);
    };
  });
  const sel = view.querySelector<HTMLSelectElement>('select[name="pickup"]');
  if (sel)
    sel.onchange = () => {
      search.pickupOverride = sel.value;
      void choose(search.chosen!);
    };
  const watch = view.querySelector<HTMLElement>('[data-act="watch"]');
  if (watch)
    watch.onclick = () => {
      const b = search.chosen!;
      const list = repo.watch().filter((w) => w.isbn13 !== b.isbn13 || !w.notifiedAt);
      if (list.some((w) => w.isbn13 === b.isbn13)) {
        repo.saveWatch(list.filter((w) => w.isbn13 !== b.isbn13));
        toast('알림을 껐어요');
      } else {
        repo.saveWatch([...list, { isbn13: b.isbn13!, title: b.title, addedAt: today() } satisfies WatchItem]);
        toast(isNative() ? '내 도서관에서 대출가능해지면 알려 드려요 (하루 두 번 확인)' : '알림은 안드로이드 앱에서 와요. 목록에는 넣어 뒀어요');
        if (isNative()) void askNotifications();
      }
      render();
    };
  const share = view.querySelector<HTMLElement>('[data-act="share-book"]');
  if (share)
    share.onclick = () => {
      const b = search.chosen!;
      const url = bookShareUrl(webBase(), b.isbn13, b.title);
      void shareText(`${b.title}\n${url}`, '책 보내기');
    };
  const add = view.querySelector<HTMLElement>('[data-act="add-reading"]');
  if (add) add.onclick = () => addToReading(search.chosen!);
}

function addToReading(b: BookCandidate): boolean {
  const items = repo.readingList();
  if (items.some((i) => i.isbn13 && i.isbn13 === b.isbn13)) return (toast('이미 읽을 목록에 있어요'), false);
  if (!b.title.trim()) return (toast('제목이 없는 책은 넣을 수 없어요'), false);
  items.push({ id: newId(), title: b.title.trim(), authors: b.authors, isbn13: b.isbn13, publisher: b.publisher, cover: b.thumbnail, week: null, order: nextOrder(items) });
  repo.saveReadingList(items);
  toast('읽을 목록에 넣었어요');
  return true;
}

// ---------- 책 정보 팝업 (web/src/bookinfo.ts) ----------
/** 내 서재 등 제목만 아는 줄: 누르면 책 정보 */
/** 내 서재 대출 줄에 이력이 아는 ISBN·저자를 더한다: 기록 탭·상세 화면과 읽음 체크가 같게 */
function loanBooks(acc: LibraryAccount) {
  const mine = repo.loanHistory().filter((e) => e.accountId === acc.id);
  return (l: NonNullable<LibraryAccount['status']>['loans'][number]) => {
    const e = mine.find((x) => x.title === l.title && x.loanDate === l.loanDate && (!x.regNo || !l.regNo || x.regNo === l.regNo));
    return e ? { ...l, isbn13: l.isbn13 ?? e.isbn13 ?? undefined, authors: l.authors ?? e.authors } : l;
  };
}
function bookTitleBtn(title: string, ref?: BookRowRef): string {
  return bookTitleButton({ ...ref, title }, esc, { cls: 'lib-name' });
}

const searchCandidates = async (q: string, src?: 'uiwang') => (await api.search(q, src)).candidates;

function bookInfoCtx(withFull: boolean): BookInfoCtx {
  return {
    esc,
    icon,
    libName,
    native: nativeUi(),
    today,
    myLibraryIds: () => repo.settings().myLibraryIds,
    openSheet,
    toast,
    search: searchCandidates,
    confirmed: (isbn) => repo.readingList().some((i) => i.confirmedIsbn === isbn),
    availability: (b) =>
      api.availability({ isbn: b.isbn13!, title: b.title, authors: b.authors, savedPickup: repo.settings().defaultPickupId, uiwang: hasUiwang() }),
    readingItemFor,
    closedTag: (id) => {
      const l = lib(id);
      const st = l ? todayStatus(l, libInfo?.libs[l.id]) : null;
      return st?.state === 'closed' ? `<span class="tag">${st.label === '임시 휴관' ? '휴관' : '오늘 휴관'}</span>` : '';
    },
    run: runBookAction,
    bookIntro: (isbn, title) => api.bookIntro(isbn, title),
    bookCover: (isbn, title, ref) => api.cover(isbn, title, ref),
    openSearch: (title) => {
      location.hash = '#search';
      void doSearch(title);
    },
    openFull: withFull
      ? (book, a) => {
          closeSheet();
          adoptBook(book, a, null);
          if (location.hash !== '#search') location.hash = '#search';
          render();
          window.scrollTo(0, 0);
        }
      : null,
  };
}

/** 신청 확인 화면들은 찾기 화면의 책 상태(search)를 읽는다 → 팝업에서 고른 책으로 맞춘다 */
function adoptBook(book: BookCandidate, a: Availability, libraryId: string | null) {
  Object.assign(search, { query: search.query || book.title, chosen: book, availability: a, selectedLib: libraryId, pickupOverride: null, showAll: false, loading: false, error: null });
}

/** 책 정보 버튼의 기본 동작. 신청은 늘 기존 확인 화면을 거친다 ('신청'을 눌러야 보냄) */
function runBookAction(act: BookAction, book: BookCandidate, a: Availability) {
  if (act.kind === 'addReading') {
    if (addToReading(book)) closeSheet();
    return;
  }
  // 직접 빌리러 가기: 대출가능한 도서관을 지금 열린 곳부터 (고른 도서관이 있으면 맨 위)
  if (act.kind === 'walkIn') return openWalkIn(book, a.holdings, act.libraryId ?? undefined);
  adoptBook(book, a, act.libraryId);
  if (currentTab() === 'search') render();
  if (act.kind === 'reservation' && nativeUi()) ayReserve(act.libraryId!);
  else if (act.kind === 'interloan' || act.kind === 'reservation') {
    if (nativeUi()) openConfirm(act.kind, act.libraryId!);
    else openOnSite(act.kind);
  } else uwSheet(act.kind === 'unmanned' ? 'unmanned' : 'reserve', act.libraryId!);
}

// 어느 화면·시트에서든 책 제목·표지(data-bi-*)를 누르면 책 정보 (book-row.ts)
bindBookTitleClicks((r) =>
  void openBookInfo({ title: r.title, authors: r.authors ?? [], isbn13: r.isbn13, publisher: r.publisher, thumbnail: r.cover, regNo: r.regNo } satisfies BookRef, bookInfoCtx(true)),
);

function recordFromAvailability(kind: RecordKind) {
  const a = search.availability!;
  const b = search.chosen!;
  const { selected } = actionModel(a);
  const records = repo.records();
  records.unshift({
    id: newId(),
    kind,
    title: b.title,
    isbn13: b.isbn13,
    libraryId: selected ?? a.pickupId,
    pickupId: kind === 'interloan' ? a.pickupId : null,
    status: 'requested',
    requestedAt: today(),
  });
  repo.saveRecords(records);
  toast(kind === 'interloan' ? '상호대차 신청을 기록했어요' : '예약을 기록했어요');
  location.hash = '#records';
}

// ---------- 신청 확인 화면 (APK) ----------
/** center: 짧은 확인·입력은 가운데 다이얼로그, 기본은 바텀시트(긴 목록·선택) */
function openSheet(html: string, opts: { center?: boolean } = {}) {
  const d = $<HTMLDialogElement>('#sheet');
  d.classList.toggle('center', !!opts.center);
  const previous = d.open && d.contains(document.activeElement) ? document.activeElement?.id : '';
  const scroll = d.querySelector('.sheet-body')?.scrollTop ?? 0;
  d.innerHTML = `<div class="sheet-body">${html}</div>`;
  const title = $('h2', d);
  title.id = 'sheet-title';
  title.tabIndex = -1;
  title.autofocus = true;
  d.setAttribute('aria-labelledby', title.id);
  d.querySelectorAll<HTMLElement>('[data-sheet="close"]').forEach((b) => (b.onclick = closeSheet));
  if (!d.open) {
    // 배경을 막고, 가운데 다이얼로그면 첫 입력칸으로. 닫으면 연 버튼으로 포커스를 돌려준다.
    showDialog(d);
  } else {
    // 계정 변경으로 시트를 다시 그려도 조작하던 곳을 유지한다.
    const control = previous && d.querySelector<HTMLElement>(`#${CSS.escape(previous)}`);
    if (control) $('.sheet-body', d).scrollTop = scroll;
    (control || title).focus({ preventScroll: true });
  }
}
function closeSheet() {
  const d = $<HTMLDialogElement>('#sheet');
  if (d.open) d.close();
}

interface ConfirmState {
  kind: 'interloan' | 'reservation';
  libraryId: string;
  accountId: string | null;
  busy: boolean;
  plan: ApplyPlan | null;
  result: { ok: boolean; message: string; test: boolean } | null;
  error: string | null;
  popupUrl: string | null;
  expired: boolean;
  /** 미리 읽어 둔 신청 화면 (가족회원 보기·보낼 값 미리보기용) */
  prep: ApplyPlan | null;
  prepAt: number;
  preparing: boolean;
  /** 누구 이름으로 (가족회원 보기 값). null 이면 화면 기본값 */
  member: string | null;
  /** 앱이 받을 도서관을 못 채움 → 신청을 누르면 홈페이지 신청 화면을 앱 안에서 연다 */
  fallback: string | null;
}
let confirmState: ConfirmState | null = null;
const anyangAccounts = () => accounts().filter((x) => siteOf(x) === 'anyang');

function openConfirm(kind: 'interloan' | 'reservation', libraryId: string) {
  confirmState = {
    kind,
    libraryId,
    // 안양 책은 안양 계정으로만. 지금 고른 계정이 의왕이면 안양 계정으로 바꿔 연다 (의왕 계정으로 열면 늘 '로그인 풀림'이 됐다)
    accountId: (anyangAccounts().find((x) => x.id === activeAccount()?.id) ?? anyangAccounts()[0])?.id ?? null,
    busy: false,
    plan: null,
    result: null,
    error: null,
    popupUrl: null,
    expired: false,
    prep: null,
    prepAt: 0,
    preparing: false,
    member: null,
    fallback: null,
  };
  renderConfirm();
  void prefetchApply();
}

/** 확인 화면을 열 때 신청 화면을 한 번 읽어 둔다 (신청 아님): 가족회원 보기, 받을 도서관을 맞출 수 있는지 */
async function prefetchApply() {
  const c = confirmState;
  if (!c || c.kind !== 'interloan' || !isNative() || c.preparing) return;
  const acc = accounts().find((x) => x.id === c.accountId);
  const copy = pickCopy(c.kind, c.libraryId);
  // 로그인이 풀려 있어도 저장된 정보로 다시 로그인해 보고, 사람이 손대야 하는 계정만 단추를 기다린다
  if (!acc || !copy || (acc.sessionState === 'expired' && !accountsToRevive([acc]).length)) return;
  c.preparing = true;
  try {
    const prep = await withSession(acc, () => prepareApply(acc, c.kind, copy, libName(search.availability!.pickupId)));
    if (acc.sessionState === 'expired') repo.updateAccount(acc.id, { sessionState: 'ok', loginProblem: null });
    if (confirmState !== c) return;
    if (prep.ok) {
      c.prep = prep.plan;
      c.prepAt = Date.now();
      // 자동 신청의 '누구 이름으로' 보기로 쓰려고 이 폰에만 기억
      if (prep.plan.member) repo.saveMemberOptions(acc.id, prep.plan.member.options);
      c.member = prep.plan.member?.options.find((o) => o.selected)?.value ?? prep.plan.member?.options[0]?.value ?? null;
    } else if (prep.fallback) {
      c.fallback = prep.reason;
      c.popupUrl = prep.popupUrl ?? interloanPopupUrl(copy.bookKey, copy.regNo);
    } else c.error = prep.reason;
  } catch (e) {
    if (e instanceof SessionExpired) markExpired(acc.id, e);
    if (e instanceof SessionExpired && confirmState === c) {
      c.expired = true;
      c.error = `다시 로그인해 주세요 (${e.autoLoginFailed ?? '로그인이 풀렸어요'})`;
    }
  }
  c.preparing = false;
  if (confirmState === c && $('#sheet').hasAttribute('open')) renderConfirm();
}

/** 보낼 값 보기 (회원 정보 칸은 가림) */
function planFieldsHtml(plan: ApplyPlan, member: string | null): string {
  const fields = { ...plan.fields, ...(plan.member && member ? { [plan.member.field]: member } : {}) };
  return `<p class="num small">${esc(plan.method)} ${esc(plan.url)}</p>
    <ul>${Object.entries(fields)
      .map(([k, v]) => `<li><span class="num">${esc(k)}</span> = <span class="num">${esc(maskValue(k, v))}</span></li>`)
      .join('')}</ul>${plan.notes.map((n) => `<p class="meta">${esc(n)}</p>`).join('')}`;
}

/** 책 이력에 신청 한 줄 */
function recordApplied(items: AppliedBook[]) {
  const at = new Date().toISOString();
  repo.addBookEvents(items.map((i) => ({ key: titleOf(i.title), title: i.title, at, kind: 'apply' as const, text: `${{ interloan: '상호대차', reservation: '예약', unmanned: '무인예약' }[i.kind]} 신청 · ${i.who}${i.to ? ` · ${i.to}` : ''}${i.arrival ? ` · ${i.arrival}` : ''}` })));
}

/** 앱에서 바로 보낸 신청이 성공했을 때: 폰 알림 + 알림함 + 책 이력 (주간 자동·다시 확인 신청과 같은 모양) */
function notifyApplied(items: AppliedBook[]) {
  const n = appliedNotice(items, today(), new Date().toISOString().slice(0, 16));
  if (!n) return;
  const { fresh, sent } = dedupe([n], repo.noticeSent());
  repo.saveNoticeSent(sent);
  repo.addNotices(fresh.map((x) => ({ ...x, read: true })));
  recordApplied(items);
  if (isNative()) for (const x of fresh) void Background.postNotice(noticePayload(x)).catch(() => {});
}

// ---------- 안양 대출예약 (APK) ----------
// 안양 '대출중' 줄(읽을 목록 책 아님)·하단 예약 버튼·책 정보 '대출예약' → 의왕 예약과 같은 모양의 시트 (web/src/anyang-reserve-ui.ts)
function ayDeps(): AyReserveDeps {
  return {
    esc,
    md,
    libName,
    today,
    rules: config.rules,
    accounts: () => accounts().filter((x) => siteOf(x) === 'anyang'),
    activeId: () => activeAccount()?.id ?? null,
    avatar,
    openSheet,
    closeSheet,
    sheetOpen: () => $('#sheet').hasAttribute('open'),
    applyLog: () => repo.applyLog().filter((e) => !e.test),
    addApplyLog: (e) => {
      repo.addApplyLog(e);
      if (e.unsure) holdUnsure(repo, e);
    },
    notifyApplied,
    refreshAccount: (id) => void refreshAccount(id, true),
    setSessionState: (id, s, e) => (s === 'expired' && e ? markExpired(id, e) : void repo.updateAccount(id, { sessionState: s })),
    send: sendAnyangReserve,
    openSite: (acc, url) => void openInApp(acc, url).catch((e) => toast(`화면을 열지 못했어요: ${(e as Error).message}`)),
    addAccount: () => {
      const lib = lastAyLib;
      addLibraryAccount('anyang', () => {
        if (!lib) return;
        location.hash = '#search';
        ayReserve(lib);
      });
    },
    isSessionExpired: (e): e is SessionExpired => e instanceof SessionExpired,
    newId,
  };
}
let lastAyLib: string | null = null;
function ayReserve(libraryId: string) {
  const book = search.chosen;
  const a = search.availability;
  if (!book || !a || !libraryId) return;
  lastAyLib = libraryId;
  openAnyangReserve(book, a, libraryId, ayDeps());
}

// ---------- 의왕 무인예약대출·도서예약 (APK) ----------
// 의왕 내손·글로벌의 '대출가능' 칩 → 무인예약대출 확인 화면, 의왕 '대출중' 칩(읽을 목록 책 아님) → 도서예약 확인 화면.
// '신청'을 한 번 누르면: 권별 표 읽기 → 신청 화면 읽기 → 보내기 (library.ts). 못 하면 이유와 함께 홈페이지 화면(앱 안, 로그인 유지)으로.
interface UwState {
  kind: 'unmanned' | 'reserve';
  libraryId: string;
  accountId: string | null;
  busy: boolean;
  result: { ok: boolean; message: string; popupUrl: string | null; /** 보냈는데 됐는지 모름 */ unsure?: boolean } | null;
}
let uwState: UwState | null = null;
const uwAccounts = () => accounts().filter((a) => siteOf(a) === 'uiwang');
const uwShort = (id: string) => libName(id).replace(/^의왕\s*/, '');

function uwSheet(kind: UwState['kind'], libraryId: string) {
  const act = activeAccount();
  uwState = { kind, libraryId, accountId: act && siteOf(act) === 'uiwang' ? act.id : (uwAccounts()[0]?.id ?? null), busy: false, result: null };
  renderUwSheet();
}

function renderUwSheet() {
  const st = uwState;
  const book = search.chosen;
  const a = search.availability;
  if (!st || !book || !a) return;
  const name = uwShort(st.libraryId);
  const code = st.kind === 'unmanned' ? unmannedByLibrary(st.libraryId) : manageCodeOf(st.libraryId);
  const m = code ? UNMANNED[code] : undefined;
  const accs = uwAccounts();
  const kindWord = st.kind === 'unmanned' ? '무인예약대출' : '도서예약';
  if (!accs.length) {
    openSheet(`<div class="sheet-head">${mascot('read', 64)}<div><p class="sheet-kicker">${esc(name)} · ${kindWord}</p><h2>의왕 계정이 필요해요</h2></div></div>
      <p class="note">${kindWord}은 의왕시 도서관 회원으로 신청해요. 의왕 계정을 추가하고 로그인하면 이 화면으로 돌아와요.</p>
      <p class="meta">안양 회원증만 있으면 의왕 도서관에서 책이음 회원 등록을 한 번 해야 빌릴 수 있어요</p>
      <div class="sheet-actions"><button class="btn" data-sheet="close">닫기</button><button class="btn primary" data-uw-act="add">의왕 계정 추가</button></div>`, { center: true });
    $('#sheet').querySelector<HTMLElement>('[data-uw-act="add"]')!.onclick = () => {
      closeSheet();
      const { kind, libraryId } = st;
      addLibraryAccount('uiwang', () => {
        location.hash = '#search';
        uwSheet(kind, libraryId);
      });
    };
    return;
  }
  const acc = accs.find((x) => x.id === st.accountId) ?? accs[0]!;
  st.accountId = acc.id;
  const h = a.holdings.find((x) => x.libraryId === st.libraryId);
  if (st.result) {
    const r = st.result;
    const load = unmannedLoadDay(new Date(), st.libraryId, libInfo?.libs[st.libraryId]);
    const guide =
      st.kind === 'unmanned'
        ? `${md(load)} 17시에 기기에 넣으면 알림톡이 와요. ${m?.machine ?? '기기'}에서 회원증을 대고 비밀번호 4자리를 넣어 빌려요. ${md(unmannedPickupUntil(load))} 17시까지 보관해요`
        : '책이 돌아와 도착 문자가 오면 3일(개관일) 안에 빌려요';
    openSheet(`<div class="sheet-head">${mascot(r.ok ? 'happy' : 'sleepy', 64)}<div><p class="sheet-kicker">${esc(acc.nickname)} · ${esc(name)}</p><h2>${r.ok ? `${kindWord} 신청됐어요` : r.unsure ? `${kindWord} 결과를 확인하지 못했어요` : `${kindWord}이 안 됐어요`}</h2></div></div>
      <p><b>${esc(book.title)}</b></p>
      <p class="${r.ok ? 'note' : 'warn-line'}">${esc(r.message)}</p>
      ${r.ok ? `<p class="note">${esc(guide)}</p><p class="meta">내 서재의 ${esc(acc.nickname)} 계정에서 진행 상황을 볼 수 있어요</p>` : r.unsure ? '' : '<p class="meta">홈페이지 화면을 앱 안에서 열면 로그인한 채로 직접 할 수 있어요</p>'}
      <div class="sheet-actions">${r.ok || r.unsure ? '' : '<button class="btn" data-uw-act="site">홈페이지에서 하기</button>'}<button class="btn primary" data-sheet="close">확인</button></div>`, { center: true });
    $('#sheet').querySelector<HTMLElement>('[data-uw-act="site"]')?.addEventListener('click', () => {
      closeSheet();
      void openInApp(acc, r.popupUrl ?? a.links.uiwangSearch ?? UW_PAGES.search).catch((e) => toast(`화면을 열지 못했어요: ${(e as Error).message}`));
    });
    return;
  }
  const q = acc.status;
  // 의왕 규정(config/rules.json uiwang): 무인예약 1인 3권, 예약 1인 2권, 도서관마다 대출 5권
  const uq = q ? accountQuota(q, today(), UIWANG_RULES) : null;
  const full = st.kind === 'unmanned' && uq ? libraryFull(uq, name) : null;
  const block =
    (st.kind === 'unmanned'
      ? uq && uq.activeUnmanned >= UNMANNED_RULES.max ? `무인예약은 1인 ${UNMANNED_RULES.max}권까지예요 (지금 ${uq.activeUnmanned}권)` : full
      : uq && uq.activeReservations >= UW_RESERVE_RULES.max ? `예약은 1인 ${UW_RESERVE_RULES.max}권까지예요 (지금 ${uq.activeReservations}권)` : null) ?? null;
  const suspended = q?.suspendedUntil && q.suspendedUntil >= today() ? '대출 정지 중이에요' : null;
  const load = unmannedLoadDay(new Date(), st.libraryId, libInfo?.libs[st.libraryId]);
  const rows =
    st.kind === 'unmanned'
      ? `<dl class="confirm">
          <div><dt>찾는 곳</dt><dd>${esc(m?.machine ?? name)}</dd></div>
          <div><dt>보관</dt><dd>${md(load)} 17시에 기기에 넣고 ${md(unmannedPickupUntil(load))} 17시까지</dd></div>
          <div><dt>빌리는 법</dt><dd>알림톡이 오면 기기에 회원증을 대고 비밀번호 4자리</dd></div>
        </dl>
        <p class="meta">1인 ${UNMANNED_RULES.max}권 · 대출 ${UNMANNED_RULES.loanDays}일 · 기기에 넣기 전엔 취소할 수 있어요 · ${UNMANNED_RULES.noShowBan}</p>`
      : `<dl class="confirm">
          <div><dt>도서관</dt><dd>${esc(libName(st.libraryId))}</dd></div>
          ${h?.earliestDue ? `<div><dt>반납예정</dt><dd>${md(h.earliestDue)}${h.waiting !== undefined ? ` · 먼저 예약 ${h.waiting}명` : ''}</dd></div>` : ''}
        </dl>
        <p class="meta">1인 ${UW_RESERVE_RULES.max}권 · 한 권에 ${UW_RESERVE_RULES.perBook}명까지 · 도착 문자를 받고 ${UW_RESERVE_RULES.keepOpenDays}일(개관일) 안에 안 빌리면 취소되고, 안 찾아가면 14일 동안 예약을 못 해요</p>`;
  const label = st.kind === 'unmanned' ? `무인예약대출 신청 · ${m?.short ?? name} 기기` : `예약 신청 · ${name}`;
  openSheet(`<div class="sheet-head">${mascot('read', 64)}<div><p class="sheet-kicker">의왕 ${esc(name)}</p><h2>${kindWord} 신청</h2></div></div>
    <p>${bookLine(book, esc)}</p>
    ${accs.length > 1 ? `<div class="chips acc-chips" role="radiogroup" aria-label="의왕 도서관 계정, 누구 계정으로">${accs.map((x) => `<button class="chip ${x.id === acc.id ? 'on' : ''}" role="radio" aria-checked="${x.id === acc.id}" data-uw-acc="${x.id}">${avatar(x.id,x.nickname)}<small class="chip-note">${siteName(x)}</small> ${esc(x.nickname)}</button>`).join('')}</div>` : `<p class="meta">계정 ${avatar(acc.id,acc.nickname)}${siteName(acc)} · ${esc(acc.nickname)}${acc.sessionState === 'expired' ? ' · 로그인이 풀려 있어 신청할 때 다시 로그인해요' : ''}</p>`}
    ${rows}
    ${block || suspended ? `<p class="warn-line">${esc((block ?? suspended)!)}</p>` : ''}
    <div class="sheet-actions"><button class="btn" data-sheet="close">닫기</button><button class="btn primary" data-uw-act="send" ${st.busy || block || suspended ? 'disabled' : ''}>${st.busy ? '신청하는 중' : esc(label)}</button></div>`);
  const sheet = $('#sheet');
  sheet.querySelectorAll<HTMLElement>('[data-uw-acc]').forEach((b) => {
    b.onclick = () => {
      st.accountId = b.dataset.uwAcc!;
      renderUwSheet();
    };
  });
  sheet.querySelector<HTMLElement>('[data-uw-act="send"]')!.onclick = () => void sendUw();
}

async function sendUw() {
  const st = uwState;
  const book = search.chosen;
  const a = search.availability;
  const acc = accounts().find((x) => x.id === st?.accountId);
  if (!st || !book || !a || !acc || st.busy) return;
  st.busy = true;
  renderUwSheet();
  const name = uwShort(st.libraryId);
  const code = st.kind === 'unmanned' ? unmannedByLibrary(st.libraryId) : manageCodeOf(st.libraryId);
  let popupUrl: string | null = null;
  try {
    if (!code) throw new Error('이 도서관 코드를 몰라요');
    const h = a.holdings.find((x) => x.libraryId === st.libraryId);
    const ref = h?.uw ?? (await withSession(acc, () => findUwRef(acc, book, st.libraryId)));
    if (!ref) throw new Error('의왕 소장 정보를 다시 찾지 못했어요');
    const prep = await withSession(acc, () => (st.kind === 'unmanned' ? prepareUnmanned(acc, ref, code) : prepareUwReserve(acc, ref, code)));
    if (!prep.ok) {
      st.result = { ok: false, message: prep.reason, popupUrl: prep.popupUrl ?? null };
    } else {
      const plan: UwPlan = prep.plan;
      popupUrl = plan.popupUrl;
      // 준비 단계에서 로그인을 확인했다. 신청은 한 번만 보낸다 (다시 로그인해서 또 보내지 않는다)
      const r = await sendUwPlan(acc, plan);
      if (r.loginRequired) throw new SessionExpired();
      // 됐는지 모름: 또 누르기 전에 내 서재에서 볼 수 있게 새로 읽는다
      if (r.unclear) {
        holdUnsure(repo, book);
        void refreshAccount(acc.id, true);
      }
      st.result = { ok: r.ok, message: r.message, popupUrl, unsure: r.unclear };
    }
    repo.updateAccount(acc.id, { sessionState: 'ok' });
  } catch (e) {
    const msg = e instanceof SessionExpired ? `로그인이 안 됐어요 (${e.autoLoginFailed ?? '로그인이 풀렸어요'})` : (e as Error).message;
    if (e instanceof SessionExpired) markExpired(acc.id, e);
    st.result = { ok: false, message: msg, popupUrl };
  }
  const kind = st.kind === 'unmanned' ? 'unmanned' : 'reservation';
  const m = code ? UNMANNED[code] : undefined;
  repo.addApplyLog({
    id: newId(),
    accountId: acc.id,
    accountName: acc.nickname,
    title: book.title,
    isbn13: book.isbn13,
    at: new Date().toISOString(),
    ok: st.result!.ok,
    kind,
    libraryName: libName(st.libraryId),
    pickupName: st.kind === 'unmanned' ? (m?.machine ?? null) : null,
    message: st.result!.message,
    test: false,
    ...(st.result!.unsure && { unsure: true }),
  });
  if (st.result!.ok) {
    const load = unmannedLoadDay(new Date(), st.libraryId, libInfo?.libs[st.libraryId]);
    notifyApplied([{ title: book.title, who: acc.nickname, from: null, to: st.kind === 'unmanned' ? `${m?.short ?? name} 무인예약 기기` : `의왕 ${name}`, arrival: st.kind === 'unmanned' ? `${md(load)} 17시부터 ${md(unmannedPickupUntil(load))} 17시까지` : null, kind }]);
    void refreshAccount(acc.id, true);
  }
  st.busy = false;
  if ($('#sheet').hasAttribute('open') && uwState === st) renderUwSheet();
}

function pickCopy(kind: 'interloan' | 'reservation', libraryId: string): CopyRef | null {
  const h = search.availability?.holdings.find((x) => x.libraryId === libraryId);
  const items = h?.items ?? [];
  if (kind === 'interloan') return items.find((c) => c.state === 'available' && c.interloan) ?? items.find((c) => c.state === 'available') ?? null;
  return items.find((c) => c.state === 'onLoan' && c.reserve) ?? items.find((c) => c.state === 'onLoan') ?? null;
}

function renderConfirm() {
  const c = confirmState!;
  const a = search.availability!;
  const book = search.chosen!;
  const list = anyangAccounts();
  const acc = list.find((x) => x.id === c.accountId) ?? null;
  const copy = pickCopy(c.kind, c.libraryId);
  const what = c.kind === 'interloan' ? '상호대차' : '예약';
  if (!list.length) {
    openSheet(`<h2>도서관 계정이 필요해요</h2>
      <p class="note">앱 안에서 신청하려면 먼저 안양시 도서관 계정으로 로그인해 두세요. 비밀번호는 도서관 화면에 직접 넣고, 앱은 저장하지 않아요.</p>
      <div class="sheet-actions"><button class="btn" data-sheet="close">닫기</button><a class="btn primary" href="#records" data-sheet="close">계정 추가하러 가기</a></div>`, { center: true });
    return;
  }
  const q = acc?.status ? accountQuota(acc.status, today(), rulesOf(acc)) : null;
  const blocks = q ? (c.kind === 'interloan' ? q.interloanBlocks : q.reservationBlocks) : [];
  const dups = duplicateWarnings(book, acc?.id ?? '', accounts(), repo.applyLog().filter((e) => !e.test));
  const sessionNote =
    acc?.sessionState === 'expired' || c.expired
      ? '<p class="warn-line">로그인이 끊겼어요. 다시 로그인해 주세요.</p>'
      : !acc?.status
        ? '<p class="meta">이 계정의 내 서재를 아직 읽지 않아 남은 권수를 몰라요.</p>'
        : '';
  const rows: Array<[string, string]> = [
    ['계정', `${acc?avatar(acc.id,acc.nickname):""}<select id="confirm-account" aria-label="안양 도서관 계정">${list.map((x) => `<option value="${x.id}" ${x.id === acc?.id ? 'selected' : ''}>${siteName(x)} · ${esc(x.nickname)}${x.sessionState === 'expired' ? ' (로그인 필요)' : ''}</option>`).join('')}</select>`],
    ['책', `${bookLine(book, esc)}<span class="meta num">ISBN ${esc(book.isbn13 ?? a.isbn13)}</span>`],
    [c.kind === 'interloan' ? '책 있는 곳' : '예약할 곳', `<b>${esc(libName(c.libraryId))}</b>${copy ? `<span class="meta">${copy.callNo ? `<span class="spine">${esc(copy.callNo)}</span> ` : ''}<span class="num">${esc(copy.regNo)}</span></span>` : '<span class="warn-line">이 도서관 책의 등록번호를 못 찾았어요</span>'}`],
  ];
  if (c.kind === 'interloan') rows.push(['받는 곳', `<b>${esc(libName(a.pickupId))}</b><span class="meta">${esc(arrivalText(today(), lib(a.pickupId)))}</span>`]);
  if (q) rows.push(['남은 권수', `${leftText(acc!.status!, q)} <span class="meta">(대출 ${countText(acc!.status!, 'loans', q.loans)}권)</span>`]);
  // 가족회원 신청: 한 계정 로그인으로 가족 이름으로도 신청할 수 있다 (도서관 신청 화면의 보기 그대로)
  const member = c.prep?.member;
  if (member)
    rows.push([
      '누구 이름으로',
      `<select id="confirm-member" aria-label="누구 이름으로">${member.options
        .map((o, i) => `<option value="${esc(o.value)}" ${o.value === c.member ? 'selected' : ''}>${esc(o.label)}${i === 0 || o.selected ? '' : ''}</option>`)
        .join('')}</select><span class="meta">남은 권수는 이 계정 기준이에요. 다른 가족 이름이면 도서관 응답으로 확인해요</span>`,
    ]);
  const canSend = !!acc && !!copy && !blocks.length && !c.busy && !c.preparing && acc.sessionState !== 'expired' && !c.expired;
  let body = `<div class="sheet-head">${mascot(c.result && !c.result.test ? (c.result.ok ? 'happy' : 'sleepy') : 'read', 64)}<div><p class="sheet-kicker">${esc(book.title)}</p><h2>${what} 신청 확인</h2></div></div>
    <dl class="confirm">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
    ${sessionNote}
    ${blocks.map((b) => `<p class="block-line">${esc(b)}</p>`).join('')}
    ${dups.map((d) => `<p class="warn-line">${esc(d)}</p>`).join('')}`;
  if (c.preparing) body += '<p class="meta">도서관 신청 화면을 확인하는 중이에요</p>';
  if (c.fallback && !c.result)
    body += `<p class="warn-line">앱이 받을 도서관을 채우지 못해요 (${esc(c.fallback)}). 신청을 누르면 도서관 신청 화면이 앱 안에서 열려요. 받을 도서관만 고르고 신청을 누르세요.</p>`;
  if (c.error) body += `<p class="block-line">${esc(c.error)}</p>`;
  // 보내기 전에 보낼 내용을 보여 준다 (개인 값은 가림)
  if (c.prep && !c.result)
    body += `<details class="plan"><summary>보낼 내용 보기</summary>${planFieldsHtml(c.prep, c.member)}</details>`;
  if (c.result && !c.result.test)
    body += `<div class="result ${c.result.ok ? 'ok' : 'fail'}"><b>${c.result.ok ? '신청됐어요' : '신청이 안 됐어요'}</b><p>도서관 안내: ${esc(c.result.message)}</p>${
      c.result.ok && c.kind === 'interloan' ? `<p>${esc(arrivalText(today(), lib(a.pickupId)))}</p>` : ''
    }</div>${kongi(c.result.ok ? 'happy' : 'sleepy', c.result.ok ? (c.kind === 'interloan' ? '3~5일 뒤에 만나요' : '차례가 오면 도서관이 알려 줘요') : '이번엔 안 됐어요. 도서관 안내를 확인해 봐요')}`;
  // 시험 결과·실패 때: 화면 구조(값 없음)를 복사해 채팅에 붙여 주면 바로 고칠 수 있게
  if (isNative() && (c.error || c.result?.test || (c.result && !c.result.ok)))
    body += `<button class="link inline" data-confirm="diag">${icon('copy')} 문제 내용 복사</button>`;
  const actions: string[] = ['<button class="btn" data-sheet="close">닫기</button>'];
  if (acc && (acc.sessionState === 'expired' || c.expired)) actions.push('<button class="btn primary" data-confirm="login">다시 로그인</button>');
  else if (c.fallback && c.popupUrl && !c.result?.ok)
    actions.push(`<button class="btn primary" data-confirm="popup" ${acc && !c.busy ? '' : 'disabled'}>${c.busy ? '확인하는 중' : '도서관 화면에서 신청'}</button>`);
  else if (c.popupUrl && !c.result?.ok) actions.push('<button class="btn primary" data-confirm="popup">홈페이지 화면으로 신청</button>');
  else if (!c.result || c.result.test || !c.result.ok)
    actions.push(`<button class="btn primary" data-confirm="send" ${canSend ? '' : 'disabled'}>${c.busy ? '보내는 중' : c.preparing ? '확인하는 중' : `${what} 신청`}</button>`);
  body += `<div class="sheet-actions">${actions.join('')}</div>`;
  openSheet(body);
  const d = $('#sheet');
  $<HTMLSelectElement>('#confirm-account', d).onchange = (e) => {
    c.accountId = (e.target as HTMLSelectElement).value;
    repo.saveSettings({ activeAccountId: c.accountId });
    Object.assign(c, { plan: null, result: null, error: null, popupUrl: null, expired: false, prep: null, member: null, fallback: null });
    renderConfirm();
    void prefetchApply();
  };
  d.querySelector<HTMLSelectElement>('#confirm-member')?.addEventListener('change', (e) => {
    c.member = (e.target as HTMLSelectElement).value;
    renderConfirm();
  });
  d.querySelector<HTMLElement>('[data-confirm="send"]')?.addEventListener('click', () => void sendApply());
  d.querySelector<HTMLElement>('[data-confirm="diag"]')?.addEventListener('click', () =>
    void copyDiagnostic(c.error ?? (`신청 실패: ${c.result?.message ?? ''}`)),
  );
  d.querySelector<HTMLElement>('[data-confirm="login"]')?.addEventListener('click', async () => {
    if (!acc) return;
    await loginAccount(acc.id);
    c.expired = false;
    // 묻지 않고 로그인됐으면 이 확인 화면을 이어서 (신청은 사용자가 다시 누른다)
    if (confirmState === c && accounts().find((x) => x.id === acc.id)?.sessionState === 'ok' && !$('#sheet').querySelector('[data-login]')) {
      c.error = null;
      renderConfirm();
      void prefetchApply();
    }
  });
  d.querySelector<HTMLElement>('[data-confirm="popup"]')?.addEventListener('click', () => {
    if (acc && c.popupUrl) void applyInSite(acc, c.popupUrl);
  });
}

/**
 * 대체 경로: 도서관 신청 화면을 앱 안에서 열어 사용자가 받을 도서관만 골라 신청하게 한다.
 * 닫으면 내 서재를 다시 읽어 이 책의 상호대차가 새로 생겼는지 보고 기록한다.
 */
async function applyInSite(acc: LibraryAccount, url: string) {
  const c = confirmState!;
  const book = search.chosen!;
  const a = search.availability!;
  const before = new Set((accounts().find((x) => x.id === acc.id)?.status?.interloans ?? []).map((i) => `${i.title}|${i.requestedAt ?? ''}`));
  c.busy = true;
  renderConfirm();
  try {
    await openPopupAndWait(acc, url);
    await refreshAccount(acc.id, true);
    const now = accounts().find((x) => x.id === acc.id)?.status?.interloans ?? [];
    const added = now.find((i) => i.active && !before.has(`${i.title}|${i.requestedAt ?? ''}`) && compareTitles(i.title, book.title) !== 'no' && !otherVolume(i.title, book.title));
    if (added) {
      c.result = { ok: true, message: `도서관 화면에서 신청됐어요 (${added.status ?? '신청'})`, test: false };
      repo.addApplyLog({
        id: newId(),
        accountId: acc.id,
        accountName: acc.nickname,
        title: book.title,
        isbn13: book.isbn13,
        at: new Date().toISOString(),
        ok: true,
        kind: 'interloan',
        libraryName: libName(c.libraryId),
        pickupName: libName(a.pickupId),
        message: '도서관 화면에서 신청',
        test: false,
      });
      notifyApplied([{ title: book.title, who: acc.nickname, from: libName(c.libraryId), to: libName(a.pickupId), arrival: arrivalShort(today(), lib(a.pickupId)), kind: 'interloan' }]);
    } else c.error = '내 서재에서 이 책 신청을 아직 못 찾았어요. 도서관 화면에서 신청을 눌렀다면 잠시 뒤 내 서재를 새로고침해 보세요.';
  } catch (e) {
    c.error = `도서관 화면을 열지 못했어요: ${(e as Error).message}`;
  }
  c.busy = false;
  renderConfirm();
}

async function sendApply() {
  const c = confirmState!;
  const acc = accounts().find((x) => x.id === c.accountId);
  const copy = pickCopy(c.kind, c.libraryId);
  if (!acc || !copy) return;
  const book = search.chosen!;
  const a = search.availability!;
  c.busy = true;
  c.error = null;
  renderConfirm();
  try {
    // 미리 읽어 둔 신청 화면이 5분 안이면 그대로 쓴다 (도서관 요청을 줄임)
    const fresh = c.prep && Date.now() - c.prepAt < 5 * 60 * 1000 ? ({ ok: true, plan: c.prep } as const) : null;
    const prepare = () => prepareApply(acc, c.kind, copy, c.kind === 'interloan' ? libName(a.pickupId) : null);
    const prep = fresh ?? (await withSession(acc, prepare));
    if (!prep.ok) {
      c.popupUrl = prep.popupUrl ?? (c.kind === 'interloan' ? interloanPopupUrl(copy.bookKey, copy.regNo) : null);
      if (prep.fallback) c.fallback = prep.reason;
      else c.error = prep.reason;
    } else {
      const plan: ApplyPlan = prep.plan.member && c.member ? { ...prep.plan, fields: { ...prep.plan.fields, [prep.plan.member.field]: c.member } } : prep.plan;
      if (!fresh) {
        c.prep = prep.plan;
        c.prepAt = Date.now();
      }
      {
        const r = c.kind === 'interloan' ? await sendInterloan(acc, plan, { title: book.title, today: today() }, prepare) : await submitApply(acc, plan);
        if (r.loginRequired) {
          const err = new SessionExpired();
          err.autoLoginFailed = EXPIRED_AT_SEND;
          throw err;
        }
        if (r.unclear) {
          // 됐는지 모름: 실패라고 하지 않고, 또 누르기 전에 신청 내역을 보게 한다
          c.error = UNSURE_NOW;
          holdUnsure(repo, book);
          c.prep = null;
          c.busy = false;
          renderConfirm();
          return void refreshAccount(acc.id, true);
        }
        if (r.fallback) {
          // 받을 도서관 때문에 거절됨 → 도서관 신청 화면으로 바로 넘긴다
          c.fallback = r.message;
          c.popupUrl = plan.popupUrl ?? interloanPopupUrl(copy.bookKey, copy.regNo);
          c.busy = false;
          renderConfirm();
          return void applyInSite(acc, c.popupUrl);
        }
        c.result = { ok: r.ok, message: r.message, test: false };
      }
    }
    if (c.result) {
      repo.addApplyLog({
        id: newId(),
        accountId: acc.id,
        accountName: acc.nickname,
        title: book.title,
        isbn13: book.isbn13,
        at: new Date().toISOString(),
        ok: c.result.ok,
        kind: c.kind,
        libraryName: libName(c.libraryId),
        pickupName: c.kind === 'interloan' ? libName(a.pickupId) : null,
        message: c.result.message,
        test: false,
      });
      if (c.result.ok) {
        notifyApplied([{ title: book.title, who: acc.nickname, from: c.kind === 'interloan' ? libName(c.libraryId) : null, to: c.kind === 'interloan' ? libName(a.pickupId) : libName(c.libraryId), arrival: c.kind === 'interloan' ? arrivalShort(today(), lib(a.pickupId)) : null, kind: c.kind }]);
        void refreshAccount(acc.id, true);
      }
    }
  } catch (e) {
    if (e instanceof SessionExpired) {
      c.expired = true;
      c.error = `다시 로그인해 주세요 (${e.autoLoginFailed ?? '로그인이 풀렸어요'})`;
      // 보관된 쿠키는 지우지 않는다 (통합로그인 쿠키가 남아 있으면 다음 재로그인에 쓴다)
      markExpired(acc.id, e);
    } else c.error = `연결 오류: ${(e as Error).message}`;
  }
  c.busy = false;
  renderConfirm();
}

// ---------- 검색 흐름 ----------
async function doSearch(q: string) {
  Object.assign(search, { query: q, candidates: null, chosen: null, availability: null, error: null, loading: true, showAll: false, selectedLib: null });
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
    search.availability = await api.availability({
      isbn: b.isbn13!,
      title: b.title,
      authors: b.authors,
      pickup: search.pickupOverride,
      savedPickup: repo.settings().defaultPickupId,
      uiwang: hasUiwang(),
    });
    const a = search.availability;
    rememberAvailability(a);
    if (linkBroken(b, a.book) && !repo.readingList().some((i) => i.confirmedIsbn === b.isbn13)) {
      // 저장돼 있던 ISBN 이 다른 책의 것: 제목으로 다시 찾는다
      toast(SIMILAR_TEXT);
      return void doSearch(b.title);
    }
    // 화면·신청은 소장을 돌려준 도서관 책으로 (제목·저자·표지·청구기호가 한 책의 것)
    search.chosen = libraryBook(b, a);
  } catch (e) {
    search.error = (e as Error).message;
  }
  search.loading = false;
  render();
  window.scrollTo(0, 0);
}

/** 바코드 → 바로 대출 현황 */
async function scanAndOpen() {
  if (!isNative()) return toast('바코드는 안드로이드 앱에서 돼요. ISBN 을 직접 넣어 주세요');
  const { scanIsbn } = await import('./scan.ts');
  const r = await scanIsbn();
  if (r.ok) return searchFor({ title: '', isbn13: r.isbn13 });
  if (r.reason === 'cancelled') return;
  if (r.reason === 'notBook') return toast('책 ISBN 바코드가 아니에요. 978·979로 시작하는 바코드를 비춰 주세요');
  if (r.reason === 'denied') {
    openSheet(`<h2>카메라를 쓸 수 없어요</h2>
      <p class="note">바코드를 읽으려면 카메라 권한이 필요해요. 폰 설정 &gt; 애플리케이션 &gt; 콩이의 도서관 &gt; 권한에서 카메라를 허용하거나, 책 뒤의 ISBN 숫자 13자리를 검색칸에 직접 넣어 주세요.</p>
      <div class="sheet-actions"><button class="btn" data-sheet="close">닫기</button><button class="btn primary" data-sheet="close" data-act="focus-q">직접 넣기</button></div>`, { center: true });
    $('#sheet').querySelector<HTMLElement>('[data-act="focus-q"]')?.addEventListener('click', () => document.querySelector<HTMLInputElement>('input[name=q]')?.focus());
    return;
  }
  toast(`바코드를 읽지 못했어요${r.raw ? ` (${r.raw})` : ''}`);
}

function searchFor(item: { title: string; isbn13?: string | null; authors?: string[] }) {
  location.hash = '#search';
  if (item.isbn13) {
    Object.assign(search, { query: item.title, candidates: null, availability: null, pickupOverride: null, showAll: false, selectedLib: null });
    void choose({ title: item.title, authors: item.authors ?? [], publisher: null, isbn13: item.isbn13, isbn10: null, thumbnail: null, year: null });
  } else void doSearch(item.title);
}

// ---------- 읽을 목록 (주차별) ----------
let editingId: string | null = null;

const batchCtx = (): BatchCtx => ({ repo, api, esc, icon, openSheet, closeSheet, toast, render, today, routineWeekday, pickupId: currentPickupId });
const scheduleCtx = (): ScheduleCtx => ({ repo, esc, icon, today, routineWeekday, openBook: (i) => timelineSheet(i), findBook: (i) => searchFor(i) });
const historyCtx = (): HistoryCtx => ({ repo, esc, today, openSheet });
// 빌린 책 읽음 체크·읽은 사람 태그 (web/src/read-tags.ts)
bindReadTags({ repo, esc, toast, openSheet, historyChanged: () => currentTab() === 'history' && render(), readingChanged: () => currentTab() === 'reading' && render() });
bookInfoExtras.push((b) => readMarker(repo, esc)(b));
/** 읽을 목록 탭: 목록 / 스케줄 (#reading?view=schedule) */
const readingView = () => (location.hash.includes('view=schedule') ? 'schedule' : 'list');
const readingSwitch = (on: 'list' | 'schedule') =>
  `<div class="seg reading-sub" role="tablist" aria-label="MSC 보기"><a role="tab" href="#reading?view=list" class="${on === 'list' ? 'on' : ''}" aria-selected="${on === 'list'}">상호대차 목록</a><a role="tab" href="#reading?view=schedule" class="${on === 'schedule' ? 'on' : ''}" aria-selected="${on === 'schedule'}">예약 스케줄</a></div>`;

function renderReading(view: HTMLElement) {
  document.body.classList.remove('has-action');
  if (batchActive()) return renderBatch(view, batchCtx());
  document.body.classList.remove('has-batch');
  academyCtxReady(batchCtx());
  const native = nativeUi();
  if (native && readingAcademy() === 'purple') {
    view.innerHTML = tabHeader('읽을 목록') + academyTabsHtml('');
    return bindAcademy(view);
  }
  const wrap = (body: string) => native ? academyTabsHtml(body) : body;
  ensurePairs(repo, today(), routineWeekday());
  const thisWeek = weekStart(today());
  const items = repo.readingList().filter(i => !isPurpleItem(i) &&
    (i.source?.kind !== 'academy' || !i.needBy || weekStart(i.needBy) >= thisWeek));
  const count = `<span class="meta num">${items.filter((i) => !i.done).length}권</span>`;
  if (readingView() === 'schedule') {
    view.innerHTML = `${tabHeader('읽을 목록', count)}${wrap(readingSwitch('schedule') + scheduleHtml(scheduleCtx()))}`;
    if (native) bindAcademy(view);
    return bindSchedule(view, scheduleCtx(), render);
  }
  if (!items.some(i => i.id === editingId)) editingId = null;
  const groups = withGapGroups(groupByWeek(items), repo, today(), routineWeekday());
  const reads = readBadges(repo, esc);
  const header = tabHeader('읽을 목록', count + (items.length && !editingId ? '<button class="btn small card-entry" data-read-select>선택</button>' : ''), selectionBar);
  const body = `
    ${readingSwitch('list')}
    ${native ? academyHtml() : ''}
    <div class="row wrap batch-entry">
      <button class="btn small" data-act="batch-paste">${icon('plus')} 여러 권 붙여넣기</button>
      ${nativeUi() ? `<label class="btn small ghost">커리큘럼 사진<input type="file" accept="image/*" hidden id="batch-photo" /></label>` : ''}
    </div>
    ${(() => {
      const n = items.filter((i) => !i.done && i.needsChoice).length;
      return n ? `<p class="warn-line">확인할 책이 ${n}권 있어요. 책을 눌러 골라 주세요 (고르기 전엔 자동 신청하지 않아요)</p>` : '';
    })()}
    <form id="add-form" class="add-form">
      <input name="title" placeholder="책 제목" required autocomplete="off" aria-label="책 제목" />
      <div class="row"><label class="field grow"><span>읽을 주</span><input name="week" type="date" /></label>
      <button class="btn primary" type="submit">넣기</button></div>
    </form>
    ${groups.length ? '' : kongi('read', '읽고 싶은 책을 담아 주세요. 찾기에서 넣거나 위에 제목을 적으면 돼요')}
    ${groups
      .map(
        (g) => `<section class="group ${g.week === thisWeek ? 'now' : ''}">
        <div class="group-head"><h3>${esc(g.label)}</h3>${g.week === thisWeek ? '<span class="tag accent">이번 주</span>' : ''}</div>
        <ul class="rows">${g.items.map((i) => editingId === i.id ? readingEditor(i, esc, icon) : readingRow(i, { esc, icon, needLine, today: today(), reads })).join('')}${readingGapRows(g.week, repo, esc, today(), routineWeekday())}</ul></section>`,
      )
      .join('')}`;
  view.innerHTML = header + wrap(body);
  const form = $<HTMLFormElement>('#add-form', view);
  form.onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const title = String(fd.get('title') ?? '').trim();
    if (title.length < 2 || !/[가-힣A-Za-z0-9]/.test(title)) return toast('책 제목을 적어 주세요');
    const week = String(fd.get('week') ?? '') || null;
    const all = repo.readingList();
    all.push({ id: newId(), title, week: week ? weekStart(week) : null, order: nextOrder(all) });
    repo.saveReadingList(all);
    render();
  };
  bindReadingRows(view, { repo, native: isNative(), openSheet, closeSheet, render, action: readingAction });
  view.querySelector<HTMLElement>('[data-act="batch-paste"]')?.addEventListener('click', () => batchInputSheet(''));
  view.querySelector<HTMLInputElement>('#batch-photo')?.addEventListener('change', (e) => void batchFromPhoto(e.target as HTMLInputElement));
  bindAcademy(view);
}

/** 읽을 목록 한 줄의 수업일·신청일 (계산은 스케줄과 공용) */
const needLine = (item: ReadingItem) =>
  needText(item, { accounts: repo.accounts(), applyLog: repo.applyLog(), history: repo.loanHistory() }, today(), {
    applyWeekday: routineWeekday(),
    leadWeeks: repo.settings().leadWeeks || 2,
    pickup: lib(currentPickupId()) ?? null,
  });

async function readingAction(act: string, id: string, el: HTMLElement) {
  let items = repo.readingList();
  const item = items.find((i) => i.id === id);
  if (!item) return;
  if (act === 'up' || act === 'down') {
    const li = el.closest('li')!;
    const peer = act === 'up' ? li.previousElementSibling : li.nextElementSibling;
    const peerId = peer?.getAttribute('data-sort-id');
    if (!peer || !peerId) return;
    repo.saveReadingList(reorderWithin(items, act === 'up' ? [id, peerId] : [peerId, id]));
    if (act === 'up') li.after(peer);
    else li.before(peer);
    return;
  }
  if (act === 'edit') editingId = id;
  if (act === 'cancel') editingId = null;
  if (act === 'delete') {
    if (!(await ask({ title: '이 책을 읽을 목록에서 지울까요?', body: item.title, ok: '지우기', danger: true }))) return;
    items = renumber(repo.readingList().filter((i) => i.id !== id));
    editingId = null;
  }
  if (act === 'save') {
    const li = el.closest('[data-item]')!;
    const title = ($<HTMLInputElement>('input[name=title]', li).value || item.title).trim();
    if (title !== item.title) item.confirmedIsbn = null;
    item.title = title;
    const w = $<HTMLInputElement>('input[name=week]', li).value;
    item.week = w ? weekStart(w) : null;
    item.memo = $<HTMLInputElement>('input[name=memo]', li).value.trim() || null;
    item.done = $<HTMLInputElement>('input[name=done]', li).checked;
    readingDoneChanged(repo, item, item.done);
    item.anyEdition = $<HTMLInputElement>('input[name=anyEdition]', li).checked || undefined;
    if (item.anyEdition && !isMismatch(item)) item.needsChoice = null;
    editingId = null;
  }
  if (act === 'choose') return editionChoiceSheet(item.id);
  if (act === 'history') return timelineSheet(item);
  if (act === 'unflag') item.flag = null;
  if (act === 'find') return searchFor(item);
  if (act === 'info') return void openBookInfo({ title: item.title, authors: item.authors, isbn13: item.isbn13, publisher: item.publisher, thumbnail: item.cover }, bookInfoCtx(true));
  repo.saveReadingList(items);
  render();
}

// ---------- 여러 권 한 번에 넣기 (붙여넣기·사진) ----------
// 줄마다 검색 → ISBN 확정. 후보가 하나면 바로, 여러 판·여러 권·다른 저자면 '확인 필요', 못 찾으면 따로.
// 같은 책의 여러 판: 최신판을 고르고, 최신판을 안양에서 못 빌리는데 옛 판은 있으면 '확인 필요'(기다리기/옛 판).
/** fromPhoto: 사진에서 읽은 줄을 붙여넣기 창으로 넘긴 경우 (출처 태그 '사진') */
function batchInputSheet(text: string, fromPhoto = false) {
  openSheet(`<h2>여러 권 붙여넣기</h2>
    <p class="meta">한 줄에 한 권씩. "제목", "제목 / 저자", ISBN 모두 돼요. 번호·글머리표는 알아서 빼요</p>
    <textarea id="batch-text" class="diag" rows="10" placeholder="소년이 온다 / 한강&#10;혼모노&#10;9788936434120">${esc(text)}</textarea>
    <div class="sheet-actions"><button class="btn" data-sheet="close">닫기</button><button class="btn primary" data-batch="run">책 찾기</button></div>`);
  $('#sheet').querySelector<HTMLElement>('[data-batch="run"]')!.onclick = () => {
    const entries = parseBookList($<HTMLTextAreaElement>('#batch-text').value);
    if (!entries.length) return toast('책 제목을 한 줄에 하나씩 적어 주세요');
    startBatch(batchCtx(), entries, { title: `${entries.length}권 찾기`, source: { kind: fromPhoto ? 'photo' : 'paste' } });
  };
}

const anyangAvailable = (a: Availability) =>
  a.holdings.filter((h) => h.state === 'available' && lib(h.libraryId)?.city === 'anyang').map((h) => libName(h.libraryId));

async function readFileBase64(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('사진을 읽지 못했어요'));
    r.readAsDataURL(file);
  });
}

/**
 * 커리큘럼 사진 (카메라·갤러리·다른 앱에서 공유). 글자는 폰 안에서만 읽는다(사진은 저장·전송하지 않음).
 * 표(수업일·책·저자·출판사·비고)를 되살리면 바로 카드로, 표가 아니면 읽은 줄을 붙여넣기 창으로.
 */
async function batchFromPhoto(input: HTMLInputElement | null, shared = false) {
  const file = input?.files?.[0];
  if (input) input.value = '';
  if (!file && !shared) return;
  openSheet(`<h2>커리큘럼 사진</h2><div class="loading">${mascot('read', 72)}<p>사진 속 글자를 읽는 중이에요 (폰 안에서만)</p></div>`);
  try {
    const r = await Background.recognizeText(shared ? { shared: true } : { base64: await readFileBase64(file!) });
    const rows = r.boxes?.length ? parseCurriculum(r.boxes, today(), r.width && r.height ? { width: r.width, height: r.height } : undefined) : null;
    if (rows?.length) {
      const { upcoming: books, past } = splitPast(curriculumBooks(rows), today());
      if (books.length) {
        const entries: ListEntry[] = books.map((b) => ({
          raw: b.title,
          title: b.title,
          author: b.author,
          isbn13: null,
          publisher: b.publisher,
          altPublishers: b.altPublishers,
          anyEdition: b.anyEdition,
          needBy: b.classDate,
          memo: [b.range, b.note].filter(Boolean).join(' · ') || null,
        }));
        startBatch(batchCtx(), entries, { title: `커리큘럼 ${books.length}권`, source: { kind: 'photo' }, note: pastNote(past) || undefined, extras: books.map((b) => ({ unsure: b.unsure, classDates: b.classDates })) });
        toast('노란 칸은 글자가 애매해요. 확인해 주세요');
        return;
      }
    }
    const keep = r.lines.map((l) => l.trim()).filter((l) => l.length >= 2);
    if (!keep.length) {
      openSheet(`<h2>커리큘럼 사진</h2>${kongi('sleepy', '글자를 못 찾았어요. 표가 크게 나오게 다시 찍어 주세요')}<div class="sheet-actions one"><button class="btn" data-sheet="close">닫기</button></div>`, { center: true });
      return;
    }
    batchInputSheet(keep.join('\n'), true);
    toast('표 모양을 못 찾아서 읽은 줄만 넣었어요. 필요 없는 줄은 지워 주세요');
  } catch (e) {
    openSheet(`<h2>커리큘럼 사진</h2><p class="block-line">${esc((e as Error).message)}</p><div class="sheet-actions one"><button class="btn" data-sheet="close">닫기</button></div>`, { center: true });
  }
}

/** 붙어 있던 도서관 책이 다른 책일 수 있어 사람이 봐야 하는 항목 */
const isMismatch = (i: ReadingItem) => !!i.needsChoice?.startsWith(SIMILAR_TEXT);

/** 확인 필요 책: 최신판 기다리기 / 옛 판 / 판 상관없음 / 다시 찾기 */
function editionChoiceSheet(id: string) {
  const item = repo.readingList().find((i) => i.id === id);
  if (!item) return;
  const mismatch = isMismatch(item);
  const older = mismatch ? undefined : item.alternates?.[0];
  openSheet(`<h2>${item.isbn13 && !mismatch ? '판 고르기' : '어느 책인지 고르기'}</h2><p><b>${esc(item.title || '(제목 없음)')}</b></p><p class="meta">${esc(item.needsChoice ?? '')}</p>
    ${mismatch || !item.isbn13 ? '<div id="choice-list"><p class="meta" role="status">도서관에서 비슷한 책을 찾는 중이에요</p></div>' : ''}
    <div class="stack">
      ${mismatch && item.isbn13 ? '<button class="btn" data-ec="right">지금 붙어 있는 책이 맞아요</button>' : ''}
      ${item.isbn13 && !mismatch ? '<button class="btn" data-ec="wait">최신판 기다리기</button>' : ''}
      ${older ? '<button class="btn" data-ec="older">옛 판 빌리기</button>' : ''}
      ${mismatch ? '' : '<button class="btn" data-ec="any">판 상관없음 (대출가능한 판 아무거나)</button>'}
      <button class="btn ghost" data-ec="find">다시 찾아서 고르기</button>
    </div>
    <div class="sheet-actions"><button class="btn danger" data-ec="delete">지우기</button><button class="btn" data-ec="edit">고치기</button><button class="btn" data-sheet="close">닫기</button></div>`);
  const choices = document.getElementById('choice-list');
  if (choices) void fillChoices(choices, item);
  $('#sheet').querySelectorAll<HTMLElement>('[data-ec]').forEach((el) => {
    el.onclick = async () => {
      const items = repo.readingList();
      const it = items.find((i) => i.id === id)!;
      const act = el.dataset.ec;
      if (act === 'delete') {
        if (!(await ask({ title: `'${it.title || '제목 없는 항목'}'을(를) 읽을 목록에서 지울까요?`, ok: '지우기', danger: true }))) return;
        repo.saveReadingList(renumber(repo.readingList().filter((i) => i.id !== id)));
        closeSheet();
        return render();
      }
      if (act === 'edit') {
        editingId = id;
        closeSheet();
        return render();
      }
      if (act === 'find') {
        closeSheet();
        return void doSearch(it.memo ?? it.title).then(() => (location.hash = '#search'));
      }
      if (act === 'older' && older) {
        it.alternates = [it.isbn13, ...(it.alternates ?? []).slice(1)].filter((x): x is string => !!x);
        it.isbn13 = older;
        it.confirmedIsbn = older;
      }
      if (act === 'right') it.confirmedIsbn = it.isbn13;
      if (act === 'any') it.anyEdition = true;
      it.needsChoice = null;
      repo.saveReadingList(items);
      closeSheet();
      render();
    };
  });
}

/** 후보(표지·제목·저자)를 보여 주고, 고르면 그 책의 ISBN 을 붙인다. 적어 둔 제목·주차·메모는 그대로 */
async function fillChoices(box: HTMLElement, item: ReadingItem) {
  let list: BookCandidate[] = [];
  try {
    const r = await findBook(searchCandidates, { title: item.title, authors: item.authors });
    list = r.book ? [r.book, ...r.similar] : r.similar;
  } catch (e) {
    if (box.isConnected) box.innerHTML = `<p class="note error">${esc((e as Error).message)}</p>`;
    return;
  }
  if (!box.isConnected) return;
  box.innerHTML = list.length ? candidateListHtml(list, esc, 'choice') : '<p class="meta">안양·의왕 도서관에서 비슷한 책을 찾지 못했어요</p>';
  box.querySelectorAll<HTMLElement>('[data-choice]').forEach((el) => {
    el.onclick = () => {
      const c = list[Number(el.dataset.choice)]!;
      repo.saveReadingList(repo.readingList().map((i) => (i.id === item.id ? { ...i, isbn13: c.isbn13, confirmedIsbn: c.isbn13, authors: c.authors, publisher: c.publisher, cover: c.thumbnail, alternates: undefined, needsChoice: null, recheck: null } : i)));
      closeSheet();
      render();
      toast('이 책으로 정했어요');
    };
  });
}

// ---------- 내 서재 (계정별 대출·상호대차·예약 / 신청 기록) ----------
const STATUS_LABEL: Record<RecordStatus, string> = { requested: '신청함', arrived: '도착', borrowed: '대출중', returned: '반납', cancelled: '취소' };
const refreshing = new Set<string>();
/** 돌고 있는 내 서재 읽기 (또 부르면 같은 것을 기다린다) */
const refreshJobs = new Map<string, Promise<void>>();

/** 로그인이 풀린 채 다시 안 됐음을 계정에 남긴다 (비밀번호 문제면 그 이유도: 배너·입력 창을 여는 근거) */
function markExpired(id: string, e: SessionExpired) {
  const prev = accounts().find((a) => a.id === id)?.loginProblem;
  repo.updateAccount(id, { sessionState: 'expired', loginProblem: nextLoginProblem(prev, 'expired', e.loginProblem ?? takeLoginProblem(id)), loginFail: e.autoLoginFailed ?? null });
}

/** 로그인 전에 무엇이 열리는지 알려 주고, 끝나면 결과를 보여 준다 */
/** 문제 내용(화면 구조만, 값 없음)을 클립보드로 */
async function copyDiagnostic(problem: string) {
  const report = await diagnosticReport(problem, upd.current ?? (await currentVersion()), activeAccount()?.id ?? null);
  try {
    await navigator.clipboard.writeText(report);
    toast('복사했어요. 채팅에 붙여 넣어 보내 주세요');
  } catch {
    openSheet(`<h2>문제 내용</h2><p class="meta">길게 눌러 모두 선택해 복사하세요</p><textarea class="diag" readonly rows="12">${esc(report)}</textarea>
      <div class="sheet-actions"><button class="btn" data-sheet="close">닫기</button></div>`);
  }
}

/** 자동 로그인 스위치 켜기: 저장된 정보가 남아 있으면 바로 켜고, 없으면 받는다 */
async function turnOnAutoLogin(id: string) {
  if (isNative() && !loginStopOf({ id, site: accounts().find((a) => a.id === id)?.site }) && (await hasAutoLogin(id).catch(() => false))) {
    repo.updateAccount(id, { autoLogin: true });
    toast('저장된 로그인 정보로 자동 로그인을 켰어요');
    return render();
  }
  autoLoginSheet(id);
}

/** 자동 로그인 켜기: 아이디·비밀번호를 받아 폰의 암호화 보관함에 넣고 바로 한 번 해 본다 */
function autoLoginSheet(id: string) {
  const acc = accounts().find((a) => a.id === id);
  if (!acc) return;
  openSheet(`<div class="sheet-head">${mascot('read', 64)}<div><p class="sheet-kicker">${esc(acc.nickname)}</p><h2>자동 로그인 켜기</h2></div></div>
    <p class="note">도서관 로그인이 끊기면(보통 30분쯤) 앱이 이 정보로 다시 로그인해요. 신청하는 날마다 로그인하지 않아도 돼요.</p>
    <ul class="steps-list plain">
      <li>이 폰 안에서만 암호화해 둬요 (안드로이드 키스토어). 서버로 보내지 않고, 내보내기·문제 내용 복사에도 들어가지 않아요.</li>
      <li>끄거나 계정을 지우면 바로 지워져요.</li>
      <li>보안문자 등으로 자동 로그인이 안 되면 로그인 화면을 열어 드려요.</li>
    </ul>
    <form id="auto-form" class="stack">
      <label class="field"><span>${siteOf(acc) === 'uiwang' ? '의왕시 도서관 아이디' : '안양시 통합회원 아이디'}</span><input name="loginId" autocomplete="off" autocapitalize="off" spellcheck="false" required /></label>
      <label class="field"><span>비밀번호</span><input name="password" type="password" autocomplete="off" required /></label>
      <div class="sheet-actions"><button type="button" class="btn" data-sheet="close">취소</button><button class="btn primary">저장하고 로그인</button></div>
    </form>`, { center: true });
  const f = $<HTMLFormElement>('#auto-form', $('#sheet'));
  f.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(f);
    const loginId = String(fd.get('loginId') ?? '').trim();
    const password = String(fd.get('password') ?? '');
    f.reset();
    if (!loginId || !password) return;
    closeSheet();
    try {
      // 같은 아이디 계정이 이미 있으면 그 계정으로 (새로 만들지 않음)
      id = await claimLibraryLogin(id, loginId);
      await saveAutoLogin(id, loginId, password);
      repo.updateAccount(id, { autoLogin: true });
      toast('로그인하는 중이에요');
      const fail = await autoLogin(id, false, siteOf(acc));
      if (fail) {
        repo.updateAccount(id, { sessionState: 'expired', loginProblem: nextLoginProblem(acc.loginProblem, 'expired', takeLoginProblem(id)), loginFail: fail });
        openSheet(`<div class="sheet-head">${mascot('sleepy', 64)}<div><p class="sheet-kicker">${esc(acc.nickname)}</p><h2>자동 로그인이 안 됐어요</h2></div></div>
          <p class="note">${esc(fail)}. 아이디·비밀번호를 확인하고 다시 켜거나, 직접 로그인해 주세요. 저장한 정보는 그대로 있어요.</p>
          <div class="sheet-actions"><button class="btn" data-sheet="close">닫기</button><button class="btn primary" data-login="manual">직접 로그인</button></div>`, { center: true });
        $('#sheet').querySelector<HTMLElement>('[data-login="manual"]')?.addEventListener('click', () => void retypeLogin(id));
      } else {
        repo.updateAccount(id, { sessionState: 'ok' });
        await refreshAccount(id, true);
        if (!loggedInNow(id)) toast(`${acc.nickname}: 자동 로그인을 켰어요`);
      }
    } catch (err) {
      toast(`저장하지 못했어요: ${(err as Error).message}`);
    }
    render();
  };
}

/** 로그인 결과 시트 */
function loginResultSheet(id: string, nickname: string, failReason: string | null) {
  const now = accounts().find((a) => a.id === id);
  const ok = !failReason && now?.sessionState === 'ok' && !!now.status;
  const retype = !ok && !!now?.autoLogin && !!now && !loginNeedsInput(now);
  openSheet(`<div class="sheet-head">${mascot(ok ? 'happy' : 'sleepy', 64)}<div><p class="sheet-kicker">${esc(nickname)}</p><h2>${ok ? '로그인됐어요' : '로그인이 안 됐어요'}</h2></div></div>
    <p class="note">${ok ? `내 서재(대출·상호대차·예약)를 읽어 왔어요.${now?.autoLogin ? ' 로그인이 풀려도 앱이 알아서 다시 로그인해요.' : ''}` : esc(failReason ?? '로그인을 마치지 못한 것 같아요. 한 번 더 해 보세요.')}</p>
    ${retype ? '<button class="link inline" data-login="retype">아이디·비밀번호 다시 넣기</button>' : ''}
    <div class="sheet-actions"><button class="btn" data-sheet="close">닫기</button>${ok ? '<a class="btn primary" href="#search" data-sheet="close">책 찾으러 가기</a>' : `<button class="btn primary" data-login="retry">다시 로그인</button>`}</div>`, { center: true });
  $('#sheet').querySelector<HTMLElement>('[data-login="retry"]')?.addEventListener('click', () => void loginAccount(id));
  $('#sheet').querySelector<HTMLElement>('[data-login="retype"]')?.addEventListener('click', () => void retypeLogin(id));
}

/** 도서관 로그인. 기본: 아이디·비밀번호를 이 폰에 암호화해 두고(자동 로그인) 앱이 로그인한다.
 *  끄면 예전처럼 도서관 로그인 화면에서 직접 (세션만 보관) */
async function loginAccount(id: string): Promise<void> {
  const acc = accounts().find((a) => a.id === id);
  if (!acc) return;
  // 저장된 아이디·비밀번호가 있으면 묻지 않고 바로 로그인한다. 사람이 봐야 할 때만 입력 창
  const saved = isNative() && (await hasAutoLogin(id).catch(() => false));
  if (!useSavedLogin(acc, saved, !!loginStopOf(acc))) return retypeLogin(id);
  toast(`${acc.nickname}: 저장된 정보로 로그인하는 중이에요`);
  await refreshAccount(id, true);
  const fail = loggedInNow(id);
  if (!fail) return void toast(`${acc.nickname} 로그인했어요`);
  if (loginNeedsInput(acc)) return retypeLogin(id);
  // 인터넷·사이트 문제처럼 비밀번호와 상관없는 실패: 입력을 다시 시키지 않고 이유만
  loginResultSheet(id, acc.nickname, fail);
}

/** 아이디·비밀번호를 (다시) 넣는 창 */
function retypeLogin(id: string): Promise<void> {
  const acc = accounts().find((a) => a.id === id);
  return acc ? libraryLoginSheet(acc, false) : Promise.resolve();
}

function addLibraryAccount(site: 'anyang' | 'uiwang', back?: () => void) {
  location.hash = '#records';
  requestAnimationFrame(() => {
    const draft: LibraryAccount = { id: newId(), nickname: '', sessionState: 'none', site };
    void libraryLoginSheet(draft, true).then(() => {
      if (draft.nickname && siteOf(draft) === site) back?.();
    });
  });
}

function libraryLoginSheet(acc: LibraryAccount, adding: boolean): Promise<void> {
  let id = acc.id;
  return new Promise((resolve) => {
    openSheet(`${adding ? '<h2>계정 추가</h2>' : `<div class="sheet-head">${mascot('read', 64)}<div><p class="sheet-kicker">${esc(acc.nickname)}</p><h2>도서관 로그인</h2></div></div>`}
      <form id="login-form" class="stack">
        ${adding ? `<label class="field"><span>계정 이름</span><input name="nickname" placeholder="예: 엄마, 첫째" maxlength="12" pattern=".*\\S.*" required /></label>
          ${avatarPicker()}
          <label class="field"><span>도서관</span><select name="site"><option value="anyang">안양</option><option value="uiwang" ${siteOf(acc) === 'uiwang' ? 'selected' : ''}>의왕</option></select></label>` : ''}
        <label class="field"><span data-id-label aria-live="polite">${siteOf(acc) === 'uiwang' ? '의왕시 도서관 아이디' : '안양시 통합회원 아이디'}</span><input name="loginId" ${siteOf(acc) === 'uiwang' ? 'aria-describedby="uw-member-note"' : ''} autocomplete="off" autocapitalize="off" spellcheck="false" /></label>
        <p class="meta" id="uw-member-note" ${siteOf(acc) === 'uiwang' ? '' : 'hidden'}>안양 통합회원과 별도예요. 안양 회원증으로 빌리려면 의왕에서 책이음 회원 등록이 필요해요.</p>
        <label class="field"><span>비밀번호</span><input name="password" type="password" autocomplete="off" /></label>
        <label class="toggle sw"><span class="sw-text">로그인 유지 (자동 로그인)<small class="meta">이 폰 안에서만 암호화해 두고, 로그인이 풀리면 앱이 알아서 다시 로그인해요. 서버로 보내지 않아요.</small></span><input type="checkbox" role="switch" class="switch" name="keep" checked /></label>
        <button type="button" class="link inline" data-login="manual">직접 로그인 (비밀번호 저장 안 함)</button>
        <div class="sheet-actions"><button type="button" class="btn" data-sheet="close">${adding ? '취소' : '나중에'}</button><button class="btn primary">${adding ? '저장하고 로그인' : '로그인'}</button></div>
      </form>`, { center: true });
    let going = false;
    $('#sheet').addEventListener('close', () => !going && resolve(), { once: true });
    const f = $<HTMLFormElement>('#login-form', $('#sheet'));
    const site = f.querySelector<HTMLSelectElement>('select[name=site]');
    if (adding) {
      // 키보드가 뜨거나 다음 칸으로 이동해도 고정된 저장 버튼 위에 입력칸을 둔다.
      const revealField = () => requestAnimationFrame(() => {
        const field = f.querySelector('.field :focus');
        field?.scrollIntoView({ block: 'center' });
      });
      f.addEventListener('focusin', revealField);
      window.visualViewport?.addEventListener('resize', revealField);
      $('#sheet').addEventListener('close', () => window.visualViewport?.removeEventListener('resize', revealField), { once: true });
    }
    if (site) site.onchange = () => {
      const uw = site.value === 'uiwang';
      $('[data-id-label]', f).textContent = uw ? '의왕시 도서관 아이디' : '안양시 통합회원 아이디';
      $('#uw-member-note', f).hidden = !uw;
      const input = $('[name=loginId]', f);
      if (uw) input.setAttribute('aria-describedby', 'uw-member-note');
      else input.removeAttribute('aria-describedby');
    };
    let checking = false;
    async function prepareAccount(fd: FormData) {
      if (!adding) return true;
      if (checking || !f.reportValidity()) return false;
      const selected = fd.get('site') === 'uiwang' ? 'uiwang' : 'anyang';
      checking = true;
      f.inert = true;
      const existing = await existingLibraryLogin(accounts(), selected, String(fd.get('loginId') ?? ''), savedLoginId);
      checking = false;
      f.inert = false;
      if (!f.closest('dialog[open]')) return false;
      if (existing) {
        if (await ask({
          title: '이미 등록된 계정이에요',
          body: `‘${existing.nickname}’ 계정으로 등록되어 있어요. 비밀번호는 계정 관리에서 변경할 수 있어요.`,
          ok: '계정 관리',
          cancel: '다시 입력',
        })) {
          f.reset();
          closeSheet();
          location.hash = '#settings?view=accounts';
        } else $('[name=loginId]', f).focus();
        return false;
      }
      acc.nickname = String(fd.get('nickname')).trim();
      if (selected === 'uiwang') acc.site = 'uiwang';
      else delete acc.site;
      repo.saveAccounts([...accounts(), acc]);
      saveAvatar(fd, id);
      repo.saveSettings({ activeAccountId: id });
      render();
      return true;
    }
    // 저장된 아이디를 채운다 (비밀번호가 바뀌었을 때 새 비밀번호만 넣으면 되게)
    if (isNative() && !adding)
      void savedLoginId(id).then((v) => {
        const input = f.elements.namedItem('loginId') as HTMLInputElement | null;
        if (v && input && !input.value) {
          input.value = v;
          (f.elements.namedItem('password') as HTMLInputElement | null)?.focus();
        }
      });
    /** forget: '로그인 유지'를 끄고 로그인 → 저장된 정보를 지운다. 아니면(직접 로그인 단추) 저장된 정보와 자동 로그인은 그대로 둔다 */
    const manual = async (forget: boolean) => {
      if (!(await prepareAccount(new FormData(f)))) return;
      going = true;
      f.reset();
      closeSheet();
      try {
        await loginInApp(id, siteOf(acc));
        if (forget) await removeAutoLogin(id);
        repo.updateAccount(id, { sessionState: 'ok', loginProblem: null, ...(forget ? { autoLogin: false } : {}) });
        await refreshAccount(id, true);
        // 직접 로그인이 됐으면 (보안문자·약관·비밀번호 변경을 풀었으면) 자동 로그인을 다시 허락한다
        if (!loggedInNow(id)) allowAutoLogin(id);
        loginResultSheet(id, acc.nickname, loggedInNow(id));
      } catch (e) {
        toast(`로그인 화면을 열지 못했어요: ${(e as Error).message}`);
      }
      resolve();
    };
    $('[data-login="manual"]', f).onclick = () => void manual(false);
    f.onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(f);
      const loginId = String(fd.get('loginId') ?? '').trim();
      const password = String(fd.get('password') ?? '');
      const keep = fd.get('keep') === 'on';
      if (!keep) return void manual(true);
      if (!loginId || !password) return toast('아이디와 비밀번호를 넣어 주세요');
      if (!(await prepareAccount(fd))) return;
      f.reset();
      going = true;
      closeSheet();
      try {
        // 같은 아이디 계정이 이미 있으면 그 계정으로 (새로 만들지 않음)
        id = await claimLibraryLogin(id, loginId);
        await saveAutoLogin(id, loginId, password);
        repo.updateAccount(id, { autoLogin: true });
        toast('로그인하는 중이에요');
        const fail = await autoLogin(id, false, siteOf(acc));
        if (fail) {
          repo.updateAccount(id, { sessionState: 'expired', loginProblem: nextLoginProblem(acc.loginProblem, 'expired', takeLoginProblem(id)), loginFail: fail });
          loginResultSheet(id, acc.nickname, `${fail}. 아이디·비밀번호를 확인하거나 도서관 로그인 화면에서 직접 해 보세요.`);
        } else {
          repo.updateAccount(id, { sessionState: 'ok' });
          await refreshAccount(id, true);
          loginResultSheet(id, acc.nickname, loggedInNow(id));
        }
      } catch (err) {
        toast(`로그인하지 못했어요: ${(err as Error).message}`);
      }
      resolve();
    };
  });
}

/**
 * 업데이트 뒤 처음 켰을 때: 로그인했던 계정을 차례로 조용히 다시 확인(세션이 끊겼으면 저장된 정보로 다시 로그인)하고,
 * 그래도 안 된 계정이 있으면 '업데이트로 로그인이 풀렸어요' 를 한 번 알린다. 계정마다 내 서재 한 번 (요청 적게).
 */
async function recheckAfterUpdate(): Promise<boolean> {
  const cur = await currentVersion();
  const prev = repo.settings().lastAppVersion;
  if (cur && prev !== cur) repo.saveSettings({ lastAppVersion: cur });
  if (!versionChanged(prev, cur, accounts().length > 0)) return false;
  const list = accountsToRecheck(accounts());
  for (const a of list) await refreshAccount(a.id, true);
  const n = updateLoginNotice(list.map((a) => a.id), accounts());
  if (n && (await ask({ title: n.title, body: n.body, ok: '다시 로그인', cancel: '나중에' }))) {
    for (const id of n.ids) await loginAccount(id);
  }
  return true;
}

let lastReadError: { id: string; message: string } | null = null;

/** 로그인 뒤 내 서재를 읽어 본 결과: 로그인 표시를 확인했으면 null, 아니면 이유 */
function loggedInNow(id: string): string | null {
  if (lastReadError?.id === id) return lastReadError.message;
  return accounts().find((a) => a.id === id)?.sessionState === 'ok'
    ? null
    : '로그인 화면은 지나갔지만 내 서재에서 로그인 표시(로그아웃 버튼)를 찾지 못했어요. 한 번 더 해 보고, 그래도 안 되면 설정의 디버그 기록을 보내 주세요';
}

// ---------- 모바일 회원증 (번호는 저장하지 않음: 열 때마다 읽고 팝업을 닫으면 버림) ----------
async function loadCard(acc: LibraryAccount): Promise<CardLoad> {
  if (!isNative()) {
    // 스크린샷용 미리보기: 지어낸 번호 (실제 계정 아님). 로그인 풀린 계정은 실패 화면
    await new Promise((r) => setTimeout(r, 400));
    const i = accounts().findIndex((a) => a.id === acc.id);
    return acc.sessionState === 'expired' ? { ok: false, reason: 'login', message: '로그인 화면에서 넘어가지 못했어요' } : { ok: true, number: siteOf(acc) === 'uiwang' ? 'UW00001234' : `110000${1234 + i}` };
  }
  if (!navigator.onLine) return { ok: false, reason: 'offline' };
  // 내 서재 갱신 중이면 끝날 때까지 기다린다 (쿠키 저장소가 하나라 계정을 동시에 못 바꿈)
  for (let t = 0; refreshing.size && t < 100; t++) await new Promise((r) => setTimeout(r, 300));
  try {
    const r = await withSession(acc, () => readMemberCard(acc));
    return r.number ? { ok: true, number: r.number } : { ok: false, reason: 'notFound' };
  } catch (e) {
    if (e instanceof SessionExpired) return { ok: false, reason: 'login', message: e.autoLoginFailed ?? '내 서재에서 다시 로그인해 주세요' };
    return { ok: false, reason: navigator.onLine ? 'error' : 'offline', message: '도서관 홈페이지가 답하지 않아요. 잠시 뒤 다시 해 주세요.' };
  }
}

function cardCtx(): CardCtx {
  return {
    accounts,
    esc,
    openSheet,
    native: isNative(),
    load: loadCard,
    openSite: async (acc) => {
      try {
        await openMyInfoInApp(acc);
      } catch (e) {
        toast(e instanceof SessionExpired ? (e.autoLoginFailed ?? '로그인이 필요해요') : '홈페이지를 열지 못했어요');
      }
    },
    symbology: (id) => repo.settings().cardSymbology?.[id] ?? 'code128',
    setSymbology: (id, k) => repo.saveSettings({ cardSymbology: { ...repo.settings().cardSymbology, [id]: k } }),
    icon,
  };
}

function refreshAccount(id: string, quiet = false): Promise<void> {
  const running = refreshJobs.get(id);
  if (running) return running;
  const job = refreshAccountNow(id, quiet).finally(() => refreshJobs.delete(id));
  refreshJobs.set(id, job);
  return job;
}

async function refreshAccountNow(id: string, quiet: boolean) {
  const acc = accounts().find((a) => a.id === id);
  if (!acc) return;
  refreshing.add(id);
  render();
  try {
    const r = await withSession(acc, () => readMyLibrary(acc, today()));
    repo.updateAccount(id, { status: r.status, sessionState: 'ok', sessionCheckedAt: new Date().toISOString(), loginProblem: nextLoginProblem(acc.loginProblem, 'ok', takeLoginProblem(id)) });
    if (lastReadError?.id === id) lastReadError = null;
    if (!quiet) toast(`${acc.nickname} 내 서재를 읽었어요`);
    void seedHistoryOnce(acc);
  } catch (e) {
    if (e instanceof SessionExpired) {
      markExpired(id, e);
      const problem = accounts().find((a) => a.id === id)?.loginProblem;
      // 비밀번호가 바뀌었거나 변경이 필요하면 그 계정에만 알림 (하루 한 번)
      if (problem && !acc.loginProblem && isNative()) {
        const n = loginProblemNotice(acc, problem, today());
        void Background.postNotice(noticePayload(n)).catch(() => {});
      }
      lastReadError = { id, message: `로그인이 풀렸어요: ${e.autoLoginFailed ?? ''}` };
      toast(`${acc.nickname}: 다시 로그인해 주세요 (${e.autoLoginFailed ?? '로그인이 풀렸어요'})`);
    } else {
      lastReadError = { id, message: `내 서재 읽기 실패: ${(e as Error).message}` };
      toast(`읽지 못했어요: ${(e as Error).message}`);
    }
  }
  refreshing.delete(id);
  render();
}

/** 가족 대출 이력을 홈페이지 '대출이력' 첫 쪽으로 처음 한 번 채운다 (계정마다, 실패하면 다음 실행 때 재시도) */
const historyAttempts = new Set<string>();
async function seedHistoryOnce(acc: LibraryAccount) {
  const key = acc.id;
  if (!isNative() || historyAttempts.has(key) || repo.historySeeded().includes(key)) return;
  historyAttempts.add(key);
  try {
    const past = await withSession(acc, () => readLoanHistory(acc));
    if (past === null) return;
    repo.markHistorySeeded(key);
    if (past.length) {
      repo.saveLoanHistory(seedLoanHistory(repo.loanHistory(), acc, past, today()));
      render();
    }
  } catch {
    /* 이력은 앞으로 내 서재를 읽을 때마다 쌓인다 */
  }
}

/** "오늘 07:10 갱신" (백그라운드 하루 한 번 + 앱에서 읽은 것 중 가장 최근) */
function syncLabel(): string {
  if (refreshing.size) return '갱신 중';
  const times = [repo.settings().lastSyncAt, ...accounts().map((a) => a.status?.fetchedAt)].filter((x): x is string => !!x).sort();
  const last = times.pop();
  if (!last) return '아직 안 읽음 · 당겨서 새로고침';
  const d = new Date(last);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const day = toIsoDate(d);
  const t = today();
  const label = day === t ? '오늘' : day === toIsoDate(new Date(Date.now() - 86400000)) ? '어제' : md(day);
  return `${label} ${hm} 갱신`;
}

/** 내 서재 맨 위에서 아래로 당기면 모든 계정을 다시 읽는다 */
let pullBound = false;
function bindPullRefresh() {
  if (pullBound || !nativeUi()) return;
  pullBound = true;
  let startY: number | null = null;
  window.addEventListener(
    'touchstart',
    (e) => {
      startY = currentTab() === 'records' && window.scrollY <= 0 && !$<HTMLDialogElement>('#sheet').open ? e.touches[0]!.clientY : null;
    },
    { passive: true },
  );
  window.addEventListener(
    'touchend',
    (e) => {
      if (startY == null) return;
      const dy = e.changedTouches[0]!.clientY - startY;
      startY = null;
      if (dy < 90 || refreshing.size) return;
      const list = accounts().filter((a) => a.sessionState === 'ok' || a.autoLogin);
      if (!list.length) return;
      toast('내 서재를 새로 읽어요');
      void (async () => {
        for (const a of list) await refreshAccount(a.id, true);
      })();
    },
    { passive: true },
  );
}

function renderRecords(view: HTMLElement) {
  document.body.classList.remove('has-action');
  const notices = repo.notices();
  const hasAccounts = nativeUi() && accounts().length > 0;
  view.innerHTML = `${tabHeader('내 서재', hasAccounts ? memberButton() : '')}
    ${nativeUi() ? `<div class="row-between sync-line">
      <span class="meta" aria-live="polite">${hasAccounts ? esc(syncLabel()) : ''}</span>
      <button class="icon-btn" data-act="add-account" aria-label="계정 추가" title="계정 추가">${icon('plus')}</button>
    </div>` : ''}
    ${missedRunHtml()}
    ${noticesHtml(notices)}
    ${nativeUi() ? accountsHtml() : `<p class="note">도서관 계정으로 대출·상호대차·예약 현황을 읽고 앱 안에서 신청하는 기능은 안드로이드 앱(APK)에서 돼요. 웹에서는 아래에 직접 기록해 두세요.</p>`}
    ${waitingHtml()}
    ${applyLogHtml()}
    ${manualRecordsHtml()}`;
  bindAccounts(view);
  bindManualRecords(view);
  bindNotices(view);
  view.querySelectorAll<HTMLButtonElement>('[data-jump]').forEach((button) => {
    button.onclick = () => view.querySelector(`[data-shelf="${button.dataset.jump}"]`)?.scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  });
  view.querySelector<HTMLElement>('[data-act="cards"]')?.addEventListener('click', () => openMemberCards(cardCtx()));
  view.querySelectorAll<HTMLElement>('[data-unwatch]').forEach((b) => {
    b.onclick = () => {
      repo.saveWatch(repo.watch().filter((w) => w.isbn13 !== b.dataset.unwatch));
      render();
    };
  });
  view.querySelectorAll<HTMLElement>('[data-wfind]').forEach((b) => {
    b.onclick = () => searchFor({ title: b.dataset.title ?? '', isbn13: b.dataset.wfind || null });
  });
  if (!bg.loaded) void loadBgStatus();
  view.querySelectorAll<HTMLElement>('[data-an="perm"]').forEach((b) => (b.onclick = () => void askNotifications(true)));
  bindPullRefresh();
  // 본 알림은 읽음으로 (이번 화면에선 새 알림 표시를 그대로 둔다)
  if (notices.some((n) => !n.read)) {
    repo.markNoticesRead();
    renderNav();
  }
}

// ---------- 알림함·놓친 자동 신청 ----------
const NOTICE_TARGET_LABEL: Record<string, string> = { libinfo: '도서관 정보', reading: '읽을 목록 보기', library: '내 서재', choices: '판 고르기', search: '책 보기', login: '로그인', academy: '커리큘럼 확인하기', purple: '퍼플 추천 보기', autorun: '결과 보기' };

function noticesHtml(list: Notice[]): string {
  if (!list.length) return '';
  const rows = list.slice(0, 8).map((n, i) => {
    const t = n.target.split(':')[0]!;
    const go = t !== 'library' && NOTICE_TARGET_LABEL[t] ? `<button class="link inline" data-notice="${i}">${NOTICE_TARGET_LABEL[t]}</button>` : '';
    return `<li class="${n.read ? '' : 'unread'}"><button class="notice-dismiss" data-dismiss="${i}" aria-label="${esc(n.title)} 알림 지우기">×</button><b>${esc(n.title)}</b><p class="meta">${esc(md(n.at))} · ${esc(n.text)}</p>${go}</li>`;
  });
  return `<section class="group"><div class="group-head"><h3>알림</h3><span class="meta num">${list.filter((n) => !n.read).length ? `새 알림 ${list.filter((n) => !n.read).length}` : ''}</span></div>
    <ul class="notice-list">${rows.join('')}</ul></section>`;
}

function bindNotices(view: HTMLElement) {
  const list = repo.notices();
  view.querySelectorAll<HTMLButtonElement>('[data-dismiss]').forEach((button) => {
    button.onclick = () => {
      const notice = list[Number(button.dataset.dismiss)];
      if (notice) repo.dismissNotice(notice);
      render();
    };
  });
  view.querySelectorAll<HTMLElement>('[data-notice]').forEach((b) => {
    b.onclick = () => openTarget(list[Number(b.dataset.notice)]?.target ?? '');
  });
  const run = view.querySelector<HTMLElement>('[data-act="run-weekly"]');
  if (run) run.onclick = () => void runWeeklyNow();
  const res = view.querySelector<HTMLElement>('[data-act="autorun-result"]');
  if (res) res.onclick = () => autorunResultSheet(res.dataset.week!);
}

let weeklyRunning = false;
/** 자동 신청 결과: 책마다 됐는지, 안 됐으면 이유와 직접 가서 빌릴 곳 */
function autorunResultSheet(id: string) {
  const findCover = coverLookup(repo);
  const ref = (r: AutoRunResult['rows'][number]): BookRowRef => {
    const item = repo.readingList().find((i) => i.id === r.itemId);
    return { title: r.title, isbn13: r.isbn13 ?? item?.isbn13, authors: item?.authors, cover: findCover(r.title, r.itemId) };
  };
  // id: 실행 시각(ranAt), 예전 알림은 주(week)
  const runs = repo.autoRuns<AutoRunResult>().filter((r) => !r.test);
  const run = runs.find((r) => r.ranAt === id) ?? runs.find((r) => r.week === id) ?? runs[0];
  if (!run) return toast('자동 신청 기록이 없어요');
  const isOk = (r: AutoRunResult['rows'][number]) => r.done === 'applied' || r.done === 'reserved' || r.done === 'unmanned';
  const ok = run.rows.filter(isOk);
  const rest = run.rows.filter((r) => !isOk(r));
  const others = runs.filter((r) => r !== run).slice(0, 5);
  const accName = (id?: string) => accounts().find((a) => a.id === id)?.nickname ?? '';
  const DONE: Record<string, string> = { failed: '안 됐어요', deferred: '다음 주로', walkIn: '직접 가서 빌리기', notice: '확인 필요', skipped: '건너뜀' };
  openSheet(`<h2>${md(run.week.slice(0, 10))} 주 자동 신청 결과</h2>
    <p class="meta">${ranAtText(run.ranAt)} 실행 · ${esc(run.summary)}</p>
    ${!run.rows.length && !run.week.endsWith(':error') ? emptyShelf('이번 주 신청할 책이 없어요') : ''}
    ${ok.length ? `<h3>신청됨 ${ok.length}권</h3><ul class="plain-list">${ok.map((r) => bookRow(ref(r), esc, { cls: 'result-book', sub: `<small class="meta">${r.done === 'reserved' ? '예약' : r.done === 'unmanned' ? '무인예약' : '상호대차'} · ${avatar(r.accountId,accName(r.accountId))}${esc(accName(r.accountId))}${r.libraryName ? ` · ${esc(r.libraryName)}` : ''}</small>` })).join('')}</ul>` : ''}
    ${
      rest.length
        ? `<h3>안 된 책 ${rest.length}권</h3><ul class="plain-list result-fail">${rest
            .map((r) => {
              const item = repo.readingList().find((i) => i.id === r.itemId);
              return bookRow(ref(r), esc, { cls: 'result-book', sub: `<span class="tag">${DONE[r.done] ?? ''}</span>
                <small class="meta">${esc(r.reason ?? r.note)}</small>
                ${r.guide ? `<p class="guide"><b>${esc(r.guide.text)}</b>${r.guide.detail ? `<small class="meta">${esc(r.guide.detail)}</small>` : ''}</p>` : ''}
                ${r.retryTo ? `<small class="meta">다음 신청일(${md(r.retryTo)} 주)에 다시 시도해요</small>` : ''}
                <div class="row wrap">${item ? `<button class="btn small" data-rr="retry" data-id="${esc(r.itemId)}">지금 다시 신청</button>` : ''}<a class="link inline" href="${esc(anyangSearchUrl(r.isbn13 ?? r.title))}" target="_blank" rel="noopener">홈페이지에서 보기 ${siteIcon()}</a></div>` });
            })
            .join('')}</ul>`
        : ''
    }
    ${others.length ? `<h3>지난 실행</h3><ul class="run-list">${others.map((r) => `<li><button class="link" data-run="${esc(r.ranAt)}">${ranAtText(r.ranAt)}</button><small class="meta">${esc(r.summary)}</small></li>`).join('')}</ul>` : ''}
    <div class="sheet-actions"><button class="btn" data-sheet="close">닫기</button></div>`);
  $('#sheet').querySelectorAll<HTMLElement>('[data-run]').forEach((b) => (b.onclick = () => autorunResultSheet(b.dataset.run!)));
  $('#sheet').querySelectorAll<HTMLElement>('[data-rr="retry"]').forEach((b) => {
    b.onclick = () => {
      const item = repo.readingList().find((i) => i.id === b.dataset.id);
      closeSheet();
      if (item) searchFor(item);
    };
  });
}

/** 실행 시각 "12/22 09:03" (폰 현지 시각) */
function ranAtText(iso: string): string {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function lastRunHtml(): string {
  if (!nativeUi()) return '';
  const run = repo.autoRuns<AutoRunResult>().find((r) => !r.test);
  if (!run) return '';
  const thisWeek = run.week.slice(0, 10) === weekStart(today());
  const fail = run.rows.filter((r) => r.done === 'failed' || r.done === 'walkIn' || r.done === 'notice').length;
  return `<button class="card result-link" data-act="autorun-result" data-week="${esc(run.ranAt)}"><b>${thisWeek ? '이번 주' : '지난'} 자동 신청 결과</b><span class="meta">${ranAtText(run.ranAt)} · ${esc(run.summary)}${fail ? ` · 안 된 책 ${fail}권 안내` : ''}</span></button>`;
}

function missedRunHtml(): string {
  if (!nativeUi() || !weeklyMissed(repo, today(), routineWeekday())) return lastRunHtml();
  return `<section class="card routine-card"><p><b>이번 주 자동 신청이 아직 안 됐어요</b></p>
    <p class="meta">폰이 꺼져 있었거나 절전 때문에 못 돌았을 수 있어요</p>
    <button class="btn primary" data-act="run-weekly" ${weeklyRunning ? 'disabled' : ''}>${weeklyRunning ? '신청하는 중' : '지금 신청하기'}</button></section>`;
}

/** 신청하는 동안 다른 앱으로 갔을 수 있어 성공·실패 모두 폰 알림으로도 (알림함엔 읽음으로) */
function notifyRun(n: Notice) {
  repo.addNotices([{ ...n, read: true }]);
  if (isNative()) void Background.postNotice(noticePayload(n)).catch(() => {});
}

/** 놓친 주간 자동 신청을 앱 화면에서 바로 (켠 계정만) */
async function runWeeklyNow() {
  if (weeklyRunning) return;
  if (!(await ask({ title: '이번 주 책을 지금 신청할까요?', body: '자동 신청을 켠 계정으로 보내요', ok: '지금 신청' }))) return;
  weeklyRunning = true;
  render();
  try {
    const base = repo.settings().apiBase || ((window as { LIBRARY_LOAN_API?: string }).LIBRARY_LOAN_API ?? '');
    const input = weeklyInputFrom(repo, today(), base);
    const result = await runWeekly(input, (q) => api.availability(q));
    saveAutoRun(repo, result, { holdings: result.holdings });
    recordApplied(appliedBooks(result, accounts(), input.pickupId, today(), libInfo));
    notifyRun(noticeForRun(result, accounts(), input.pickupId, today(), `auto:${result.week}:r:app`, libInfo));
    weeklyRunning = false;
    render();
    autorunResultSheet(result.ranAt);
  } catch (e) {
    toast(`자동 신청 중 문제가 생겼어요: ${(e as Error).message}`);
    const n = runErrorNotice(today(), (e as Error).message);
    saveFailedRun(repo, today(), n.title);
    notifyRun(n);
  } finally {
    weeklyRunning = false;
    render();
  }
}

/** 알림·링크가 가리키는 화면으로 */
function openTarget(target: string) {
  const [kind, arg] = [target.split(':')[0], target.slice(target.indexOf(':') + 1)];
  if (kind === 'reading' || kind === 'choices') location.hash = '#reading?view=list';
  else if (kind === 'academy') openAcademy(arg);
  else if (kind === 'purple') {
    showAcademyTab('purple');
    location.hash = '#reading';
    render();
  }
  else if (kind === 'libinfo') {
    location.hash = '#libraries';
    libInfoSheet(arg);
  }
  else if (kind === 'autorun') {
    location.hash = '#records';
    autorunResultSheet(arg);
  }
  else if (kind === 'library') location.hash = '#records';
  else if (kind === 'book') {
    // 알림의 책 이력: 한 권이면 바로, 여러 권이면 고르기
    const titles = arg.split('|').filter(Boolean);
    const itemOf = (t: string) => repo.readingList().find((i) => i.title.trim() === t.trim()) ?? repo.readingList().find((i) => sameTitle(i.title, t)) ?? ({ id: '', title: t, order: 0 } as ReadingItem);
    if (titles.length === 1) timelineSheet(itemOf(titles[0]!));
    else if (titles.length) {
      openSheet(`<h2>어느 책 이력을 볼까요</h2><div class="stack">${titles.map((t, i) => `<button class="btn" data-bt="${i}">${esc(t)}</button>`).join('')}</div><div class="sheet-actions"><button class="btn" data-sheet="close">닫기</button></div>`);
      $('#sheet').querySelectorAll<HTMLElement>('[data-bt]').forEach((b) => (b.onclick = () => timelineSheet(itemOf(titles[Number(b.dataset.bt)]!))));
    }
  }
  else if (kind === 'accounts') location.hash = '#settings?view=accounts';
  else if (kind === 'login') {
    location.hash = '#records';
    if (accounts().some((a) => a.id === arg)) void loginAccount(arg);
  } else if (kind === 'search' && arg) {
    const w = repo.watch().find((x) => x.isbn13 === arg);
    searchFor({ title: w?.title ?? arg, isbn13: arg });
  }
}

/** 가족 링크가 열 주소 (웹앱 주소. 앱에서는 서버 주소) */
function webBase(): string {
  if (!isNative()) return `${location.origin}${location.pathname.replace(/[^/]*$/, '')}`;
  return repo.settings().apiBase || ((window as { LIBRARY_LOAN_API?: string }).LIBRARY_LOAN_API ?? 'https://library-loan.deciduous-carver.workers.dev');
}

let linkOpened: { isbn13: string | null; title: string } | null = null;
function openBookLink(href: string) {
  const link = parseBookLink(href);
  if (!link) return;
  linkOpened = link;
  searchFor({ title: link.title || link.isbn13 || '', isbn13: link.isbn13 });
}

/** 앱(APK): 알림을 눌러 열었거나 가족 링크(libraryloan://book)·회원증 바로가기(libraryloan://card)로 열린 경우 */
async function takeLaunch() {
  if (!isNative()) return;
  try {
    const l = await Background.takeLaunch();
    if (l.link && openCardLink(cardCtx(), l.link)) return; // 앱 아이콘 길게 누르기 → 회원증
    if (l.link) openBookLink(l.link);
    else if (l.notice) openTarget(l.notice);
    else if (l.image) {
      location.hash = '#reading?view=list';
      void batchFromPhoto(null, true);
    } else if (l.text) {
      location.hash = '#reading?view=list';
      batchInputSheet(l.text);
    }
  } catch {
    /* 이전 버전 플러그인 */
  }
}

function accountsHtml(): string {
  const list = accounts();
  const acc = activeAccount();
  if (!acc) return `<section class="group">${emptyShelf('오른쪽 위 + 버튼으로 도서관 계정을 추가해 주세요')}</section>`;
  const chips = (['anyang', 'uiwang'] as const).map((site) => {
    const members = list.filter((a) => siteOf(a) === site);
    if (!members.length) return '';
    const label = site === 'anyang' ? '안양' : '의왕';
    const buttons = members.map((a) => {
      const name = esc(`${a.nickname} · ${label}`);
      return `<button class="chip" data-acc="pick" data-id="${esc(a.id)}" aria-pressed="${a.id === acc.id}" aria-label="${name}" title="${name}">${avatar(a.id, a.nickname, 32)}</button>`;
    }).join('');
    return `<div class="row" role="group" aria-label="${label}"><span class="meta small">${label}</span>${buttons}</div>`;
  }).join('');
  const st = acc.status;
  const q = st ? accountQuota(st, today(), rulesOf(acc)) : null;
  const r = config.rules;
  const busy = refreshing.has(acc.id);
  const session =
    acc.sessionState === 'ok'
      ? `<span class="meta">로그인됨${st ? ` · ${new Date(st.fetchedAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} 읽음` : ''}${acc.autoLogin ? `<small class="small" data-login-id="${esc(acc.id)}"></small>` : ''}</span>`
      : acc.sessionState === 'expired'
        ? '<span class="warn-line">로그인이 끊겼어요</span>'
        : '<span class="meta">아직 로그인 안 함</span>';
  return `<div class="chips shelf-accounts" role="group" aria-label="도서관 계정">${chips}</div>
    <section class="card account">
      <div class="row-between"><h2><button class="edit-avatar" type="button" data-acc="avatar" data-id="${esc(acc.id)}" aria-label="${esc(acc.nickname)} 가족 아이콘 변경">${avatar(acc.id, acc.nickname, 48)}${icon('pencil')}</button>${esc(acc.nickname)}</h2>${session}</div>
      ${
        q && siteOf(acc) === 'uiwang'
          ? uwFiguresHtml(st!, q)
          : q
          ? `<div class="big-figures">
              <button class="fig coral" data-jump="loans"><b class="num">${countText(st!, 'loans', q.loans)}<small>/${r.loanMax}</small></b><span>빌린 책</span></button>
              <button class="fig main" data-jump="interloans"><b class="num">${countText(st!, 'interloans', q.activeInterloans)}<small>/${r.interloanMax}</small></b><span>상호대차</span></button>
              <button class="fig lemon" data-jump="reservations"><b class="num">${countText(st!, 'reservations', q.activeReservations)}<small>/${r.reservationMax}</small></b><span>예약</span></button>
            </div>
            <p class="meta">${leftText(st!, q)} 더 할 수 있어요 (상호대차는 대출 ${r.loanMax}권 한도에 포함)</p>
            ${[...new Set([...q.interloanBlocks, ...q.reservationBlocks])].map((b) => `<p class="block-line">${esc(b)}</p>`).join('')}`
          : ''
      }
      <div class="row wrap">
        ${acc.sessionState === 'ok' ? `<button class="btn small" data-acc="refresh" data-id="${acc.id}" ${busy ? 'disabled' : ''}>${icon('refresh')} ${busy ? '읽는 중' : '내 서재 다시 읽기'}</button>` : `<button class="btn small primary" data-acc="login" data-id="${acc.id}">도서관 로그인</button>`}
      </div>
      ${acc.sessionState === 'ok' ? (siteOf(acc) === 'uiwang' ? `<div class="row wrap"><button class="link inline" data-acc="site-reservations" data-id="${acc.id}">홈페이지 예약 현황 ${siteIcon()}</button><button class="link inline" data-acc="site-loans" data-id="${acc.id}">대출 현황 ${siteIcon()}</button></div>` : `<div class="row wrap"><button class="link inline" data-acc="site-interloans" data-id="${acc.id}">홈페이지 상호대차 조회·취소 ${siteIcon()}</button><button class="link inline" data-acc="site-reservations" data-id="${acc.id}">예약 현황 ${siteIcon()}</button></div>`) : ''}
      <label class="auto-login sw">
        <span>자동 로그인<small class="meta">${acc.autoLogin ? '로그인이 끊기면 앱이 다시 로그인해요' : '켜면 로그인이 끊겨도 다시 안 해도 돼요'}</small></span>
        <input type="checkbox" role="switch" class="switch" data-acc-sw="${acc.autoLogin ? 'auto-off' : 'auto-on'}" data-id="${acc.id}" ${acc.autoLogin ? 'checked' : ''} />
      </label>
      ${autoApplyRowHtml(acc)}
    </section>
    ${st ? myLibraryListsHtml(st, acc) : ''}
    ${lastReadError?.id === acc.id ? `<p class="block-line">${esc(lastReadError.message)} <button class="link inline" data-acc="diag">${icon('copy')} 문제 내용 복사</button></p>` : ''}
    <div class="row wrap"><button class="link danger" data-acc="remove" data-id="${acc.id}">${esc(acc.nickname)} 계정을 이 폰에서 지우기</button></div>`;
}

/** 의왕 계정: 빌린 책(도서관마다 5권)·무인예약(1인 3권)·예약(1인 2권). 규정은 config/rules.json uiwang 칸 */
function uwFiguresHtml(st: NonNullable<LibraryAccount['status']>, q: ReturnType<typeof accountQuota>): string {
  const r = UIWANG_RULES;
  const blocks = [...new Set([...q.reservationBlocks, ...q.unmannedBlocks, ...q.fullLibraries.map((n) => `${n}은(는) 대출 한도 ${r.loanMax}권이 찼어요`)])];
  return `<div class="big-figures">
      <button class="fig coral" data-jump="loans"><b class="num">${countText(st, 'loans', st.loans.length)}</b><span>빌린 책</span></button>
      <button class="fig main" data-jump="interloans"><b class="num">${countText(st, 'reservations', q.activeUnmanned)}<small>/${r.unmannedMax}</small></b><span>무인예약</span></button>
      <button class="fig lemon" data-jump="reservations"><b class="num">${countText(st, 'reservations', q.activeReservations)}<small>/${r.reservationMax}</small></b><span>예약</span></button>
    </div>
    <p class="meta">의왕시 도서관 계정 · 도서관마다 ${r.loanMax}권 ${r.loanDays}일 · 한 번 ${r.renewDays}일 연장</p>
    ${blocks.map((b) => `<p class="block-line">${esc(b)}</p>`).join('')}`;
}

/** 계정별 주간 자동 신청 (기본 꺼짐). 켜려면 로그인 유지 + 앱에서 실제 신청 성공 한 번 */
function autoApplyRowHtml(acc: LibraryAccount): string {
  const s = repo.settings();
  const a = { ...DEFAULT_AUTO_APPLY, ...s.autoApply[acc.id] };
  const block = canEnableAutoApply(acc, repo.applyLog());
  if (siteOf(acc) === 'uiwang')
    return `<label class="auto-login auto-apply sw">
      <span>무인예약 자동 신청<small class="meta">${
        a.enabled ? `${esc(weekdayName(routineWeekday()))}요일·다시 확인 때 안양에 없는 이번 주 책을 내손·글로벌 무인예약으로 신청해요` : block ? esc(block) : '안양에서 못 받는 읽을 목록 책을 의왕 무인예약으로 대신 신청해요 (기본 꺼짐)'
      }</small></span>
      <input type="checkbox" role="switch" class="switch" data-acc-sw="${a.enabled ? 'aa-off' : 'aa-on'}" data-id="${acc.id}" ${a.enabled ? 'checked' : ''} ${!a.enabled && block ? 'disabled' : ''} />
    </label>${a.enabled ? notifOffHtml() : ''}`;
  const members = repo.memberOptions(acc.id);
  return `<label class="auto-login auto-apply sw">
      <span>매주 자동 신청<small class="meta">${
        a.enabled
          ? `${esc(weekdayName(routineWeekday()))}요일 ${s.notify.hour}시에 이번 주 책을 한 번에 최대 ${a.maxPerRun}권 신청해요`
          : block
            ? esc(block)
            : '신청 요일 아침에 이번 주 책을 앱이 대신 신청해요'
      }</small></span>
      <input type="checkbox" role="switch" class="switch" data-acc-sw="${a.enabled ? 'aa-off' : 'aa-on'}" data-id="${acc.id}" ${a.enabled ? 'checked' : ''} ${!a.enabled && block ? 'disabled' : ''} />
    </label>
    ${
      a.enabled
        ? `<div class="auto-apply-opts">
      ${notifOffHtml()}
      <label class="field"><span>한 번에 최대</span><select data-aa="maxPerRun" data-id="${acc.id}">${[1, 2, 3].map((n) => `<option value="${n}" ${n === a.maxPerRun ? 'selected' : ''}>${n}권</option>`).join('')}</select></label>
      <p class="meta">안양에 모두 대출중이면 예약하지 않고, 반납예정일 다음 날부터 다시 확인해서 대출가능해지면 바로 신청해요</p>
      ${
        members.length > 1
          ? `<label class="field"><span>누구 이름으로</span><select data-aa="member" data-id="${acc.id}"><option value="">도서관 화면 기본값 (본인)</option>${members
              .map((m) => `<option value="${esc(m.value)}" ${m.value === a.member ? 'selected' : ''}>${esc(m.label)}</option>`)
              .join('')}</select></label>`
          : ''
      }
      <p class="meta">신청 직전에 소장 상태를 다시 확인하고, 한도·연체·정지·가족 중복을 지켜요. 결과는 알림 한 건으로 알려 드려요. 취소는 아래 목록의 '신청 취소'로 해요</p>
    </div>`
        : ''
    }`;
}

function setAutoApply(id: string, patch: Partial<AutoApplySettings>) {
  const s = repo.settings();
  repo.saveSettings({ autoApply: { ...s.autoApply, [id]: { ...DEFAULT_AUTO_APPLY, ...s.autoApply[id], ...patch } } });
  resyncSchedule();
  render();
}

// 로그인 뒤에만 보이는 전송 폼은 추측하지 않고 해당 계정의 대출현황에서 처리한다.
function renewLink(acc: LibraryAccount, loan: NonNullable<LibraryAccount['status']>['loans'][number]) {
  const reason = loan.renewReason || renewInfo(loan, today(), rulesOf(acc)).block;
  if (reason) return `<span class="lib-sub renew-note">${esc(reason)}</span>`;
  return nativeUi() && acc.sessionState === 'ok'
    ? `<button class="link inline lib-act" data-acc="site-loans" data-id="${esc(acc.id)}" aria-label="${esc(loan.title)} 반납연기 (도서관 대출현황)">반납연기 ${siteIcon()}</button>`
    : '';
}

function myLibraryListsHtml(st: NonNullable<LibraryAccount['status']>, acc: LibraryAccount): string {
  const thumb = shelfCovers(repo, esc);
  const t = today();
  if (siteOf(acc) === 'uiwang') return uwListsHtml(st, acc);
  // 홈페이지 버튼과 같은 동작 (앱에서만, 로그인됐을 때만). 누르면 한 번 묻고 보낸다
  const can = nativeUi() && acc.sessionState === 'ok';
  const btn = (kind: ActionKind, title: string, label: string) =>
    can ? `<button class="link inline lib-act" data-my="${kind}" data-id="${acc.id}" data-title="${esc(title)}">${label}</button>` : '';
  const pages = { loans: 'site-loans', interloans: 'site-interloans', reservations: 'site-reservations' } as const;
  // 목록을 못 읽었으면 '0건' 대신 못 읽었다고 하고 홈페이지 화면(앱 안, 로그인 유지)으로
  const sec = (key: keyof typeof pages, title: string, items: string[], empty: string) =>
    st.unreadable?.includes(key) && !items.length
      ? `<section class="group" data-shelf="${key}"><div class="group-head"><h3>${title}</h3></div>
          <ul class="lib-list"><li class="lib-row empty">목록을 읽지 못했어요 <button class="link inline" data-acc="${pages[key]}" data-id="${acc.id}">홈페이지에서 보기 ${siteIcon()}</button></li></ul></section>`
      : `<section class="group" data-shelf="${key}"><div class="group-head"><h3>${title}</h3><span class="meta num">${items.length}</span></div>${st.unreadable?.includes(key) && st[key].length ? '<p class="meta">이번엔 목록을 못 읽어 지난번 내용이에요</p>' : ''}
          <ul class="lib-list">${items.join('') || `<li class="lib-row empty">${emptyShelf(empty)}</li>`}</ul></section>`;
  // 앱에서 방금 신청했는데 홈페이지 목록에 아직 없는 책 (최근 7일)
  const since = new Date(Date.now() - 7 * 864e5).toISOString();
  const listed = titleFinder([...st.interloans, ...st.reservations].map((x) => x.title));
  const tags = sourceTagger(repo);
  const reads = readMarker(repo, esc);
  const lent = loanBooks(acc);
  const pending = repo
    .applyLog()
    .filter((e) => e.accountId === acc.id && e.ok && !e.test && e.at > since && !listed(e.title));
  const pendingRow = (kind: 'interloan' | 'reservation') =>
    pending
      .filter((e) => e.kind === kind)
      .map((e) => `<li class="lib-row shelf-row">${thumb(e.title)}<span class="lib-name">${esc(e.title)}</span><span class="lib-state none">앱에서 신청함</span><span class="lib-sub">${md(localDay(e.at))} · 홈페이지 목록에는 아직 안 보여요</span></li>`);
  return [
    sec(
      'loans',
      '대출 중',
      st.loans.map((l) => {
        const late = l.overdueDays > 0 || (l.dueDate && l.dueDate < t);
        return `<li class="lib-row shelf-row">${thumb(l.title, undefined, l)}${bookTitleBtn(l.title, lent(l))}<span class="lib-state ${late ? 'late' : ''}">${late ? `연체 ${l.overdueDays}일` : `반납 ${md(l.dueDate)}${l.dueDate ? ` · ${dLabel(t, l.dueDate)}` : ""}`}</span><span class="lib-sub">${l.library ? esc(l.library) : ''}${tags(l)}</span>${reads(lent(l))}${renewLink(acc, l)}</li>`;
      }),
      '빌린 책이 없어요',
    ),
    sec(
      'interloans',
      '상호대차',
      [...pendingRow('interloan'), ...st.interloans.filter((i) => i.active).map((i) => `<li class="lib-row shelf-row">${thumb(i.title)}${bookTitleBtn(i.title)}<span class="lib-state busy">${esc(i.status ?? '진행 중')}</span><span class="lib-sub">${esc([i.from, i.to].filter(Boolean).join(' → '))}${i.requestedAt ? ` · ${md(i.requestedAt)} 신청` : ''}${tags(i)}</span>${/도착|대출|비치/.test(i.status ?? '') ? '' : btn('cancelInterloan', i.title, '신청 취소')}</li>`)],
      '진행 중인 상호대차가 없어요',
    ),
    sec(
      'reservations',
      '예약',
      [...pendingRow('reservation'), ...st.reservations.filter((r) => r.active).map((r) => `<li class="lib-row shelf-row">${thumb(r.title)}${bookTitleBtn(r.title)}<span class="lib-state busy">${esc(r.status ?? '예약 중')}</span>${r.library ? `<span class="lib-sub">${esc(r.library)}</span>` : ''}${btn('cancelReservation', r.title, '예약 취소')}</li>`)],
      '예약한 책이 없어요',
    ),
  ].join('');
}

/**
 * 의왕 계정 내 서재: 대출 중(반납 연기), 무인예약(기기에 들어감·보관 기한, 넣기 전 취소), 예약(취소).
 * 버튼은 안양과 같은 흐름(myAction): 화면 읽기 → 한 번 묻기 → 보내기. 앱이 못 따라 하면 그 홈페이지 화면을 앱 안에서 연다.
 */
function uwListsHtml(st: NonNullable<LibraryAccount['status']>, acc: LibraryAccount): string {
  const thumb = shelfCovers(repo, esc);
  const t = today();
  const un = st.reservations.filter((r) => r.active && r.unmanned);
  const tags = sourceTagger(repo);
  const reads = readMarker(repo, esc);
  const lent = loanBooks(acc);
  const rv = st.reservations.filter((r) => r.active && !r.unmanned);
  const can = nativeUi() && acc.sessionState === 'ok';
  const site = (act: string, label: string) => (can ? `<button class="link inline lib-act" data-acc="${act}" data-id="${acc.id}">${label} ${siteIcon()}</button>` : '');
  const btn = (kind: ActionKind, title: string, label: string) => (can ? `<button class="link inline lib-act" data-my="${kind}" data-id="${acc.id}" data-title="${esc(title)}">${label}</button>` : '');
  const sec = (key: string, title: string, items: string[], empty: string, unread = false) =>
    `<section class="group" data-shelf="${key}"><div class="group-head"><h3>${title}</h3>${unread && !items.length ? '' : `<span class="meta num">${items.length}</span>`}</div>${unread && items.length ? '<p class="meta">이번엔 목록을 못 읽어 지난번 내용이에요</p>' : ''}
      <ul class="lib-list">${items.join('') || `<li class="lib-row empty">${unread ? `목록을 읽지 못했어요 ${site(key === 'loans' ? 'site-loans' : 'site-reservations', '홈페이지에서 보기')}` : emptyShelf(empty)}</li>`}</ul></section>`;
  const loanRow = (l: (typeof st.loans)[number]) => {
    const late = l.overdueDays > 0 || (l.dueDate != null && l.dueDate < t);
    return `<li class="lib-row shelf-row">${thumb(l.title, undefined, l)}${bookTitleBtn(l.title, lent(l))}<span class="lib-state ${late ? 'late' : ''}">${late ? `연체 ${l.overdueDays}일` : `반납 ${md(l.dueDate)}${l.dueDate ? ` · ${dLabel(t, l.dueDate)}` : ''}`}</span><span class="lib-sub">${l.library ? esc(l.library) : ''}${tags(l)}</span>${reads(lent(l))}${renewLink(acc, l)}</li>`;
  };
  const unRow = (r: (typeof un)[number]) => {
    const state = unmannedState(r.status);
    const until = r.pickupBy ?? (state === 'loaded' ? unmannedPickupUntil(r.reservedAt && r.reservedAt > t ? r.reservedAt : t) : null);
    return `<li class="lib-row shelf-row">${thumb(r.title)}${bookTitleBtn(r.title)}<span class="lib-state ${state === 'loaded' ? 'ok' : 'busy'}">${state === 'loaded' ? '기기에 있어요' : esc(r.status ?? '신청함')}</span>
      <span class="lib-sub">${esc(r.library ?? '')}${until && state === 'loaded' ? ` · ${md(until)} 17시까지` : ''}${state === 'requested' ? ' · 기기에 넣기 전엔 취소할 수 있어요' : ''}</span>${state === 'requested' ? btn('cancelUnmanned', r.title, '무인예약 취소') : ''}</li>`;
  };
  return [
    sec('loans', '대출 중', st.loans.map(loanRow), '빌린 책이 없어요', st.unreadable?.includes('loans')),
    sec('interloans', '무인예약', un.map(unRow), '무인예약한 책이 없어요', st.unreadable?.includes('reservations')),
    sec('reservations', '예약', rv.map((r) => `<li class="lib-row shelf-row">${thumb(r.title)}${bookTitleBtn(r.title)}<span class="lib-state busy">${esc(r.status ?? '예약 중')}</span>${r.library ? `<span class="lib-sub">${esc(r.library)}${r.pickupBy ? ` · ${md(r.pickupBy)}까지 찾아가기` : ''}</span>` : ''}${btn('cancelReservation', r.title, '예약 취소')}</li>`), '예약한 책이 없어요', st.unreadable?.includes('reservations')),
  ].join('');
}

function bindAccounts(view: HTMLElement) {
  const login = view.querySelector<HTMLElement>('[data-login-id]');
  if (login && isNative()) void savedLoginId(login.dataset.loginId!).then((value) => {
    if (value && login.isConnected) login.textContent = value;
  });
  view.querySelectorAll<HTMLElement>('[data-my]').forEach((b) => {
    b.onclick = () => void myAction(b.dataset.id!, b.dataset.my as ActionKind, b.dataset.title ?? '', b as HTMLButtonElement);
  });
  view.querySelectorAll<HTMLSelectElement>('[data-aa]').forEach((el) => {
    el.onchange = () => {
      const k = el.dataset.aa!;
      const v = k === 'maxPerRun' ? Number(el.value) : k === 'member' ? el.value || null : el.value;
      setAutoApply(el.dataset.id!, { [k]: v } as Partial<AutoApplySettings>);
    };
  });
  view.querySelector<HTMLElement>('[data-act=add-account]')?.addEventListener('click', () => addLibraryAccount('anyang'));
  view.querySelectorAll<HTMLInputElement>('[data-acc-sw]').forEach((el) => {
    el.onchange = () => {
      accountAction(el.dataset.accSw!, el.dataset.id!);
      render();
    };
  });
  view.querySelectorAll<HTMLElement>('[data-acc]').forEach((b) => {
    let held = false;
    b.onclick = (e) => {
      if (!held || !e.detail) void accountAction(b.dataset.acc!, b.dataset.id!);
    };
    if (b.dataset.acc !== 'pick') return;
    let timer: number;
    b.onpointerdown = (e) => {
      held = false;
      if (!e.isPrimary || e.button !== 0) return;
      timer = window.setTimeout(() => {
        held = true;
        if (b.isConnected) toast(b.title);
      }, 500);
    };
    b.onpointerup = b.onpointerleave = b.onpointercancel = () => clearTimeout(timer);
    b.oncontextmenu = (e) => e.preventDefault();
  });
  const strip = view.querySelector<HTMLElement>('.shelf-accounts');
  const selected = strip?.querySelector<HTMLElement>('[aria-pressed=true]');
  if (strip && selected && selected.getBoundingClientRect().right > strip.getBoundingClientRect().right) {
    strip.scrollLeft = selected.getBoundingClientRect().right - strip.getBoundingClientRect().right;
  }
}

async function accountAction(act: string, id: string): Promise<void> {
  if (act === 'avatar') {
    const acc = accounts().find((a) => a.id === id);
    if (!acc) return;
    openSheet(`<h2>${esc(acc.nickname)} 가족 아이콘</h2>
      <form id="edit-family" data-family-name="${esc(acc.nickname)}">
        ${avatarPicker(id, acc.nickname, 'sheet')}
        <div class="sheet-actions one"><button type="button" class="btn" data-sheet="close">닫기</button></div>
      </form>`, { center: true });
    const form = $<HTMLFormElement>('#edit-family', $('#sheet'));
    form.onclick = (e) => {
      if (!(e.target instanceof HTMLInputElement) || e.target.name !== 'avatar') return;
      saveAvatar(new FormData(form), id);
      closeSheet();
      render();
      $('.edit-avatar').focus({ preventScroll: true });
    };
    return;
  }
  if (act === 'pick') {
    repo.saveSettings({ activeAccountId: id });
    render();
  }
  if (act === 'refresh') void refreshAccount(id);
  if (act === 'login') void loginAccount(id);
  if (act === 'auto-on') void turnOnAutoLogin(id);
  if (act === 'site-interloans' || act === 'site-reservations' || act === 'site-loans') {
    const a = accounts().find((x) => x.id === id);
    const uw = siteOf(a) === 'uiwang';
    const url = act === 'site-interloans' ? ANYANG_MYPAGE.interloans : act === 'site-loans' ? (uw ? UW_PAGES.loans : ANYANG_MYPAGE.loans) : uw ? UW_PAGES.reservations : ANYANG_MYPAGE.reservations;
    // 로그인된 세션을 그대로 쓰는 앱 안 브라우저로 연다 (밖의 브라우저는 로그인이 안 돼 있다). 닫으면 내 서재를 다시 읽는다
    if (a)
      void openPopupInApp(a, url).then(
        () => refreshAccount(id, true),
        (e) => toast(e instanceof SessionExpired ? `다시 로그인해 주세요 (${e.autoLoginFailed ?? '로그인이 풀렸어요'})` : `화면을 열지 못했어요: ${(e as Error).message}`),
      );
  }
  if (act === 'diag' && lastReadError) void copyDiagnostic(lastReadError.message);
  if (act === 'aa-on') {
    const a = accounts().find((x) => x.id === id);
    const block = a ? canEnableAutoApply(a, repo.applyLog()) : '계정이 없어요';
    if (block) return void toast(block);
    const question = siteOf(a) === 'uiwang' ? `${a!.nickname}: 안양에서 못 받는 이번 주 읽을 목록 책을 의왕 내손·글로벌 무인예약으로 앱이 대신 신청할까요? 결과는 알림으로 알려 드려요` : `${a!.nickname}: 매주 ${weekdayName(routineWeekday())}요일 아침에 이번 주 책을 앱이 대신 신청할까요? 결과는 알림으로 알려 드려요`;
    if (!(await ask({ title: `${a!.nickname} 자동 신청을 켤까요?`, body: question, ok: '켜기' }))) return;
    setAutoApply(id, { enabled: true });
    void askNotifications();
  }
  if (act === 'aa-off') setAutoApply(id, { enabled: false });
  if (act === 'auto-off') {
    void removeAutoLogin(id);
    repo.updateAccount(id, { autoLogin: false });
    toast('자동 로그인을 끄고 저장된 로그인 정보를 지웠어요');
    render();
  }
  if (act === 'remove') {
    const a = accounts().find((x) => x.id === id);
    if (!a || !(await ask({ title: `${a.nickname} 계정을 이 폰에서 지울까요?`, body: '도서관 회원 탈퇴가 아니에요. 저장된 로그인 정보도 지워요', ok: '지우기', danger: true }))) return;
    forgetAvatar(id);
    repo.saveAccounts(accounts().filter((x) => x.id !== id));
    repo.forgetLoanHistory(id);
    if (isNative()) {
      void forgetSession(id);
      void removeAutoLogin(id);
    }
    render();
  }
}

/** 반납 연기·상호대차 취소·예약 취소: 화면 읽기(조회) → 한 번 확인 → 보내기 → 내 서재 다시 읽기 */
async function myAction(id: string, kind: ActionKind, title: string, button: HTMLButtonElement) {
  const acc = accounts().find((x) => x.id === id);
  if (!acc || button.disabled) return;
  const name = ACTION_NAMES[kind];
  button.disabled = true;
  button.textContent = '확인하는 중';
  try {
    const prep = await withSession(acc, () => prepareAction(acc, kind, title));
    if (!prep.ok) {
      // 앱이 홈페이지 버튼을 그대로 따라 하지 못함 → 그 화면을 앱 안에서 열어 직접 누르게
      if (await ask({ title: `앱에서 바로 ${name}를 못 했어요`, body: `${prep.reason}\n홈페이지 화면을 앱 안에서 열어 직접 할 수 있어요`, ok: '홈페이지 열기', cancel: '닫기' })) {
        await openPopupAndWait(acc, prep.pageUrl);
        await refreshAccount(id, true);
      }
      return;
    }
    const req = prep.request;
    const siteAsk = req.confirmText ? `\n홈페이지 안내: ${req.confirmText}` : '';
    // 반납연기: 연장하면 바뀌는 반납일 (규정을 아는 도서관만: 의왕 7일)
    const loan = kind === 'renew' ? acc.status?.loans.find((l) => l.title === title) : null;
    const newDue = loan ? renewInfo(loan, today(), rulesOf(acc)).newDue : null;
    const dueLine = loan?.dueDate && newDue ? `반납일이 ${md(loan.dueDate)} → ${md(newDue)}로 바뀌어요 (한 번만 할 수 있어요)` : '';
    const where = siteOf(acc) === 'uiwang' ? '의왕시 도서관' : '안양시 도서관';
    if (!(await ask({ title: `'${title}' ${name}할까요?`, body: [`${acc.nickname} · ${where}`, dueLine, siteAsk.trim()].filter(Boolean).join('\n'), ok: name }))) return;
    button.textContent = '보내는 중';
    const res = await withSession(acc, () => runAction(acc, req));
    toast(res.ok ? `${name} 했어요${res.message ? `: ${res.message}` : ''}` : `${name} 못 했어요: ${res.message || '도서관 안내를 확인해 주세요'}`);
    await refreshAccount(id, true);
  } catch (e) {
    if (e instanceof SessionExpired) markExpired(id, e);
    toast(e instanceof SessionExpired ? '로그인이 풀렸어요. 다시 로그인해 주세요' : `${name} 중 문제가 생겼어요`);
  } finally {
    render();
  }
}

/**
 * 반납 기다리는 책 (감시 목록 합침): 읽을 목록 책은 자동(반납예정일 뒤 다시 확인해서 신청),
 * 다른 책은 '반납되면 알려줘'로 손수 넣은 것 (대출가능해지면 알림만).
 */
function waitingHtml(): string {
  const thumb = shelfCovers(repo, esc);
  const t = today();
  const auto = repo.readingList().filter((i) => !i.done && i.recheck && i.recheck.state !== 'available');
  const manual = repo.watch().filter((w) => !w.notifiedAt && !auto.some((i) => i.isbn13 === w.isbn13));
  if (!auto.length && !manual.length) return '';
  const rows = [
    ...auto.map((i) => `<li class="lib-row shelf-row">${thumb(i.title)}${bookTitleBtn(i.title)}<span class="lib-state ok">자동</span><span class="lib-sub">${esc(recheckLine(i.recheck, t) ?? '')}${i.needBy ? ` · 수업 ${md(i.needBy)}` : ''}</span></li>`),
    ...manual.map((w) => `<li class="lib-row shelf-row">${thumb(w.title)}<span class="lib-name">${esc(w.title)}</span><span class="lib-state none">알림만</span><span class="lib-sub">대출가능해지면 알려 드려요 · ${md(w.addedAt.slice(0, 10))} 넣음</span>
      <span class="row"><button class="link inline lib-act" data-wfind="${esc(w.isbn13)}" data-title="${esc(w.title)}">지금 보기</button><button class="link inline lib-act" data-unwatch="${esc(w.isbn13)}">그만 기다리기</button></span></li>`),
  ];
  return `<section class="group"><div class="group-head"><h3>반납 기다리는 책</h3><span class="meta num">${rows.length}</span></div>
    <p class="meta">읽을 목록 책은 반납예정일 다음 날부터 다시 확인해서 신청하고, 다른 책은 대출가능해지면 알려 드려요</p>
    <ul class="lib-list">${rows.join('')}</ul></section>`;
}

function applyLogHtml(): string {
  const log = repo.applyLog().slice(0, 20);
  if (!log.length) return '';
  return `<section class="group"><div class="group-head"><h3>앱에서 한 신청</h3></div>
    <ul class="lib-list">${log
      .map(
        (e) => `<li class="lib-row"><span class="lib-name">${esc(e.title)}</span>
        <span class="lib-state ${e.test ? 'none' : e.ok ? 'ok' : 'late'}">${e.test ? '시험' : e.ok ? '신청됨' : e.unsure ? '확인 필요' : '실패'}</span>
        <span class="lib-sub">${avatar(e.accountId,e.accountName)}${esc(e.accountName)} · ${e.kind === 'interloan' ? `${esc(e.libraryName)} → ${esc(e.pickupName ?? '')}` : e.kind === 'unmanned' ? `${esc(e.libraryName)} 무인예약` : `${esc(e.libraryName)} 예약`} · ${dayText(localDay(e.at), today())}${e.test ? '' : ` · ${esc(e.message)}`}</span></li>`,
      )
      .join('')}</ul></section>`;
}

function manualRecordsHtml(): string {
  const s = repo.settings();
  const records = repo.records();
  const q = computeQuota(records, s.loansNow, config.rules);
  const r = config.rules;
  const active = records.filter((x) => x.status !== 'returned' && x.status !== 'cancelled');
  const past = records.filter((x) => x.status === 'returned' || x.status === 'cancelled');
  const inner = `
    <section class="card quota">
      <div class="stepper"><span>지금 빌린 책</span>
        <button class="icon-btn" data-q="-1" aria-label="한 권 빼기">−</button><b class="num">${q.loansNow}</b>
        <button class="icon-btn" data-q="1" aria-label="한 권 더하기">+</button></div>
      <div class="figures">
        <div><span>상호대차</span><b class="num">${q.interloanLeft}</b><small>진행 ${q.activeInterloans}/${r.interloanMax}</small></div>
        <div><span>예약</span><b class="num">${q.reservationLeft}</b><small>진행 ${q.activeReservations}/${r.reservationMax}</small></div>
        <div><span>대출 여유</span><b class="num">${Math.max(0, r.loanMax - q.loansNow - q.activeInterloans)}</b><small>한도 ${r.loanMax}권</small></div>
      </div>
      ${q.warnings.map((w) => `<p class="block-line">${esc(w)}</p>`).join('')}
      <p class="meta">대출 ${r.loanDays}일, 연장 불가 · 배송 ${r.deliveryDaysMin}~${r.deliveryDaysMax}일 (주말·휴관일 제외)</p>
      <div class="row wrap"><a class="btn small ghost" href="${esc(config.links.anyangInterloanStatus ?? '')}" target="_blank" rel="noopener">홈페이지 상호대차 조회</a>
      <a class="btn small ghost" href="${esc(config.links.anyangReservationStatus ?? '')}" target="_blank" rel="noopener">홈페이지 예약 현황</a></div>
    </section>
    <div class="group-head"><h3>진행 중</h3><button class="btn small" data-act="manual">직접 추가</button></div>
    <div id="manual"></div>
    ${active.length ? `<ul class="rows">${active.map(recordHtml).join('')}</ul>` : '<p class="note empty">진행 중인 기록이 없어요.</p>'}
    ${past.length ? `<details><summary>지난 기록 ${past.length}건</summary><ul class="rows">${past.map(recordHtml).join('')}</ul></details>` : ''}`;
  if (!nativeUi()) return inner;
  // 앱: 도서관에서 읽어 온 내 서재가 기준. 직접 적는 기록은 아직 못 읽었을 때만 보조로 (이미 적어 둔 기록이 있으면 접어서 보여 줌)
  const acc = activeAccount();
  if (acc?.status && !records.length) return '';
  return `<details class="group"><summary><h3>직접 적는 기록</h3><span class="meta">${acc?.status ? '도서관에서 읽어 온 내용이 기준이에요' : '내 서재를 못 읽을 때 보조로'}</span></summary>${inner}</details>`;
}

function bindManualRecords(view: HTMLElement) {
  const s = repo.settings();
  view.querySelectorAll<HTMLElement>('[data-q]').forEach((b) => {
    b.onclick = () => {
      repo.saveSettings({ loansNow: Math.max(0, s.loansNow + Number(b.dataset.q)) });
      render();
    };
  });
  const m = view.querySelector<HTMLElement>('[data-act="manual"]');
  if (m)
    m.onclick = () => {
      $('#manual', view).innerHTML = `<form class="card" id="manual-form">
      <input name="title" placeholder="책 제목" required aria-label="책 제목" />
      <label class="field"><span>종류</span><select name="kind"><option value="interloan">상호대차</option><option value="reservation">예약</option></select></label>
      <label class="field"><span>책 있는 도서관</span><select name="libraryId">${libs().filter((l) => l.city === 'anyang').map((l) => `<option value="${l.id}">${esc(l.name)}</option>`).join('')}</select></label>
      <label class="field"><span>받는 곳</span>${pickupSelect('pickupId', currentPickupId())}</label>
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
    <div class="row-between"><span class="tag ${r.kind === 'interloan' ? 'accent' : ''}">${r.kind === 'interloan' ? '상호대차' : '예약'}</span>
      <select data-rec="status" data-id="${r.id}" aria-label="상태">${(Object.keys(STATUS_LABEL) as RecordStatus[])
        .map((k) => `<option value="${k}" ${k === r.status ? 'selected' : ''}>${STATUS_LABEL[k]}</option>`)
        .join('')}</select></div>
    <b>${esc(r.title)}</b>
    <p class="meta">${where} · ${r.requestedAt ? dayText(r.requestedAt, today()) : '-'} 신청</p>
    <dl class="dates">
      ${d.arrivalFrom && r.status === 'requested' ? `<div><dt>도착 예상</dt><dd class="num">${md(d.arrivalFrom)}~${md(d.arrivalTo)}</dd></div>` : ''}
      ${r.status === 'requested' || r.status === 'arrived' ? `<div><dt>수령 기한</dt><dd><input type="date" data-rec="pickupDeadline" data-id="${r.id}" value="${esc(r.pickupDeadline ?? '')}" aria-label="수령 기한 (도착 문자 참고)" /></dd></div>` : ''}
      ${r.status === 'borrowed' || r.status === 'returned' ? `<div><dt>대출일</dt><dd><input type="date" data-rec="borrowedAt" data-id="${r.id}" value="${esc(r.borrowedAt ?? '')}" /></dd></div>` : ''}
      ${d.dueDate ? `<div><dt>반납 기한</dt><dd class="num ${dueSoon && r.status === 'borrowed' ? 'late' : ''}">${dayText(d.dueDate, today())}</dd></div>` : ''}
    </dl>
    <button class="link danger" data-rec="delete" data-id="${r.id}">기록 지우기</button>
  </li>`;
}

async function recordAction(el: HTMLElement) {
  let list = repo.records();
  const r = list.find((x) => x.id === el.dataset.id);
  if (!r) return;
  const act = el.dataset.rec;
  const val = (el as HTMLInputElement).value;
  if (act === 'status') {
    const prev = r.status;
    r.status = val as RecordStatus;
    if (r.status === 'borrowed' && !r.borrowedAt) r.borrowedAt = today();
    if (r.status === 'borrowed' && prev !== 'borrowed') repo.saveSettings({ loansNow: repo.settings().loansNow + 1 });
    if (prev === 'borrowed' && r.status === 'returned') repo.saveSettings({ loansNow: Math.max(0, repo.settings().loansNow - 1) });
  }
  if (act === 'pickupDeadline') r.pickupDeadline = val || null;
  if (act === 'borrowedAt') r.borrowedAt = val || null;
  if (act === 'delete') {
    if (!(await ask({ title: '이 기록을 지울까요?', ok: '지우기', danger: true }))) return;
    list = repo.records().filter((x) => x.id !== r.id);
  }
  repo.saveRecords(list);
  render();
}

// ---------- 도서관 (내 도서관 선택·정렬, 정보) ----------
function orderRow(l: Library, index: number, list: Library[]) {
  return `<li class="order-row">
    <span class="num">${index + 1}</span><b class="grow">${esc(l.name)}</b>
    <button class="icon-btn" data-lib="up" data-id="${l.id}" aria-label="${esc(l.name)} 위로" ${index === 0 ? 'disabled' : ''}>${icon('arrow')}</button>
    <button class="icon-btn" data-lib="down" data-id="${l.id}" aria-label="${esc(l.name)} 아래로" ${index === list.length - 1 ? 'disabled' : ''}>${icon('arrow')}</button>
  </li>`;
}

function renderLibraries(view: HTMLElement, ordering = false) {
  document.body.classList.remove('has-action');
  const s = repo.settings();
  const pickupId = currentPickupId();
  const sorted = sortLibraries(libs().filter(searchable), s.myLibraryIds);
  const mine = sorted.filter((l) => s.myLibraryIds.includes(l.id));
  const others = sorted.filter((l) => !s.myLibraryIds.includes(l.id));
  const small = libs().filter((l) => !searchable(l));
  const smallOpen = small.filter((l) => !pickupProblem(l));
  view.innerHTML = `
    ${tabHeader('도서관')}
    <p class="note">별을 누른 곳이 내 도서관이에요. 찾기 결과가 이 순서로 나와요. 의왕 도서관도 별을 누르면 항상 같이 확인해요.</p>
    <label class="toggle sw"><span class="sw-text">찾기 결과에 내 도서관만</span><input type="checkbox" role="switch" class="switch" id="only-mine" ${s.onlyMyLibraries ? 'checked' : ''} /></label>
    <section class="group ${ordering ? 'ordering' : ''}"><div class="group-head library-head">
      <h3>내 도서관 <span class="meta num">${mine.length}</span></h3>
      ${mine.length > 1 ? `<button id="order-toggle" class="btn small ${ordering ? 'primary' : ''}" aria-controls="my-libraries">${ordering ? icon('check') + '완료' : icon('reorder') + '순서 바꾸기'}</button>` : ''}
    </div>
    <ul id="my-libraries" class="rows">${ordering ? mine.map(orderRow).join('') : mine.map((l) => libraryHtml(l, s.myLibraryIds, pickupId)).join('') || '<li class="note">아래에서 별을 눌러 고르세요</li>'}</ul></section>
    <section class="group"><div class="group-head"><h3>안양 공공도서관</h3></div>
    <ul class="rows">${others.filter((l) => l.city === 'anyang').map((l) => libraryHtml(l, s.myLibraryIds, pickupId)).join('')}</ul></section>
    <section class="group"><div class="group-head"><h3>의왕</h3></div>
    <ul class="rows">${others.filter((l) => l.city === 'uiwang').map((l) => libraryHtml(l, s.myLibraryIds, pickupId)).join('')}</ul></section>
    <details class="group"><summary><h3>안양 작은도서관 (받는 곳으로만)</h3><span class="meta num">${smallOpen.length}</span></summary>
      <p class="meta">작은도서관은 상호대차로 책을 받을 수만 있어요 (공공도서관 → 작은도서관).</p>
      <ul class="rows">${[...small].sort((a, b) => (a.id === pickupId ? -1 : b.id === pickupId ? 1 : a.name.localeCompare(b.name, 'ko'))).map((l) => libraryHtml(l, s.myLibraryIds, pickupId, false)).join('')}</ul></details>
    <p class="meta">${libInfoUpdated() ? `운영 시간·휴관일은 ${libInfoUpdated()}에 도서관 홈페이지에서 확인했어요 (매일 새로 확인).` : '각 도서관 홈페이지에서 2026-12-19에 모은 정보예요. 휴관이 바뀌었으면 도서관 홈페이지를 확인해 주세요.'} 도서관을 누르면 자세히 보여요.</p>`;
  alignLibNames(view);
  view.querySelector('#order-toggle')?.addEventListener('click', () => {
    renderLibraries(view, !ordering);
    $('#order-toggle', view).focus({ preventScroll: true });
  });
  $<HTMLInputElement>('#only-mine', view).onchange = (e) => {
    repo.saveSettings({ onlyMyLibraries: (e.target as HTMLInputElement).checked });
  };
  view.querySelectorAll<HTMLElement>('[data-lib]').forEach((b) => {
    b.onclick = () => {
      const id = b.dataset.id!;
      let mine = [...repo.settings().myLibraryIds];
      const i = mine.indexOf(id);
      if (b.dataset.lib === 'info') return libInfoSheet(id);
      if (b.dataset.lib === 'star') mine = i >= 0 ? mine.filter((x) => x !== id) : [...mine, id];
      if (b.dataset.lib === 'up' && i > 0) [mine[i - 1], mine[i]] = [mine[i]!, mine[i - 1]!];
      if (b.dataset.lib === 'down' && i >= 0 && i < mine.length - 1) [mine[i + 1], mine[i]] = [mine[i]!, mine[i + 1]!];
      if (b.dataset.lib === 'pickup') {
        repo.saveSettings({ defaultPickupId: id });
        toast(`${libName(id)}을(를) 기본 받는 곳으로 정했어요`);
      }
      if (b.dataset.lib === 'fav') {
        const fav = repo.settings().favoritePickupIds;
        const next = fav.includes(id) ? fav.filter((x) => x !== id) : [...fav, id].slice(-config.pickup.maxFavorites);
        repo.saveSettings({ favoritePickupIds: next });
      }
      repo.saveSettings({ myLibraryIds: mine });
      if (ordering) {
        renderLibraries(view, true);
        const row = view.querySelector(`.order-row:has([data-id="${CSS.escape(id)}"])`);
        const target = row?.querySelector<HTMLElement>(`[data-lib="${b.dataset.lib}"]:enabled`) ?? row?.querySelector<HTMLElement>('button:enabled');
        target?.focus({ preventScroll: true });
        target?.scrollIntoView({ block: 'nearest' });
        return;
      }
      render();
    };
  });
}

function libraryHtml(l: Library, mine: string[], pickupId: string, starable = true) {
  const starred = mine.includes(l.id);
  const now = new Date();
  const info = libInfo?.libs[l.id];
  const st = todayStatus(l, info, now);
  const line = statusLine(l, info, st, now);
  return `<li class="lib ${starred ? 'mine' : ''}">
    ${starable ? `<button class="star ${starred ? 'on' : ''}" data-lib="star" data-id="${l.id}" aria-pressed="${starred}" aria-label="${esc(l.name)} 내 도서관">${icon('star')}</button>` : ''}
    <button class="lib-open" data-lib="info" data-id="${l.id}" aria-haspopup="dialog">
      <span class="lib-title"><b>${esc(l.name)}</b><span class="lib-badges">${statusChip(st, esc)}${l.id === pickupId ? '<span class="tag accent">받는 곳</span>' : ''}</span></span>
      <span class="meta">${l.city === 'uiwang' ? '의왕' : '안양'}${l.kind === 'small' ? ' 작은도서관' : l.kind === 'smart' ? ' 스마트' : ''}${line ? ` · ${esc(line)}` : ''}</span>
      ${icon('chevron', 'go')}
    </button>
  </li>`;
}

/**
 * 도서관 목록의 '오늘' 배지를 한 세로줄로: 목록에서 가장 긴 이름 폭을 재서 이름 열 폭(--lib-name-w)으로 쓴다.
 * 별 있는 목록(내 도서관·안양·의왕)은 같이, 작은도서관 목록은 따로. 너무 길면 CSS 가 62% 로 막고 이름은 줄바꿈.
 */
let alignBound = false;
function alignLibNames(view: HTMLElement) {
  if (!alignBound) {
    alignBound = true;
    // 화면 회전·글자 크기 바뀜
    addEventListener('resize', () => {
      const v = document.getElementById('view');
      if (v?.querySelector('.lib-open')) alignLibNames(v);
    });
  }
  const measure = (els: HTMLElement[]) => {
    if (!els.length) return 0;
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) return 0;
    ctx.font = getComputedStyle(els[0]!).font;
    return Math.ceil(Math.max(...els.map((b) => ctx.measureText(b.textContent ?? '').width))) + 2;
  };
  const all = [...view.querySelectorAll<HTMLElement>('.lib-open .lib-title > b')];
  const small = all.filter((b) => b.closest('details'));
  const starred = all.filter((b) => !b.closest('details'));
  const w = measure(starred);
  if (w) view.style.setProperty('--lib-name-w', `${w}px`);
  const sw = measure(small);
  const smallList = small[0]?.closest<HTMLElement>('ul');
  if (sw && smallList) smallList.style.setProperty('--lib-name-w', `${sw}px`);
}

function libInfoUpdated(): string | null {
  const at = libInfo?.at;
  if (!at) return null;
  const d = new Date(at);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** 도서관 정보 시트: 운영 시간·휴관일·주소·전화·다가오는 휴관·공지·길찾기(지도 앱)·받는 곳 */
function libInfoSheet(id: string) {
  const l = lib(id);
  if (!l) return;
  const pickupId = currentPickupId();
  const problem = pickupProblem(l);
  const fav = repo.settings().favoritePickupIds.includes(l.id);
  const pickupHtml = problem
    ? // 임시 휴관 이유는 위 배지 옆에 이미 있으니 여기선 짧게
      esc(l.temporaryClosure ? '휴관 중이라 지금은 받을 수 없어요' : problem)
    : `${l.id === pickupId ? '기본 받는 곳 ' : `<button class="btn small" data-li="pickup">기본으로</button> `}<button class="btn small ghost" data-li="fav">${fav ? '자주 쓰는 곳 빼기' : '자주 쓰는 곳'}</button>`;
  openSheet(libInfoSheetHtml(l, libInfo, { esc, icon, native: isNative(), now: new Date(), pickupHtml, updatedLabel: libInfoUpdated() }), { center: true });
  $('#sheet').querySelectorAll<HTMLElement>('[data-li]').forEach((b) => {
    b.onclick = () => {
      if (b.dataset.li === 'pickup') {
        repo.saveSettings({ defaultPickupId: id });
        toast(`${libName(id)}을(를) 기본 받는 곳으로 정했어요`);
      } else {
        const favs = repo.settings().favoritePickupIds;
        repo.saveSettings({ favoritePickupIds: favs.includes(id) ? favs.filter((x) => x !== id) : [...favs, id].slice(-config.pickup.maxFavorites) });
      }
      libInfoSheet(id);
      render();
    };
  });
}

/**
 * 직접 빌리러 가기: 대출가능한 도서관을 지금 열린 곳부터 (운영 시간·청구기호·길찾기·전화·도서관 정보).
 * first 를 주면 그 도서관(받는 곳 등)을 맨 위로. 책 정보 팝업도 이 함수를 부른다.
 */
function openWalkIn(book: BookRowRef | BookCandidate | null | undefined, holdings: LibraryHolding[], first?: string) {
  const ref: BookRowRef = { title: book?.title ?? '', isbn13: book?.isbn13, authors: book?.authors, cover: book && 'thumbnail' in book ? book.thumbnail : (book as BookRowRef | null)?.cover };
  const opts = walkInOptions(holdings, libs(), libInfo, repo.settings().myLibraryIds);
  if (first) opts.sort((x, y) => (x.libraryId === first ? -1 : y.libraryId === first ? 1 : 0));
  openSheet(walkInSheetHtml(ref, opts, { esc, icon, native: isNative(), lib, doc: libInfo }));
  $('#sheet').querySelectorAll<HTMLElement>('[data-walk-info]').forEach((b) => (b.onclick = () => libInfoSheet(b.dataset.walkInfo!)));
}

/** 도서관 정보 자동 갱신 받기: 3시간에 한 번만 (서버도 하루 한 번 홈페이지를 본다). 실패하면 저장된 값 그대로 */
const LIBINFO_TTL_MS = 3 * 3600e3;
async function loadLibInfo(force = false) {
  const cached = repo.cachedLibInfo<LibInfoDoc>();
  if (!force && cached && Date.now() - Date.parse(cached.fetchedAt) < LIBINFO_TTL_MS) return checkLibClosures();
  try {
    const doc = await api.libinfo();
    if (!doc.at) return;
    libInfo = doc;
    repo.cacheLibInfo(doc);
    checkLibClosures();
    // 시트를 보고 있거나 다른 탭이면 다시 그리지 않는다 (다음에 그릴 때 반영)
    if (currentTab() === 'libraries' && !$<HTMLDialogElement>('#sheet').open) render();
  } catch {
    /* 서버가 안 되면 저장된 값으로 */
  }
}

/** 내 도서관 임시 휴관·특별 휴관(3일 안) → 알림함 + 폰 알림 (같은 건 한 번) */
function checkLibClosures() {
  const list = closureNotices(repo.settings().myLibraryIds, libs(), libInfo, today());
  if (!list.length) return;
  const { fresh, sent } = dedupe(list, repo.noticeSent());
  if (!fresh.length) return;
  repo.saveNoticeSent(sent);
  repo.addNotices(fresh);
  renderNav();
  if (isNative()) for (const x of fresh) void Background.postNotice(noticePayload(x)).catch(() => {});
}

// ---------- 설정 ----------
function leadExample(): string {
  const y = Number(today().slice(0, 4)) + (today().slice(5) > '01-23' ? 1 : 0);
  const d = needPlan(`${y}-01-23`, '2000-01-01', { applyWeekday: routineWeekday(), leadWeeks: repo.settings().leadWeeks || 2 }).applyDate;
  return `${md(d)}(${weekdayName(new Date(`${d}T12:00:00`).getDay())})`;
}

function renderSettings(view: HTMLElement) {
  document.body.classList.remove('has-action');
  academyCtxReady(batchCtx());
  // 설정 > 로그인 관리 (#settings?view=accounts)
  if (location.hash.includes('view=accounts')) {
    view.innerHTML = accountsViewHtml();
    bindAccountsView(view);
    return;
  }
  const s = repo.settings();
  view.innerHTML = `
    ${tabHeader('설정')}
    ${accountsCardHtml()}
    <form id="settings" class="card">
      <label class="field"><span>기본 받는 곳</span>${pickupSelect('defaultPickupId', s.defaultPickupId, true)}</label>
      <p class="meta">처음 설정값은 ${esc(libName(config.pickup.defaultPickupId))}. 찾을 도서관(의왕 포함)은 <a href="#libraries">도서관 탭</a>에서 별로 골라요.</p>
      <label class="field"><span>주간 신청 요일</span><select name="routineWeekday">${[1, 2, 3, 4, 5, 6, 0]
        .map((d) => `<option value="${d}" ${d === routineWeekday() ? 'selected' : ''}>${weekdayName(d)}요일</option>`)
        .join('')}</select></label>
      <label class="field"><span>수업 몇 주 전에 신청할까요</span><select name="leadWeeks">${[1, 2, 3, 4]
        .map((w) => `<option value="${w}" ${w === (s.leadWeeks || 2) ? 'selected' : ''}>${w}주 전</option>`)
        .join('')}</select></label>
      <p class="meta">수업일(토)이 있는 책은 그 주보다 ${s.leadWeeks || 2}주 앞선 ${esc(weekdayName(routineWeekday()))}요일에 신청해요 (예: 1/23 수업 → ${esc(leadExample())} 신청). '몇 주 전'은 새로 넣는 책부터 적용되고, 이미 넣은 책은 정해 둔 주에 신청해요</p>
      <label class="field"><span>집 주소·메모 (이 폰에만 저장)</span><input name="homeMemo" value="${esc(s.homeMemo)}" placeholder="가까운 도서관 고를 때 참고" /></label>
      <label class="field"><span>서버 주소</span><input name="apiBase" value="${esc(s.apiBase)}" placeholder="${isNative() ? esc((window as { LIBRARY_LOAN_API?: string }).LIBRARY_LOAN_API ?? '') : '비우면 이 웹앱과 같은 주소'}" inputmode="url" /></label>
      <button class="btn primary">저장</button>
    </form>
    ${autoNotifyCardHtml()}
    ${updateCardHtml()}
    ${tagManagerCardHtml(repo)}
    <section class="card">
      <h2>백업과 가족 공유</h2>
      <p class="meta">읽을 목록·기록·반납 알림·설정은 이 폰에만 있어요. 백업 파일로 새 폰에 옮기거나 가족에게 목록을 보낼 수 있어요. 도서관 계정·로그인 정보·신청 기록은 파일에 넣지 않아요.</p>
      <div class="row wrap"><button class="btn small" data-act="export">백업 내보내기</button>
      <label class="btn small ghost">가져오기<input type="file" accept="application/json,.json" hidden id="import" /></label></div>
    </section>
    ${debugCardHtml(s.debug)}
    <section class="card">
      <h2>앱 정보</h2>
      <p class="meta">서버 ${serverOk === false ? '<span class="late">연결 안 됨</span>' : serverOk ? '연결됨' : '확인 중'} · ${config.source === 'mock' ? '샘플 데이터(MOCK)' : config.source === 'data4library' ? '정보나루' : '도서관 홈페이지 실시간 (안양·의왕)'}</p>
      <p class="meta">${nativeUi() ? '앱 안 신청은 확인 화면에서 신청을 누를 때만 보내요. 로그인 세션은 이 폰에 암호화해 두고, 비밀번호는 자동 로그인을 켠 계정만 이 폰에 암호화해 둬요.' : '웹에서는 신청 화면(홈페이지)을 열어 드려요. 앱 안 신청은 안드로이드 앱에서 돼요.'}</p>
    </section>`;
  bindDebug(view);
  view.querySelector<HTMLElement>('[data-upd="check"]')?.addEventListener('click', () => void checkUpdate(false));
  view.querySelector<HTMLElement>('[data-upd="install"]')?.addEventListener('click', () => void installUpdate());
  const f = $<HTMLFormElement>('#settings', view);
  f.onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(f);
    repo.saveSettings({
      defaultPickupId: String(fd.get('defaultPickupId') || '') || null,
      homeMemo: String(fd.get('homeMemo') ?? ''),
      routineWeekday: Number(fd.get('routineWeekday')),
      leadWeeks: Math.max(1, Math.min(4, Number(fd.get('leadWeeks')) || 2)),
      apiBase: String(fd.get('apiBase') ?? '').trim(),
    });
    toast('저장했어요');
    void loadConfig();
  };
  $('[data-act="export"]', view).onclick = () => void exportBackup();
  $('[data-act="read-tags"]', view).onclick = () => openTagManager();
  $<HTMLInputElement>('#import', view).onchange = async (e) => {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    importSheet(await file.text());
  };
  bindAutoNotify(view);
}

// ---------- 알림·자동 실행 (APK) ----------
const bg: { notif: boolean | null; canAsk: boolean; battery: boolean | null; weeklyAt: number | null; loaded: boolean; hibernation: 'on' | 'off' | 'unknown' | null } = { notif: null, canAsk: true, battery: null, weeklyAt: null, loaded: false, hibernation: null };

async function loadBgStatus() {
  if (!isNative()) return;
  try {
    const [n, b, s] = await Promise.all([Background.notificationStatus(), Background.batteryStatus(), Background.status()]);
    Object.assign(bg, { notif: n.granted, canAsk: n.canAsk !== false, battery: b.ignoring, weeklyAt: s.weeklyAt || null, loaded: true });
    bg.hibernation = (await Background.hibernation().catch(() => ({ status: 'unknown' as const }))).status;
  } catch {
    bg.loaded = true;
  }
  if (currentTab() === 'settings' || currentTab() === 'records') render();
}

// 로그인 관리 화면(accounts-ui.ts)이 쓰는 도서관 계정 동작 (원래 있던 것 그대로)
setAccountsHooks({
  ctx: batchCtx,
  isRefreshing: (id) => refreshing.has(id),
  login: (id) => void loginAccount(id).then(() => render()),
  retype: (id) => void retypeLogin(id).then(() => render()),
  refresh: (id) => void refreshAccount(id),
  autoOn: (id) => void turnOnAutoLogin(id),
  autoOff: (id) => void accountAction('auto-off', id),
  remove: (id) => accountAction('remove', id),
  addLibrary: (site) => {
    addLibraryAccount(site);
  },
});

/** 설정이 바뀌면 백그라운드 예약을 다시 건다 */
setPurpleHooks({ changed: () => resyncSchedule() });
function resyncSchedule() {
  if (!isNative()) return;
  const s = repo.settings();
  const anyAuto = accounts().some((a) => s.autoApply[a.id]?.enabled);
  void syncSchedule({ weekday: routineWeekday(), notify: s.notify, anyAuto, anyAccount: accounts().length > 0, season: s.seasonNotify !== false && repo.students().length > 0, reading: repo.readingList().some((i) => !i.done && i.isbn13), purple: repo.purpleAccounts().some((a) => a.autoLogin) })
    .then(() => Background.status())
    .then((st) => (bg.weeklyAt = st.weeklyAt || null))
    .catch(() => {});
}

const notifButtonText = () => (bg.canAsk ? '알림 허용' : '알림 설정 열기');
/** 자동 신청을 켠 계정 아래: 알림이 꺼져 있으면 결과를 못 받는다는 작은 안내 */
const notifOffHtml = () => (bg.notif === false ? `<p class="meta"><span class="late">알림이 꺼져 있어 신청 결과를 못 받아요</span> <button class="link inline" data-an="perm">${notifButtonText()}</button></p>` : '');

function autoNotifyCardHtml(): string {
  if (!nativeUi()) return '';
  const s = repo.settings();
  const n = s.notify;
  const autoOn = accounts().filter((a) => s.autoApply[a.id]?.enabled);
  const hhmm = `${String(n.hour).padStart(2, '0')}:${String(n.minute).padStart(2, '0')}`;
  const next = bg.weeklyAt ? new Date(bg.weeklyAt) : null;
  return `<section class="card" id="auto-notify">
    <h2>알림과 자동 실행</h2>
    <p class="meta">${bg.notif === false ? '<span class="late">알림이 꺼져 있어요</span>' : bg.notif ? '알림 허용됨' : '알림 확인 중'}${next ? ` · 다음 실행 ${next.getMonth() + 1}/${next.getDate()} ${String(next.getHours()).padStart(2, '0')}:${String(next.getMinutes()).padStart(2, '0')}` : ''}</p>
    ${bg.notif === false ? `<button class="btn small" data-an="perm">${notifButtonText()}</button>` : ''}
    <label class="toggle sw"><span class="sw-text">신청 요일 아침 "이번 주 책 n권 준비됐어요"</span><input type="checkbox" role="switch" class="switch" data-nt="weekly" ${n.weekly ? 'checked' : ''} /></label>
    <label class="field"><span>알림·자동 신청 시각 (${esc(weekdayName(routineWeekday()))}요일)</span><input type="time" id="nt-time" value="${hhmm}" /></label>
    <label class="toggle sw"><span class="sw-text">반납 3일 전·1일 전</span><input type="checkbox" role="switch" class="switch" data-nt="due" ${n.due ? 'checked' : ''} /></label>
    <label class="toggle sw"><span class="sw-text">상호대차 도착</span><input type="checkbox" role="switch" class="switch" data-nt="arrival" ${n.arrival ? 'checked' : ''} /></label>
    <label class="toggle sw"><span class="sw-text">반납되면 알려줘 (하루 두 번 확인)</span><input type="checkbox" role="switch" class="switch" data-nt="watch" ${n.watch ? 'checked' : ''} /></label>
    <label class="toggle sw"><span class="sw-text">자동 신청이 안 된 책은 다음 신청일에 다시<small class="meta">안 된 이유와 직접 빌릴 곳은 결과 화면에 남아요</small></span><input type="checkbox" role="switch" class="switch" data-st="retryFailed" ${s.retryFailed !== false ? 'checked' : ''} /></label>
    <label class="toggle sw"><span class="sw-text">학원 다음 시즌 커리큘럼 알림<small class="meta">시즌 시작 2주 전, 그 3일 뒤, 1주 전에 확인하라고 알려요</small></span><input type="checkbox" role="switch" class="switch" data-st="seasonNotify" ${s.seasonNotify !== false ? 'checked' : ''} /></label>
    <p class="meta">자동 신청: ${autoOn.length ? `${autoOn.map((a) => avatar(a.id,a.nickname)+esc(a.nickname)).join(', ')} 켜짐` : '꺼짐'} · <a class="link inline" href="#records">내 서재</a>의 계정에서 켜요</p>
    ${
      bg.hibernation === 'on'
        ? `<div class="warn-box"><p><b>오래 안 열면 폰이 이 앱을 멈출 수 있어요</b></p><p class="meta">'사용하지 않는 앱 관리'가 켜져 있으면 몇 주 뒤 알림·자동 신청·내 서재 갱신이 멈춰요. 이 앱은 꺼 두세요</p>
          <ol class="steps-list"><li>설정 > 애플리케이션 > 콩이의 도서관</li><li>'사용하지 않는 앱 관리'(또는 '앱을 사용하지 않을 때 권한 삭제') 끄기</li></ol>
          <button class="btn small" data-an="hibernation">설정 열기</button></div>`
        : bg.hibernation === 'off'
          ? '<p class="meta">오래 안 열어도 멈추지 않게 되어 있어요</p>'
          : ''
    }
    <details class="battery"><summary>폰이 알림·자동 신청을 막지 않게 (배터리)</summary>
      <p class="meta">${bg.battery ? '배터리 최적화 예외로 되어 있어요' : '갤럭시는 오래 안 쓴 앱의 예약 작업을 멈출 수 있어요. 예외로 해 두세요'}</p>
      <ol class="steps-list"><li>설정 > 애플리케이션 > 콩이의 도서관 > 배터리</li><li>'제한 없음'(또는 '최적화 안 함') 선택</li><li>설정 > 배터리 > 백그라운드 사용 제한 > '사용하지 않는 앱을 절전 상태로'에서 이 앱이 빠져 있는지 확인</li></ol>
      ${bg.battery ? '' : '<button class="btn small" data-an="battery">배터리 예외 설정 열기</button>'}
    </details>
  </section>`;
}

function bindAutoNotify(view: HTMLElement) {
  if (!bg.loaded) void loadBgStatus();
  view.querySelectorAll<HTMLInputElement>('[data-nt]').forEach((el) => {
    el.onchange = async () => {
      const s = repo.settings();
      repo.saveSettings({ notify: { ...s.notify, [el.dataset.nt!]: el.checked } });
      if (el.checked && bg.notif === false) await askNotifications();
      resyncSchedule();
    };
  });
  view.querySelector<HTMLInputElement>('#nt-time')?.addEventListener('change', (e) => {
    const [h, m] = (e.target as HTMLInputElement).value.split(':').map(Number);
    if (h == null || Number.isNaN(h)) return;
    repo.saveSettings({ notify: { ...repo.settings().notify, hour: h, minute: m ?? 0 } });
    resyncSchedule();
    toast('시각을 바꿨어요');
  });
  view.querySelector<HTMLElement>('[data-an="perm"]')?.addEventListener('click', () => void askNotifications(true));
  view.querySelector<HTMLElement>('[data-an="hibernation"]')?.addEventListener('click', () => {
    bg.loaded = false;
    void Background.openHibernationSettings().catch(() => toast('설정 화면을 열지 못했어요'));
  });
  view.querySelectorAll<HTMLInputElement>('[data-st]').forEach((el) => {
    el.onchange = () => {
      repo.saveSettings({ [el.dataset.st!]: el.checked });
      resyncSchedule();
    };
  });
  view.querySelector<HTMLElement>('[data-an="battery"]')?.addEventListener('click', () => void Background.openBatterySettings().catch(() => toast('설정 화면을 열지 못했어요')));
}

async function askNotifications(fromButton = false) {
  try {
    // 권한 창을 더 못 띄우거나(두 번 거부) 알림 종류만 꺼졌으면 폰의 알림 설정 화면으로
    if (fromButton && bg.notif === false && !bg.canAsk) return await Background.openNotificationSettings();
    const r = await Background.requestNotifications();
    Object.assign(bg, { notif: r.granted, canAsk: r.canAsk !== false });
    if (!r.granted) toast('알림이 꺼져 있으면 폰 설정 > 애플리케이션 > 콩이의 도서관 > 알림에서 켜 주세요');
  } catch {
    /* 웹 */
  }
  render();
}

/** 백업 내보내기: 앱은 공유 창(카톡·드라이브 등)으로 파일을, 웹은 내려받기. 로그인 정보·계정·신청 기록은 넣지 않는다 */
async function exportBackup() {
  const text = JSON.stringify(repo.exportAll(), null, 2);
  const name = backupFileName(today());
  if (isNative()) {
    try {
      await Background.shareFile({ name, text, mime: 'application/json' });
      return;
    } catch (e) {
      toast(`보내지 못했어요: ${(e as Error).message}`);
      return;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
}

function importSheet(text: string) {
  let summary = '';
  try {
    const f = parseBackup(text);
    summary = `읽을 목록 ${f.reading.length}권, 기록 ${f.records.length}건, 반납 알림 ${f.watch.length}권${f.settings ? ', 설정' : ''}`;
  } catch (e) {
    return toast((e as Error).message);
  }
  openSheet(`<h2>백업 가져오기</h2><p>${esc(summary)}</p>
    <ul class="steps-list plain"><li><b>합치기</b>: 내 설정은 그대로, 없는 책·기록만 더해요 (가족 목록 받기)</li><li><b>덮어쓰기</b>: 이 파일 내용으로 바꿔요 (새 폰으로 옮기기)</li></ul>
    <p class="meta">도서관 계정·로그인 정보는 파일에 없어요. 새 폰이면 내 서재에서 다시 로그인해 주세요</p>
    <div class="sheet-actions"><button class="btn" data-sheet="close">닫기</button><button class="btn" data-imp="overwrite">덮어쓰기</button><button class="btn primary" data-imp="merge">합치기</button></div>`, { center: true });
  $('#sheet').querySelectorAll<HTMLElement>('[data-imp]').forEach((el) => {
    el.onclick = async () => {
      const mode = el.dataset.imp as 'merge' | 'overwrite';
      if (mode === 'overwrite' && !(await ask({ title: '지금 읽을 목록과 기록을 바꿀까요?', body: '파일 내용으로 덮어써요. 지금 내용은 사라져요', ok: '덮어쓰기', danger: true }))) return;
      try {
        const r = repo.importAll(text, mode);
        closeSheet();
        toast(mode === 'merge' ? `더했어요: 책 ${r.added.reading}권, 기록 ${r.added.records}건` : '파일 내용으로 바꿨어요');
        render();
      } catch (e) {
        toast((e as Error).message);
      }
    };
  });
}

// ---------- 디버그 모드 (앱 버전을 7번 누르거나 설정의 토글) ----------
// 켜면 도서관 요청 기록(최근 50건)·신청 팝업/내 서재 폼 구조를 이 폰에 남긴다. 끄면 기록을 지운다.
// 비밀번호·쿠키 값·회원번호·사람 이름은 가림. 도서관 이름·코드·책 정보·주소 경로·응답 코드·사이트 문구는 그대로.
let versionTaps = 0;
function debugCardHtml(on: boolean): string {
  if (!nativeUi()) return '';
  return `<section class="card">
    <h2>디버그 모드</h2>
    <label class="toggle sw"><span class="sw-text">도서관 요청 기록 남기기<small class="meta">지금은 기본으로 켜 둬요. 기록은 이 폰에만, 개인 값은 가려요. 끄면 기록을 지워요</small></span><input type="checkbox" role="switch" class="switch" id="debug-toggle" ${on ? 'checked' : ''} /></label>
    ${on ? `<div class="row wrap"><button class="btn small" data-debug="view">기록 보기 (${debugEntries().length}건)</button></div>` : ''}
    ${(() => {
      const ms = JSON.parse(localStorage.getItem('ll:v1:startup-ms') ?? '[]') as number[];
      return ms.length ? `<p class="meta num">첫 화면까지 최근 ${ms.length}번: 가운데값 ${[...ms].sort((x, y) => x - y)[Math.floor(ms.length / 2)]}ms · 마지막 ${ms[ms.length - 1]}ms</p>` : '';
    })()}
  </section>`;
}

function bindDebug(view: HTMLElement) {
  view.querySelector<HTMLInputElement>('#debug-toggle')?.addEventListener('change', (e) => {
    const on = (e.target as HTMLInputElement).checked;
    repo.saveSettings({ debug: on });
    setDebug(on);
    toast(on ? '디버그 모드를 켰어요. 문제를 다시 해 본 뒤 기록을 보내 주세요' : '디버그 모드를 끄고 기록을 지웠어요');
    render();
  });
  view.querySelector<HTMLElement>('[data-debug="view"]')?.addEventListener('click', () => debugSheet());
  // 앱 정보 카드를 7번 누르면 디버그 모드
  view.querySelector<HTMLElement>('[data-ver]')?.addEventListener('click', () => {
    if (++versionTaps < 7) return;
    versionTaps = 0;
    const on = !repo.settings().debug;
    repo.saveSettings({ debug: on });
    setDebug(on);
    toast(on ? '디버그 모드를 켰어요' : '디버그 모드를 껐어요');
    render();
  });
}

async function debugText(): Promise<string> {
  const entries = debugEntries();
  const forms = debugForms();
  const lines = [`[콩이의 도서관 디버그 기록] 앱 ${upd.current ?? (await currentVersion()) ?? '-'} · ${localStamp(new Date().toISOString()).slice(0, 16)}`];
  for (const e of entries)
    lines.push(`${localStamp(e.at).slice(5)} ${e.step} ${e.status ?? '-'} ${e.kind} ${e.length}B ${e.path}${e.messages.length ? `\n  문구: ${e.messages.join(' / ')}` : ''}${e.decision ? `\n  판단: ${e.decision}` : ''}`);
  lines.push('', '[단계 기록]', flowText());
  for (const t of Object.values(forms)) lines.push('', t);
  return lines.join('\n');
}

async function shareText(text: string, title: string) {
  if (isNative()) {
    try {
      await Share.text({ text, title });
      return;
    } catch {
      /* 아래 복사로 */
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    toast('복사했어요');
  } catch {
    toast('복사하지 못했어요');
  }
}

async function debugSheet() {
  const entries = debugEntries().slice().reverse();
  const forms = debugForms();
  openSheet(`<h2>디버그 기록</h2>
    <p class="meta">최근 ${entries.length}건 · 비밀번호·쿠키 값·회원번호·이름은 가렸어요</p>
    <div class="row wrap"><button class="btn small" data-dbg="copy">${icon('copy')} 전체 복사</button><button class="btn small ghost" data-dbg="share">공유 (카톡 등)</button></div>
    <ol class="debug-log">${entries
      .map(
        (e) => `<li><p><b>${esc(e.step)}</b> <span class="num">${e.status ?? '-'}</span> <span class="meta">${esc(localStamp(e.at).slice(11))} · ${esc(e.kind)} ${e.length}B</span></p>
        <p class="num small">${esc(e.path)}</p>${e.messages.length ? `<p class="meta">문구: ${esc(e.messages.join(' / '))}</p>` : ''}${e.decision ? `<p>판단: ${esc(e.decision)}</p>` : ''}</li>`,
      )
      .join('')}</ol>
    ${Object.entries(forms)
      .map(([k, t]) => `<details><summary>폼 구조: ${esc(k)}</summary><pre class="diag">${esc(t)}</pre></details>`)
      .join('')}
    <div class="sheet-actions"><button class="btn" data-sheet="close">닫기</button></div>`);
  const d = $('#sheet');
  d.querySelector<HTMLElement>('[data-dbg="copy"]')!.onclick = async () => {
    try {
      await navigator.clipboard.writeText(await debugText());
      toast('복사했어요');
    } catch {
      toast('복사하지 못했어요');
    }
  };
  d.querySelector<HTMLElement>('[data-dbg="share"]')!.onclick = async () => void shareText(await debugText(), '도서관 디버그 기록');
}

// ---------- 시작 ----------
// 기본 details의 키보드 조작과 접힌 본문의 탭 제외를 유지한다.
/**
 * 앱(APK)에서 도서관 홈페이지 링크는 모두 앱 안 브라우저로 연다 (바깥 브라우저는 로그인이 안 이어짐).
 * 지금 계정의 도서관(안양·의왕)이면 그 계정 쿠키를 심고, 로그인 화면으로 넘어가면 자동 재로그인 뒤 다시 연다(openInApp). 나머지는 같은 옵션으로 열기만.
 */
const LIBRARY_HOSTS = /(^|\.)(anyang\.go\.kr|uwlib\.or\.kr|uiwang\.go\.kr)$/;
async function openLibrarySite(url: string) {
  try {
    const u = new URL(url);
    const acc = activeAccount();
    const mine = siteOf(acc) === 'uiwang' ? /^(www\.)?uwlib\.or\.kr$/ : /^lib\.anyang\.go\.kr$/;
    if (acc && mine.test(u.host) && (acc.sessionState === 'ok' || acc.autoLogin)) await openInApp(acc, url);
    else await openPlainInApp(url);
  } catch (e) {
    if (e instanceof SessionExpired) toast(`다시 로그인해 주세요 (${e.autoLoginFailed ?? '로그인이 풀렸어요'})`);
    else toast(`열지 못했어요: ${(e as Error).message}`);
  }
}
if (isNative())
  document.addEventListener(
    'click',
    (ev) => {
      const a = ev.target instanceof Element ? ev.target.closest<HTMLAnchorElement>('a[href^="http"]') : null;
      if (!a) return;
      let host = '';
      try {
        host = new URL(a.href).host;
      } catch {
        return;
      }
      if (!LIBRARY_HOSTS.test(host)) return;
      ev.preventDefault();
      void openLibrarySite(a.href);
    },
    true,
  );

const pageView = $('#view');
pageView.addEventListener('click', (event) => {
  const header = event.target instanceof Element ? event.target.closest('summary') : null;
  if (!header || !(header.parentElement instanceof HTMLDetailsElement)) return;
  const top = header.getBoundingClientRect().top;
  header.focus({ preventScroll: true });
  // 페이지 끝에서 접을 때 브라우저가 스크롤 범위를 먼저 줄이지 않도록 한다.
  if (header.parentElement.open) pageView.style.minHeight = `${Math.ceil(scrollY + innerHeight)}px`;
  requestAnimationFrame(() => {
    if (!header.isConnected || document.activeElement !== header) return;
    const delta = header.getBoundingClientRect().top - top;
    if (Math.abs(delta) >= 1) window.scrollBy(0, delta);
  });
});
window.addEventListener('scroll', () => {
  // 위로 돌아갈 때 임시 여백도 함께 줄인다.
  if (pageView.style.minHeight && scrollY + innerHeight < parseFloat(pageView.style.minHeight)) {
    pageView.style.minHeight = scrollY ? `${Math.ceil(scrollY + innerHeight)}px` : '';
  }
}, { passive: true });
new ResizeObserver(() => {
  document.body.style.setProperty('--action-h', `${$('#action').offsetHeight}px`);
}).observe($('#action'));

async function loadConfig(force = true) {
  // 도서관 정보(설정)는 하루 한 번만 받는다. 오늘 받았으면 저장된 것으로
  if (!force && repo.dayCache('config', today())) {
    serverOk = true;
    return;
  }
  try {
    config = withBundledInfo(await api.config());
    repo.cacheConfig(config);
    repo.setDayCache('config', today(), 1);
    serverOk = true;
  } catch {
    serverOk = false;
  }
  render();
}

window.addEventListener('hashchange', () => {
  render();
  window.scrollTo(0, 0);
});

// ---------- 안드로이드 뒤로가기 (web/src/back.ts) ----------
// 펼친 상세(<details>)는 연 순서대로 기억해 두고, 뒤로가기는 마지막에 연 것 하나만 닫는다
const openedDetails: HTMLDetailsElement[] = [];
document.addEventListener(
  'toggle',
  (e) => {
    const d = e.target;
    if (!(d instanceof HTMLDetailsElement) || d.closest('dialog')) return;
    const i = openedDetails.indexOf(d);
    if (i >= 0) openedDetails.splice(i, 1);
    if (d.open) openedDetails.push(d);
  },
  true,
);
let lastBackAt = 0;
async function onBack() {
  while (openedDetails.length && (!openedDetails[openedDetails.length - 1]!.open || !openedDetails[openedDetails.length - 1]!.isConnected)) openedDetails.pop();
  const now = Date.now();
  const depth = search.chosen ? 2 : search.candidates ? 1 : 0;
  const step = backStep({ sheetOpen: askOpen() || readPickOpen() || cardOpen() || $<HTMLDialogElement>('#sheet').open, openDetails: openedDetails.length, batch: batchActive(), tab: currentTab(), searchDepth: depth, lastBackAt, now });
  // 시트 위에 겹친 확인 다이얼로그가 먼저
  if (step === 'closeSheet') return askOpen() ? closeAsk() : readPickOpen() ? closeReadPick() : cardOpen() ? closeCard() : closeSheet();
  if (exitReadingSelection()) return;
  if (step === 'closeDetails') {
    openedDetails.pop()!.open = false;
    return;
  }
  if (step === 'leaveBatch') {
    if (!(await ask({ title: '찾은 책을 담지 않고 닫을까요?', ok: '담지 않고 닫기', cancel: '계속 고르기' }))) return;
    cancelBatch();
    document.body.classList.remove('has-batch');
    return render();
  }
  if (step === 'searchUp') {
    // 책 상세 → (후보가 여럿이면) 후보 목록 → 처음
    if (search.chosen && search.candidates && search.candidates.length > 1) Object.assign(search, { chosen: null, availability: null, selectedLib: null, error: null });
    else Object.assign(search, { chosen: null, availability: null, candidates: null, selectedLib: null, error: null });
    render();
    return window.scrollTo(0, 0);
  }
  if (step === 'homeTab') {
    location.hash = '#search';
    return;
  }
  if (step === 'confirmExit') {
    lastBackAt = now;
    return toast('한 번 더 누르면 종료해요');
  }
  void App.exitApp();
}
/** 시스템 바 여백(--sat/--sab 등)이 실제로 몇 px 로 들어왔는지 디버그 기록에 (0 이면 시트가 시스템 바에 깔릴 수 있음) */
function recordInsets() {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;top:0;left:0;width:calc(var(--sal) + var(--sar));height:var(--sat);padding-bottom:var(--sab)';
  document.body.append(probe);
  const cs = getComputedStyle(probe);
  const raw = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || '없음';
  debugNote({
    step: '화면 여백',
    path: '',
    status: null,
    kind: 'insets',
    length: 0,
    messages: [`위 ${cs.height} · 아래 ${cs.paddingBottom} · 좌우 합 ${cs.width} · 창 ${innerWidth}x${innerHeight}`, `플러그인 값 위 ${raw('--safe-area-inset-top')} 아래 ${raw('--safe-area-inset-bottom')}`],
  });
  probe.remove();
}
trackKeyboard();
if (isNative()) void App.addListener('backButton', () => void onBack());
ensureDefaults();
setDebug(repo.settings().debug);
// 첫 화면은 폰에 저장된 마지막 데이터로 바로 그린다. 네트워크는 그린 뒤에 차례로(아래 later)
render();
recordStartup();
if (isNative()) setTimeout(recordInsets, 1500);
// 가족이 보낸 책 링크(웹: ?isbn=&t=)로 열렸으면 그 책을 바로 찾는다
if (!isNative() && /[?&](isbn|t)=/.test(location.search)) openBookLink(location.search);
if (isNative()) {
  void takeLaunch();
  resyncSchedule();
  // 앱으로 돌아올 때: 알림·링크로 열렸는지 보고, 백그라운드 작업이 쿠키를 바꿨을 수 있으니 계정 쿠키를 다시 올리게 한다
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    // 돌아올 때 콩이 인사를 새로 (시간대가 바뀌었을 수 있음)
    greetLine = null;
    resetActive();
    bg.loaded = false; // 폰 설정에서 알림을 켜고 돌아왔을 수 있다
    void loadBgStatus();
    void takeLaunch();
    render();
    void reviveLogins();
  });
}
/**
 * 로그인이 풀린 채 남은 계정을 묻지 않고 다시 로그인한다 (앱을 열 때·돌아올 때).
 * 백그라운드에서 잠깐의 오류로 실패한 가족 계정이 '로그인이 끊겼어요'로 남지 않게. 계정마다 20분에 한 번만.
 */
const revivedAt = new Map<string, number>();
async function reviveLogins() {
  if (!navigator.onLine) return;
  for (const a of accountsToRevive(accounts())) {
    if (Date.now() - Math.max(revivedAt.get(a.id) ?? 0, Date.parse(a.loginCheckedAt ?? '') || 0) < 20 * 60 * 1000) continue;
    revivedAt.set(a.id, Date.now());
    await refreshAccount(a.id, true);
  }
}
/** 첫 화면까지 걸린 시간 (앱 시작 = 웹 문서 시작 기준). 디버그 기록과 설정 > 디버그에서 본다 */
function recordStartup() {
  const ms = Math.round(performance.now());
  const key = 'll:v1:startup-ms';
  const list = [...(JSON.parse(localStorage.getItem(key) ?? '[]') as number[]), ms].slice(-10);
  localStorage.setItem(key, JSON.stringify(list));
  debugNote({ step: '앱 시작', path: '-', status: null, kind: 'timing', length: 0, messages: [`첫 화면 ${ms}ms`] });
}
const later = (ms: number, fn: () => void) => setTimeout(fn, ms);

// 도서관 정보(오늘 열었는지·휴관): 저장된 값으로 이미 그렸고, 새 값은 뒤에서
later(600, () => void loadLibInfo());

later(200, () => void loadConfig(false).then(() => {
  // 신청 요일에 처음 열면 이번 주 책을 자동으로 한 번 확인 (하루 한 번, 요청 최소화)
  const day = today();
  if (serverOk && routinePhase(day, routineWeekday()) === 'today' && !repo.dayCache('routine', day) && booksForWeek(repo.readingList().filter((i) => !isPurpleItem(i)), day).length) {
    void checkRoutine();
  }
}));

// 저장된 책 연결을 새 규칙으로 다시 본다 (퍼플은 업데이트 뒤 한 번, 읽을 목록은 하루 몇 권씩). 목록·읽음·기록은 지우지 않는다
later(3000, () => void repairLinks(repo, api, { day: today(), pickup: currentPickupId(), onUpdate: render }).catch(() => {}));

// 앱을 열 때 지금 계정의 로그인을 미리 확인 (마지막 확인이 20분보다 오래됐으면). 풀렸으면 묻지 않고 다시 로그인
if (isNative()) {
  const acc = activeAccount();
  const checked = acc?.sessionCheckedAt ? Date.parse(acc.sessionCheckedAt) : 0;
  later(1200, async () => {
    // 같은 서비스 + 같은 아이디로 두 번 생긴 계정이 있으면 하나로 (앱 시작 때 한 번)
    const merged = await dedupeOnStart().catch(() => 0);
    if (merged) {
      toast(`같은 아이디로 두 번 있던 계정 ${merged}개를 하나로 합쳤어요`);
      render();
    }
    repo.pinReadMarks();
    // 업데이트 뒤 처음이면 모든 계정을 다시 확인 (아래 한 계정 확인을 대신함)
    if (await recheckAfterUpdate().catch(() => false)) return;
    if (acc && (acc.sessionState === 'ok' || acc.autoLogin) && Date.now() - checked > 20 * 60 * 1000) await refreshAccount(acc.id, true);
    await reviveLogins();
  });
}

// 앱 시작 때 조용히 업데이트 확인 (하루 한 번만 GitHub 에 묻고, 나머지는 그날 결과를 씀)
if (isNative()) {
  later(4000, async () => {
    upd.current = await currentVersion();
    const cached = repo.dayCache<LatestRelease>('update', today());
    if (cached) {
      upd.latest = cached;
      render();
    } else void checkUpdate(true);
  });
}

if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !isNative()) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
