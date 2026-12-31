// 백그라운드 작업 (APK): WorkManager 가 화면 없는 WebView 로 auto.html?mode=weekly|daily 를 열면 여기서 돈다.
// 앱과 같은 주소(https://localhost)라 같은 localStorage(읽을 목록·계정·설정)를 쓴다.
// 도서관 요청·쿠키·자동 로그인·알림은 자바 AutoHost(android/…/AutoHost.java)가 한다. 우리 서버엔 책 ISBN 으로 소장 현황만 묻는다.
// - weekly: 신청 요일 아침. 이번 주 책 알림 + 자동 신청(켠 계정만) → 결과 알림 한 건
// - daily: 12시간마다 깨지만 내 서재는 하루 한 번만 읽는다(자동 로그인으로 조용히 다시 로그인). 반납 3일·1일 전, 상호대차 도착,
//   반납되면 알려줘, 학원 커리큘럼 시즌 알림(사이트는 조회하지 않고 날짜만 계산)
import type { LibInfoDoc } from '../../src/core/libinfo.ts';
import { PICKUP_CONFIG } from '../../src/core/pickup.ts';
import { booksForWeek, routinePhase } from '../../src/core/routine.ts';
import { weekStart } from '../../src/core/schedule.ts';
import { localDay, toIsoDate } from '../../src/core/libraries.ts';
import {
  arrivalNotice,
  arrivedInterloans,
  dedupe,
  dueNotices,
  lateNotice,
  noticeName,
  pickupDeadlineNotice,
  pickupWatch,
  readyNotice,
  noticePayload,
  readyNowNotices,
  nextWeeklyAt,
  watchHit,
  watchNotice,
  weeklyReadyNotice,
  type Notice,
} from '../../src/core/notify.ts';
import { seasonAlertDue } from '../../src/core/academy.ts';
import { Api, type AppConfig } from './api.ts';
import { linkBroken, sameTitle } from '../../src/core/same-book.ts';
import { wrongBook, anyangUnknown, markRecheck, noticeForRun, runWeekly, saveAutoRun, saveFailedRun, weeklyInputFrom, weeklyMissed, type AutoRunResult } from './autorun.ts';
import { runErrorNotice, runMissedNotice } from '../../src/core/run-notice.ts';
import { anyangSummary, loanRule, needsRecheck, recheckDue } from '../../src/core/loanrule.ts';
import type { LibraryAccount, MyLibraryStatus } from '../../src/core/account.ts';
import { libraryById } from '../../src/core/libraries.ts';
import type { ReadingItem } from '../../src/core/schedule.ts';
import type { InterloanItem } from '../../src/sources/anyang-mypage.ts';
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
  /** 신청 중에 끊기면(앱을 엶·시간 초과) 자바가 대신 띄울 알림. 빈 글이면 지움 */
  setInterruptNotice(json: string): void;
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

/** 새 알림만 폰 알림으로 보내고 앱 알림함에도 남긴다 */
function post(list: Notice[]) {
  const current = repo.currentNotices(list);
  const { fresh, sent } = dedupe(current, repo.noticeSent());
  repo.saveNoticeSent(sent);
  // 같은 날에도 실패 사유는 갱신하되 휴대폰 알림은 한 번만 보낸다.
  const saved = repo.notices();
  repo.addNotices(current.filter((n) => fresh.includes(n) || (n.target.startsWith('login:') && !saved.some((old) => old.key === n.key && old.text === n.text))));
  for (const n of fresh) host?.postNotice(JSON.stringify(noticePayload(n)));
}

/** 신청 실행은 7분 안에 (자바 쪽 한도 8분 전에 스스로 끝내고 알린다) */
const RUN_LIMIT_MS = 7 * 60_000;
const withLimit = <T>(p: Promise<T>) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error('시간 초과')), RUN_LIMIT_MS))]);

/** 신청하는 동안만: 중간에 끊겨도 말없이 끝나지 않게 */
async function guarded<T>(day: string, fn: () => Promise<T>): Promise<T> {
  host?.setInterruptNotice(JSON.stringify(noticePayload(runErrorNotice(day, ''))));
  try {
    return await withLimit(fn());
  } finally {
    host?.setInterruptNotice('');
  }
}

