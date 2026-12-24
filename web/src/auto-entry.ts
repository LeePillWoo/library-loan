// 백그라운드 작업 (APK): WorkManager 가 화면 없는 WebView 로 auto.html?mode=weekly|daily 를 열면 여기서 돈다.
// 앱과 같은 주소(https://localhost)라 같은 localStorage(읽을 목록·계정·설정)를 쓴다.
// 도서관 요청·쿠키·자동 로그인·알림은 자바 AutoHost(android/…/AutoHost.java)가 한다. 우리 서버엔 책 ISBN 으로 소장 현황만 묻는다.
// - weekly: 신청 요일 아침. 이번 주 책 알림 + 자동 신청(켠 계정만) → 결과 알림 한 건
// - daily: 12시간마다 깨지만 내 서재는 하루 한 번만 읽는다(자동 로그인으로 조용히 다시 로그인). 반납 3일·1일 전, 상호대차 도착,
//   반납되면 알려줘, 학원 커리큘럼 시즌 알림(사이트는 조회하지 않고 날짜만 계산)
import { PICKUP_CONFIG } from '../../src/core/pickup.ts';
import { booksForWeek, routinePhase } from '../../src/core/routine.ts';
import { weekStart } from '../../src/core/schedule.ts';
import { toIsoDate } from '../../src/core/libraries.ts';
import {
  appliedNotice,
  arrivalNotice,
  arrivedInterloans,
  dedupe,
  dueNotices,
  lateNotice,
  pickupDeadlineNotice,
  pickupWatch,
  readyNotice,
  readyNowNotice,
  nextWeeklyAt,
  watchHit,
  watchNotice,
  weeklyReadyNotice,
  type Notice,
} from '../../src/core/notify.ts';
import { seasonAlertDue } from '../../src/core/academy.ts';
import { Api, type AppConfig } from './api.ts';
import { appliedBooks, markRecheck, runWeekly, saveAutoRun, weeklyInputFrom, type AutoRunResult } from './autorun.ts';
import { anyangSummary, loanRule, needsRecheck, recheckDue } from '../../src/core/loanrule.ts';
import { titleKey, type LibraryAccount, type MyLibraryStatus } from '../../src/core/account.ts';
import { libraryById } from '../../src/core/libraries.ts';
import type { ReadingItem } from '../../src/core/schedule.ts';
import { SessionExpired, readMyLibrary, takeLoginProblem, useHost, withSession } from './library.ts';
import { loginProblemNotice, nextLoginProblem } from '../../src/core/login-failure.ts';
import { purpleFailNotice } from '../../src/core/session.ts';
import { LocalStorageStore, Repo } from './storage.ts';
import { usePurpleHost } from './purple-client.ts';
import { refreshPurple } from './purple-sync.ts';
import { isPurpleItem, purpleNoticeText } from '../../src/core/purple.ts';
import { continueNote, isSecondCopy, secondCopyInfo, secondCopySettled, withoutLibraries } from '../../src/core/twoweek.ts';

interface AutoHostApi {
  request(id: number, json: string): void;
  cookieGet(url: string): string;
  cookieSet(url: string, jsonArray: string): void;
  cookieClear(id: number): void;
  vaultGet(key: string): string | null;
  vaultSet(key: string, value: string): void;
  vaultRemove(key: string): void;
  login(id: number, accountId: string, startUrl: string): void;
  postNotice(json: string): void;
  scheduleWeekly(epochMs: number): void;
  schedulePurple(epochMs: number): void;
  finish(json: string): void;
}

const host = (window as unknown as { AutoHost?: AutoHostApi }).AutoHost;
const pending = new Map<number, (v: unknown) => void>();
let seq = 0;
(window as unknown as { __host: (id: number, v: unknown) => void }).__host = (id, v) => {
  pending.get(id)?.(v);
  pending.delete(id);
};
function call<T>(fn: (id: number) => void): Promise<T> {
  return new Promise<T>((resolve) => {
    const id = ++seq;
    pending.set(id, resolve as (v: unknown) => void);
    fn(id);
  });
}

const repo = new Repo(new LocalStorageStore());
const today = () => toIsoDate(new Date());
const noticeId = (key: string) => {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return Math.abs(h % 100000) + 1000;
};

/** 새 알림만 폰 알림으로 보내고 앱 알림함에도 남긴다 */
function post(list: Notice[]) {
  const current = repo.currentNotices(list);
  const { fresh, sent } = dedupe(current, repo.noticeSent());
  repo.saveNoticeSent(sent);
  // 같은 날에도 실패 사유는 갱신하되 휴대폰 알림은 한 번만 보낸다.
  const saved = repo.notices();
  repo.addNotices(current.filter((n) => fresh.includes(n) || (n.target.startsWith('login:') && !saved.some((old) => old.key === n.key && old.text === n.text))));
  for (const n of fresh) host?.postNotice(JSON.stringify({ id: noticeId(n.key), title: n.title, text: n.text, target: n.target }));
}

