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
  arrivalNotice,
  arrivedInterloans,
  dedupe,
  dueNotices,
  nextWeeklyAt,
  watchHit,
  watchNotice,
  weeklyReadyNotice,
  type Notice,
} from '../../src/core/notify.ts';
import { seasonAlertDue } from '../../src/core/academy.ts';
import { Api, type AppConfig } from './api.ts';
import { runWeekly, saveAutoRun, weeklyInputFrom, type AutoRunResult } from './autorun.ts';
import { SessionExpired, readMyLibrary, useHost, withSession } from './library.ts';
import { LocalStorageStore, Repo } from './storage.ts';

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
  const { fresh, sent } = dedupe(list, repo.noticeSent());
  repo.saveNoticeSent(sent);
  repo.addNotices(fresh);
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

  if (mode === 'weekly') {
    // 다음 주 같은 시각으로 다시 예약 (먼저 걸어 둔다: 중간에 멈춰도 다음 주는 돈다)
    host.scheduleWeekly(nextWeeklyAt(new Date(Date.now() + 60_000), weekday, s.notify.hour, s.notify.minute));
    if (routinePhase(day, weekday) !== 'today') return void (report.skipped = '신청 요일 아님');
    const books = booksForWeek(repo.readingList(), day);
    const anyAuto = accounts.some((a) => s.autoApply[a.id]?.enabled);
    const week = weekStart(day);
    const ran = repo.autoRuns<AutoRunResult>().some((r) => r.week === week && !r.test);
    if (anyAuto && books.length && !ran) {
      const result = await runWeekly(weeklyInputFrom(repo, day, apiBase), (q) => api.availability(q));
      saveAutoRun(repo, result);
      const notes: Notice[] = [{ key: `auto:${week}:${result.test ? 't' : 'r'}`, at: day, title: '이번 주 자동 신청', text: result.summary, target: `autorun:${week}` }];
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
  const lastSync = s.lastSyncAt ? Date.parse(s.lastSyncAt) : 0;
  const syncDue = Date.now() - lastSync > 20 * 3600_000;
  let synced = false;
  for (const a of accounts) {
    if (a.sessionState !== 'ok' && !a.autoLogin) continue;
    if (!syncDue) {
      // 오늘 이미 읽었으면 저장된 내용으로 반납 알림만
      if (s.notify.due && a.status) notes.push(...dueNotices(a.nickname, a.status.loans, day));
      continue;
    }
    {
      try {
        const prev = a.status?.interloans;
        const r = await withSession(a, () => readMyLibrary(a, day));
        repo.updateAccount(a.id, { status: r.status, sessionState: 'ok', sessionCheckedAt: new Date().toISOString() });
        synced = true;
        if (s.notify.due) notes.push(...dueNotices(a.nickname, r.status.loans, day));
        if (s.notify.arrival) {
          const n = arrivalNotice(a.nickname, arrivedInterloans(prev, r.status.interloans), day);
          if (n) notes.push(n);
        }
      } catch (e) {
        if (e instanceof SessionExpired) {
          repo.updateAccount(a.id, { sessionState: 'expired' });
          notes.push({ key: `login:${a.id}:${day}`, at: day, title: `${a.nickname} · 앱 열어 로그인해 주세요`, text: e.autoLoginFailed ?? '로그인이 풀렸어요', target: `login:${a.id}` });
        }
      }
    }
  }
  if (synced) repo.saveSettings({ ...repo.settings(), lastSyncAt: new Date().toISOString() });
  report.synced = synced;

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

main().then(
  () => host?.finish(JSON.stringify({ ok: true })),
  (e) => host?.finish(JSON.stringify({ ok: false, error: String((e as Error)?.message ?? e) })),
);