/** 결과 알림에 이미 들어간 로그인 안내: 앱 알림함에만 남기고, 같은 날 폰 알림을 또 보내지 않는다 */
function keepLoginNotices(result: AutoRunResult, day: string) {
  const list = result.needLogin.map((n) => ({ key: `login:${n.accountId}:${day}`, at: day, title: '로그인이 풀렸어요', text: n.reason, target: `login:${n.accountId}` }));
  if (!list.length) return;
  repo.saveNoticeSent([...repo.noticeSent(), ...list.flatMap((n) => [n.key, n.key.replace('login:', 'login-problem:')])].slice(-300));
  repo.addNotices(list);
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
    // 다음 주 시각을 먼저 정해 둔다. 실제 예약은 자바가 이 실행이 끝날 때 (실행 중에 걸면 자기 자신이 취소된다)
    host.scheduleWeekly(nextWeeklyAt(new Date(Date.now() + 60_000), weekday, s.notify.hour, s.notify.minute));
    const phase = routinePhase(day, weekday);
    // 폰 꺼짐·절전으로 날이 지나 깨어남: 마음대로 신청하지 않고 알린다
    if (phase === 'after' && weeklyMissed(repo, day, weekday)) post([runMissedNotice(day, weekStart(day))]);
    if (phase !== 'today') return void (report.skipped = '신청 요일 아님');
    const books = booksForWeek(repo.readingList(), day).filter((i) => !isPurpleItem(i));
    const anyAuto = accounts.some((a) => s.autoApply[a.id]?.enabled);
    const week = weekStart(day);
    const ran = repo.autoRuns<AutoRunResult>().some((r) => r.week === week && !r.test);
    if (anyAuto && books.length && !ran) {
      try {
        const input = weeklyInputFrom(repo, day, apiBase);
        const result = await guarded(day, () => runWeekly(input, (q) => api.availability(q)));
        saveAutoRun(repo, result, { holdings: result.holdings });
        keepLoginNotices(result, day);
        // 성공·일부·실패 모두 한 건 (누르면 결과 화면)
        post([noticeForRun(result, accounts, input.pickupId, day, `auto:${week}:r`, repo.cachedLibInfo<LibInfoDoc>()?.doc)]);
        report.summary = result.summary;
      } catch (e) {
        const n = runErrorNotice(day, String((e as Error)?.message ?? e));
        saveFailedRun(repo, day, n.title);
        post([n]);
        throw e;
      }
    } else if (s.notify.weekly && !ran) {
      const n = weeklyReadyNotice(day, books.map((b) => b.title));
      if (n) post([n]);
    }
    return;
  }

  // daily
  const notes: Notice[] = [];
  // 신청 요일이 지났는데 주간 실행이 없었으면 한 번 알린다 (폰 꺼짐·절전, 앱을 켜 둔 채 지나감)
  if (routinePhase(day, weekday) === 'after' && weeklyMissed(repo, day, weekday)) notes.push(runMissedNotice(day, weekStart(day)));
  let arrivals = repo.arrivals();
  /**
   * 찾아가야 할 책: 새로 도착한 책(상호대차·예약·무인예약 기기) 알림, 찾아갈 기한 하루 전 알림.
   * 새로 도착했는지는 지난번 이 작업이 적어 둔 arrivals 로 본다. 앱이나 주간 실행이 내 서재를 먼저 읽어 갔어도 빠지지 않게
   * (prev = 이번에 직접 읽었을 때 그 전 상호대차 목록)
   */
  const pickupNotes = (a: LibraryAccount, st: MyLibraryStatus, prev?: InterloanItem[] | null) => {
    const pw = pickupWatch(a.id, st, arrivals, day);
    const changed = prev === undefined ? [] : arrivedInterloans(prev, st.interloans);
    const key = (i: InterloanItem) => `${a.id}|i|${i.title}|${i.requestedAt ?? ''}`;
    const arrived = st.interloans.filter((i) => changed.includes(i) || (key(i) in pw.arrivals && !(key(i) in arrivals)));
    // 이 계정 것만 바꿔 끼운다
    arrivals = { ...Object.fromEntries(Object.entries(arrivals).filter(([k]) => !k.startsWith(`${a.id}|`))), ...pw.arrivals };
    if (s.notify.arrival) {
      const n = [arrivalNotice(a.nickname, arrived, day, noticeName(a, accounts)), readyNotice(a.nickname, pw.newly.filter((w) => w.kind !== 'interloan'), day, noticeName(a, accounts))];
      notes.push(...n.filter((x): x is Notice => !!x));
    }
    if (s.notify.due) {
      const n = pickupDeadlineNotice(a.nickname, pw.waiting, day, noticeName(a, accounts));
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
      if (s.notify.due && a.status) notes.push(...dueNotices(a.nickname, a.status.loans, day, noticeName(a, accounts)));
      if (a.status) pickupNotes(a, a.status);
      continue;
    }
    {
      try {
        const prev = a.status?.interloans ?? null;
        const r = await withSession(a, () => readMyLibrary(a, day));
        repo.updateAccount(a.id, { status: r.status, sessionState: 'ok', sessionCheckedAt: new Date().toISOString(), loginProblem: nextLoginProblem(a.loginProblem, 'ok', takeLoginProblem(a.id)) });
        synced = true;
        if (s.notify.due) notes.push(...dueNotices(a.nickname, r.status.loans, day, noticeName(a, accounts)));
        pickupNotes(a, r.status, prev);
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
    const hits = new Set<string>();
    for (const w of list) {
      if (w.notifiedAt) continue;
      try {
        const av = await api.availability({ isbn: w.isbn13, title: w.title, uiwang: true });
        if (linkBroken({ title: w.title }, av.book)) continue; // 다른 책의 소장으로 알리지 않는다
        const hit = watchHit(av.holdings, s.myLibraryIds);
        if (hit) {
          notes.push(watchNotice(w, hit, day));
          hits.add(w.isbn13);
        }
      } catch {
        /* 다음에 */
      }
    }
    // 묻는 사이 넣거나 뺀 책은 그대로 두고 알린 표시만 더한다
    if (hits.size) repo.saveWatch(repo.watch().map((w) => (hits.has(w.isbn13) ? { ...w, notifiedAt: day } : w)));
  }
  post(notes);
  repo.saveArrivals(arrivals); // 알린 뒤에 적는다: 중간에 끊겨도 도착 알림이 빠지지 않게
  report.notices = notes.length;

}

/** 신청이 됐는지: 이 폰의 신청 기록(성공) 또는 가족 계정 내 서재의 진행 중 상호대차·대출·무인예약 */
function appliedFor(item: ReadingItem, accounts: LibraryAccount[]): boolean {
  // 2주 연속 책의 둘째 주 분: 같은 책 신청이 2건이어야 신청됨 (twoweek.ts)
  if (isSecondCopy(item)) return secondCopyInfo(item, accounts, repo.applyLog(), today()).done;
  const same = (t: string) => sameTitle(item.title, t);
  const log = repo.applyLog().some((l) => l.ok && !l.test && ((item.isbn13 && l.isbn13 === item.isbn13) || same(l.title)) && (!item.week || localDay(l.at) >= item.week));
  if (log) return true;
  return accounts.some((a) => !!a.status && (a.status.interloans.some((i) => i.active && same(i.title)) || a.status.loans.some((l) => same(l.title)) || a.status.reservations.some((r) => r.active && r.unmanned && same(r.title))));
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
  const before = new Map(reading.map((i) => [i.id, JSON.stringify(i.recheck ?? null)]));
  // 퍼플 책은 상호대차하지 않으니 다시 확인하지 않는다
  const due = reading.filter((i) => !isPurpleItem(i) && !secondCopySettled(i) && needsRecheck(i, day, applyDateOf, appliedFor(i, accounts)) && recheckDue(i.recheck, now)).slice(0, 5);
  // 신청된 책은 다시 확인 끝
  for (const i of reading) if (i.recheck && appliedFor(i, accounts)) i.recheck = null;
  const ready: ReadingItem[] = [];
  const continued = new Set<string>();
  const mismatched = new Map<string, string>();
  const holdings: Record<string, Awaited<ReturnType<Api['availability']>>['holdings']> = {};
  for (const item of due) {
    try {
      const av = await api.availability({ isbn: item.isbn13!, title: item.title, authors: item.authors, pickup: pickupId, savedPickup: s.defaultPickupId, uiwang: true });
      if (anyangUnknown(av.holdings)) continue; // 못 읽은 것은 '없음'이 아니다. 다음에 다시
      // 붙어 있는 도서관 책이 이 책이 아닐 수 있으면 신청·알림을 멈추고 고르게 한다
      const issue = wrongBook(item, av);
      if (issue) {
        mismatched.set(item.id, issue);
        notes.push({ key: `choice:${item.id}:${item.isbn13}`, at: day, title: `${item.title} · 맞는 책인지 확인해 주세요`, text: issue, target: 'reading' });
        continue;
      }
      holdings[item.id] = av.holdings;
      // 둘째 주 분은 첫 주 책을 보낸 도서관을 빼고 본다
      const info = isSecondCopy(item) ? secondCopyInfo(item, accounts, repo.applyLog(), day) : null;
      const hs = info ? withoutLibraries(av.holdings, info.excludeLibraryIds) : av.holdings;
      // 첫 주 도서관에만 있으면 첫 주 책을 이어 읽기 (더 묻지 않음)
      if (info?.first && !hs.some((h) => libraryById(h.libraryId)?.city === 'anyang')) {
        item.flag = continueNote(info);
        continued.add(item.id);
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
      try {
        const result = await guarded(day, () => runWeekly(input, (q) => api.availability(q), ready));
        saveAutoRun(repo, { ...result, week: `${result.week}:recheck` }, { moveItems: false, holdings: result.holdings });
        keepLoginNotices(result, day);
        // 뒤에 남은 확인을 기다리지 않고 바로 (그 사이 끊겨도 결과는 알린다)
        post([noticeForRun(result, repo.accounts(), input.pickupId, day, `recheck:${day}:${ready.map((r) => r.title).sort().join(',')}`.slice(0, 300), repo.cachedLibInfo<LibInfoDoc>()?.doc)]);
        done = new Set(result.rows.filter((r) => r.done === 'applied' || r.done === 'unmanned').map((r) => r.itemId));
      } catch (e) {
        const n = runErrorNotice(day, String((e as Error)?.message ?? e));
        saveFailedRun(repo, day, n.title);
        post([n]);
      }
    }
    const now: { title: string; libraries: string[] }[] = [];
    for (const item of ready) {
      if (done.has(item.id)) {
        item.recheck = null;
        continue;
      }
      const libraries = (holdings[item.id] ?? []).filter((h) => h.state === 'available' && libraryById(h.libraryId)?.city === 'anyang').map((h) => libraryById(h.libraryId)?.name ?? h.libraryId);
      now.push({ title: item.title, libraries });
    }
    // 자동 신청을 켰으면 위 결과 알림에 이유가 들어 있다
    const n = anyAuto ? null : readyNowNotices(now, day);
    if (n) notes.push(n);
  }
  // saveAutoRun 이 읽을 목록을 다시 저장했을 수 있으니 다시 확인 표시와 이번에 붙인 이어 읽기 안내만 합쳐 저장
  const latest = repo.readingList();
  for (const i of latest) {
    const mine = reading.find((x) => x.id === i.id);
    // 확인하는 사이 사람이 다른 책으로 바꿨으면 그 책의 것이 아니다
    if (!mine || mine.isbn13 !== i.isbn13 || mine.title !== i.title) continue;
    if (JSON.stringify(mine.recheck ?? null) !== before.get(i.id)) i.recheck = mine.recheck;
    if (continued.has(i.id)) i.flag = mine.flag;
    if (mismatched.has(i.id)) i.needsChoice = mismatched.get(i.id);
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
  // 다음 주 월요일 시각을 먼저 정해 둔다 (실제 예약은 이 실행이 끝날 때)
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