async function main() {
  if (!host) return;
  useHost({
    request: async (o) => {
      const r = await call<{ status?: number; url?: string; body?: string; error?: string }>((id) => host.request(id, JSON.stringify(o)));
      if (r.error) throw new Error(r.error);
      return { status: r.status ?? 0, url: r.url ?? o.url, body: r.body ?? '' };
    },
    cookies: {
      get: async ({ url }) => ({ cookie: host.cookieGet(url) ?? '' }),
      set: async ({ url, cookies }) => host.cookieSet(url, JSON.stringify(cookies)),
      clear: () => call<void>((id) => host.cookieClear(id)),
      vaultGet: async ({ key }) => ({ value: host.vaultGet(key) ?? null }),
      vaultSet: async ({ key, value }) => host.vaultSet(key, value),
      vaultRemove: async ({ key }) => host.vaultRemove(key),
    },
    login: ({ accountId, startUrl }) => call((id) => host.login(id, accountId, startUrl)),
  });

  const mode = new URLSearchParams(location.search).get('mode') ?? 'daily';
  const s = repo.settings();
  const config = repo.cachedConfig<AppConfig>();
  const weekday = s.routineWeekday ?? config?.pickup.defaultRoutineWeekday ?? PICKUP_CONFIG.defaultRoutineWeekday ?? 3;
  const apiBase = s.apiBase || ((window as { LIBRARY_LOAN_API?: string }).LIBRARY_LOAN_API ?? '');
  const api = new Api(() => apiBase);
  const pickupId = s.defaultPickupId ?? config?.pickup.defaultPickupId ?? PICKUP_CONFIG.defaultPickupId;
  const day = today();
  const accounts = repo.accounts();
  const report: Record<string, unknown> = { mode, day };

  if (mode === 'purple') {
    await purpleWeekly(api, pickupId, day);
    return;
  }

  if (mode === 'weekly') {
    // 다음 주 같은 시각으로 다시 예약 (먼저 걸어 둔다: 중간에 멈춰도 다음 주는 돈다)
    host.scheduleWeekly(nextWeeklyAt(new Date(Date.now() + 60_000), weekday, s.notify.hour, s.notify.minute));
    if (routinePhase(day, weekday) !== 'today') return void (report.skipped = '신청 요일 아님');
    const books = booksForWeek(repo.readingList(), day).filter((i) => !isPurpleItem(i));
    const anyAuto = accounts.some((a) => s.autoApply[a.id]?.enabled);
    const week = weekStart(day);
    const ran = repo.autoRuns<AutoRunResult>().some((r) => r.week === week && !r.test);
    if (anyAuto && books.length && !ran) {
      const input = weeklyInputFrom(repo, day, apiBase);
      const result = await runWeekly(input, (q) => api.availability(q));
      saveAutoRun(repo, result, { holdings: result.holdings });
      // 신청된 책은 '신청됐어요' 한 건(제목·누구·어디서→받는 곳·도착 예상), 나머지가 있으면 요약 한 건
      const ok = appliedNotice(appliedBooks(result, accounts, input.pickupId, day), day, result.ranAt.slice(0, 16));
      const rest = result.rows.some((r) => r.done !== 'applied' && r.done !== 'unmanned');
      const notes: Notice[] = [...(ok ? [ok] : []), ...(rest || !ok ? [{ key: `auto:${week}:${result.test ? 't' : 'r'}`, at: day, title: '이번 주 자동 신청', text: result.summary, target: `autorun:${week}` }] : [])];
      for (const n of result.needLogin)
        notes.push({ key: `login:${n.accountId}:${day}`, at: day, title: `${accounts.find((a) => a.id === n.accountId)?.nickname ?? ''} · 앱 열어 로그인해 주세요`, text: n.reason, target: `login:${n.accountId}` });
      const choices = result.rows.filter((r) => /판 고르기/.test(r.note));
      if (choices.length) notes.push({ key: `choices:${week}`, at: day, title: '판을 골라 주세요', text: `${choices.map((r) => r.title).join(' · ')}: 최신판을 기다릴지 옛 판을 빌릴지`, target: 'choices' });
      post(notes);
      report.summary = result.summary;
    } else if (s.notify.weekly) {
      const n = weeklyReadyNotice(day, books.map((b) => b.title));
      if (n) post([n]);
    }
    return;
  }

  // daily
  const notes: Notice[] = [];
  let arrivals = repo.arrivals();
  /** 찾아가야 할 책: 새로 도착(무인예약 기기·예약) 알림, 찾아갈 기한 하루 전 알림 */
  const pickupNotes = (a: LibraryAccount, st: MyLibraryStatus, fresh: boolean) => {
    const pw = pickupWatch(a.id, st, arrivals, day);
    // 이 계정 것만 바꿔 끼운다
    arrivals = { ...Object.fromEntries(Object.entries(arrivals).filter(([k]) => !k.startsWith(`${a.id}|`))), ...pw.arrivals };
    if (fresh && s.notify.arrival) {
      const n = readyNotice(a.nickname, pw.newly.filter((w) => w.kind !== 'interloan'), day);
      if (n) notes.push(n);
    }
    if (s.notify.due) {
      const n = pickupDeadlineNotice(a.nickname, pw.waiting, day);
      if (n) notes.push(n);
    }
  };
  const lastSync = s.lastSyncAt ? Date.parse(s.lastSyncAt) : 0;
  const syncDue = Date.now() - lastSync > 20 * 3600_000;
  let synced = false;
  for (const a of accounts) {
    if (a.sessionState !== 'ok' && !a.autoLogin) continue;
    if (!syncDue) {
      // 오늘 이미 읽었으면 저장된 내용으로 반납 알림만
      if (s.notify.due && a.status) notes.push(...dueNotices(a.nickname, a.status.loans, day));
      if (a.status) pickupNotes(a, a.status, false);
      continue;
    }
    {
      try {
        const prev = a.status?.interloans;
        const r = await withSession(a, () => readMyLibrary(a, day));
        repo.updateAccount(a.id, { status: r.status, sessionState: 'ok', sessionCheckedAt: new Date().toISOString(), loginProblem: nextLoginProblem(a.loginProblem, 'ok', takeLoginProblem(a.id)) });
        synced = true;
        if (s.notify.due) notes.push(...dueNotices(a.nickname, r.status.loans, day));
        if (s.notify.arrival) {
          const n = arrivalNotice(a.nickname, arrivedInterloans(prev, r.status.interloans), day);
          if (n) notes.push(n);
        }
        pickupNotes(a, r.status, true);
      } catch (e) {
        if (e instanceof SessionExpired) {
          // 비밀번호가 바뀌었거나 변경이 필요하면 그 계정에만 그 안내 (다시 시도하지 않음: 계정 잠김 방지)
          const problem = nextLoginProblem(a.loginProblem, 'expired', e.loginProblem ?? takeLoginProblem(a.id));
          repo.updateAccount(a.id, { sessionState: 'expired', loginProblem: problem, loginFail: e.autoLoginFailed ?? null });
          if (problem) notes.push(loginProblemNotice(a, problem, day));
          else notes.push({ key: `login:${a.id}:${day}`, at: day, title: `${a.nickname} · 앱 열어 로그인해 주세요`, text: e.autoLoginFailed ?? '로그인이 풀렸어요', target: `login:${a.id}` });
        }
      }
    }
  }
  if (synced) repo.saveSettings({ ...repo.settings(), lastSyncAt: new Date().toISOString() });
  repo.saveArrivals(arrivals);
  report.synced = synced;

  // 읽을 목록 다시 확인: 신청일이 지났는데 안양에 대출가능이 없던 책. 반납예정일 다음 날부터(없으면 매일), 한 번에 최대 5권
  try {
    report.recheck = await recheckReading(notes, apiBase, api, pickupId, day);
  } catch (e) {
    report.recheckError = String((e as Error)?.message ?? e);
  }

  // 학원 커리큘럼 시즌 알림: 다음 시즌 시작 14일 전·11일 전·7일 전 (새 커리큘럼을 가져오면 끝)
  if (s.seasonNotify !== false) {
    for (const st of repo.students()) {
      const sent = st.seasonSent ?? [];
      const due = seasonAlertDue(st.seasonStart ?? null, day, sent);
      if (!due) continue;
      const when = `${Number(st.seasonStart!.slice(5, 7))}/${Number(st.seasonStart!.slice(8, 10))}`;
      notes.push({
        key: `season:${st.id}:${st.seasonStart}:${due}`,
        at: day,
        // 이름은 보관함에만 있어 백그라운드에선 꺼내지 않는다
        title: '다음 시즌 학원 커리큘럼이 나올 때예요',
        text: due === 'last' ? `${when} 시작까지 1주 남았어요. 커리큘럼을 확인해 보세요` : `${when} 시작 전에 커리큘럼을 확인해 보세요`,
        target: `academy:${st.id}`,
      });
      repo.updateStudent(st.id, { seasonSent: [...sent, due] });
    }
  }

  if (s.notify.watch) {
    const list = repo.watch();
    for (const w of list) {
      if (w.notifiedAt) continue;
      try {
        const av = await api.availability({ isbn: w.isbn13, title: w.title, uiwang: true });
        const hit = watchHit(av.holdings, s.myLibraryIds);
        if (hit) {
          notes.push(watchNotice(w, hit, day));
          w.notifiedAt = day;
        }
      } catch {
        /* 다음에 */
      }
    }
    repo.saveWatch(list);
  }
  post(notes);
  report.notices = notes.length;

}

/** 신청이 됐는지: 이 폰의 신청 기록(성공) 또는 가족 계정 내 서재의 진행 중 상호대차·대출·무인예약 */
function appliedFor(item: ReadingItem, accounts: LibraryAccount[]): boolean {
  // 2주 연속 책의 둘째 주 분: 같은 책 신청이 2건이어야 신청됨 (twoweek.ts)
  if (isSecondCopy(item)) return secondCopyInfo(item, accounts, repo.applyLog(), today()).done;
  const k = titleKey(item.title);
  const log = repo.applyLog().some((l) => l.ok && !l.test && ((item.isbn13 && l.isbn13 === item.isbn13) || titleKey(l.title) === k) && (!item.week || l.at.slice(0, 10) >= item.week));
  if (log) return true;
  return accounts.some((a) => !!a.status && (a.status.interloans.some((i) => i.active && titleKey(i.title) === k) || a.status.loans.some((l) => titleKey(l.title) === k) || a.status.reservations.some((r) => r.active && r.unmanned && titleKey(r.title) === k)));
}

async function recheckReading(notes: Notice[], apiBase: string, api: Api, pickupId: string, day: string): Promise<number> {
  const s = repo.settings();
  const weekday = s.routineWeekday ?? 2;
  const accounts = repo.accounts();
  const applyDateOf = (week: string) => {
    const [y, m, d] = week.split('-').map(Number);
    return new Date(Date.UTC(y!, m! - 1, d! + ((weekday + 6) % 7))).toISOString().slice(0, 10);
  };
  const now = new Date();
  const reading = repo.readingList();
  // 퍼플 책은 상호대차하지 않으니 다시 확인하지 않는다
  const due = reading.filter((i) => !isPurpleItem(i) && !secondCopySettled(i) && needsRecheck(i, day, applyDateOf, appliedFor(i, accounts)) && recheckDue(i.recheck, now)).slice(0, 5);
  // 신청된 책은 다시 확인 끝
  for (const i of reading) if (i.recheck && appliedFor(i, accounts)) i.recheck = null;
  const ready: ReadingItem[] = [];
  const holdings: Record<string, Awaited<ReturnType<Api['availability']>>['holdings']> = {};
  for (const item of due) {
    try {
      const av = await api.availability({ isbn: item.isbn13!, title: item.title, pickup: pickupId, savedPickup: s.defaultPickupId, uiwang: true });
      holdings[item.id] = av.holdings;
      // 둘째 주 분은 첫 주 책을 보낸 도서관을 빼고 본다
      const info = isSecondCopy(item) ? secondCopyInfo(item, accounts, repo.applyLog(), day) : null;
      const hs = info ? withoutLibraries(av.holdings, info.excludeLibraryIds) : av.holdings;
      // 첫 주 도서관에만 있으면 첫 주 책을 이어 읽기 (더 묻지 않음)
      if (info?.first && !hs.some((h) => libraryById(h.libraryId)?.city === 'anyang')) {
        item.flag = continueNote(info);
        item.recheck = null;
        continue;
      }
      markRecheck(item, hs, day, now.toISOString());
      const rule = loanRule({ holdings: hs, reading: true, needBy: item.needBy, today: day, pickupId });
      const sent = item.recheck!.sent ?? [];
      if (anyangSummary(hs, day).state === 'available') ready.push(item);
      if (item.needBy && (rule.deadline === 'tight' || rule.deadline === 'late') && !sent.includes(`late:${item.needBy}`)) {
        notes.push(lateNotice(item.title, item.needBy, rule.alternatives, day));
        item.recheck!.sent = [...sent, `late:${item.needBy}`];
      }
    } catch {
      /* 다음에 */
    }
  }
  // 대출가능해진 책: 자동 신청 켠 계정이 있으면 바로 상호대차, 아니면(또는 못 했으면) '지금 신청하세요'
  if (ready.length) {
    const anyAuto = accounts.some((a) => s.autoApply[a.id]?.enabled);
    let done = new Set<string>();
    if (anyAuto) {
      const input = weeklyInputFrom(repo, day, apiBase);
      input.reading = reading;
      const result = await runWeekly(input, (q) => api.availability(q), ready);
      saveAutoRun(repo, { ...result, week: `${result.week}:recheck` }, { moveItems: false, holdings: result.holdings });
      const n = appliedNotice(appliedBooks(result, repo.accounts(), input.pickupId, day), day, result.ranAt.slice(0, 16));
      if (n) notes.push(n);
      done = new Set(result.rows.filter((r) => r.done === 'applied' || r.done === 'unmanned').map((r) => r.itemId));
    }
    for (const item of ready) {
      if (done.has(item.id)) {
        item.recheck = null;
        continue;
      }
      const libs = (holdings[item.id] ?? []).filter((h) => h.state === 'available' && libraryById(h.libraryId)?.city === 'anyang').map((h) => libraryById(h.libraryId)?.name ?? h.libraryId);
      notes.push(readyNowNotice(item.title, libs, day));
    }
  }
  // saveAutoRun 이 읽을 목록을 다시 저장했을 수 있으니 다시 확인 표시만 합쳐 저장
  const latest = repo.readingList();
  for (const i of latest) {
    const mine = reading.find((x) => x.id === i.id);
    if (mine && mine.recheck !== undefined) i.recheck = mine.recheck;
  }
  repo.saveReadingList(latest);
  return due.length;
}

/**
 * 매주 월요일 오전 11시: 로그인 유지를 켠 퍼플 계정마다 이번 주 추천을 받아 소장을 찾고 알린다.
 * 퍼플은 폰에서 퍼플 서버로 직접(AutoHost), 도서관 소장은 우리 서버에 책 제목·ISBN 만. 알림을 누르면 퍼플 탭.
 */
async function purpleWeekly(api: Api, pickupId: string, day: string) {
  if (!host) return;
  // 다음 주 월요일을 먼저 걸어 둔다 (중간에 멈춰도 다음 주는 돈다)
  host.schedulePurple(nextWeeklyAt(new Date(Date.now() + 60_000), 1, 11, 0));
  usePurpleHost({
    request: async (o) => {
      const r = await call<{ status?: number; body?: string; error?: string }>((id) =>
        host.request(id, JSON.stringify({ url: o.url, method: o.method, headers: o.headers, ...(o.json !== undefined ? { body: JSON.stringify(o.json) } : {}) })),
      );
      if (r.error) throw new Error(r.error);
      return { status: r.status ?? 0, body: r.body ?? '' };
    },
    vaultGet: async (key) => host.vaultGet(key) ?? null,
  });
  const accs = repo.purpleAccounts().filter((a) => a.autoLogin);
  const notes: Notice[] = [];
  for (const a of accs) {
    // 비밀번호가 틀렸거나 없다고 한 계정은 사람이 고칠 때까지 다시 시도하지 않는다 (계정 잠김 방지)
    const who = accs.length > 1 ? `${a.nickname.trim() || '퍼플 계정'} · ` : '';
    if (a.loginIssue === 'needPassword') {
      const n = purpleFailNotice(a.lastError ?? 'need-password', who);
      notes.push({ key: `purple-fail:${a.id}:${day}`, at: day, title: n.title, text: n.text, target: 'accounts' });
      continue;
    }
    try {
      const w = await refreshPurple(repo, api, a.id, { today: day, pickup: pickupId });
      repo.updatePurpleAccount(a.id, { lastFetchedAt: new Date().toISOString(), lastError: null, lastCount: w.entries.length });
      if (w.entries.length) notes.push({ key: `purple:${a.id}:${w.week}`, at: day, title: `${who}퍼플 이번 주 추천`, text: purpleNoticeText(w.entries), target: 'purple' });
    } catch (e) {
      // 도서관 계정과 같은 말로: 로그인 문제면 '앱 열어 로그인해 주세요' → 누르면 로그인 관리
      const n = purpleFailNotice((e as Error).message, who);
      repo.updatePurpleAccount(a.id, { lastFetchedAt: new Date().toISOString(), lastError: n.text, loginIssue: n.issue });
      notes.push({ key: `purple-fail:${a.id}:${day}`, at: day, title: n.title, text: n.text, target: n.issue ? 'accounts' : 'purple' });
    }
  }
  post(notes);
}

main().then(
  () => host?.finish(JSON.stringify({ ok: true })),
  (e) => host?.finish(JSON.stringify({ ok: false, error: String((e as Error)?.message ?? e) })),
);
