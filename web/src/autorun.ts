// 주간 자동 신청 실행. 앱 화면(지금 할까요?)과 백그라운드(화면 없는 WebView, web/src/auto-entry.ts)가 같이 쓴다.
// 판단은 src/core/autoapply.ts, 도서관과 주고받기는 library.ts (세션 끊기면 묻지 않고 재로그인).
// 신청은 폰에서만 한다. 우리 서버에는 책 ISBN 으로 소장 현황만 묻는다(계정·쿠키 없음).
import type { LibraryAccount, MyLibraryStatus } from '../../src/core/account.ts';
import { arrivalText } from '../../src/core/arrival.ts';
import { planAutoApply, summarizeRun, type AutoApplySettings, type AutoBookInput } from '../../src/core/autoapply.ts';
import { libraryById } from '../../src/core/libraries.ts';
import { failReason, walkInGuide, type WalkInGuide } from '../../src/core/walkin.ts';
import type { Rules } from '../../src/core/quota.ts';
import { booksForWeek } from '../../src/core/routine.ts';
import { weekStart, type ReadingItem } from '../../src/core/schedule.ts';
import type { Availability } from './api.ts';
import { DEFAULT_AUTO_APPLY } from '../../src/core/autoapply.ts';
import { PICKUP_CONFIG } from '../../src/core/pickup.ts';
import { RULES } from '../../src/core/quota.ts';
import type { AppConfig } from './api.ts';
import { SessionExpired, prepareApply, readMyLibrary, submitApply, withSession } from './library.ts';
import { newId, type Repo } from './storage.ts';

export interface AutoRunInput {
  today: string;
  accounts: LibraryAccount[];
  autoSettings: Record<string, AutoApplySettings>;
  reading: ReadingItem[];
  pickupId: string;
  savedPickupId: string | null;
  myLibraryIds: string[];
  applyLog: { accountId: string; accountName: string; title: string; isbn13?: string | null; ok: boolean; test: boolean; at: string; kind: 'interloan' | 'reservation' }[];
  rules: Rules;
  apiBase: string;
}

export type AutoDone = 'applied' | 'reserved' | 'deferred' | 'walkIn' | 'notice' | 'failed' | 'skipped';

export interface AutoRunResult {
  week: string;
  ranAt: string;
  test: boolean;
  summary: string;
  rows: { itemId: string; title: string; isbn13: string | null; done: AutoDone; note: string; accountId?: string; libraryName?: string; deferTo?: string; reason?: string; guide?: WalkInGuide; retryTo?: string }[];
  statuses: Record<string, MyLibraryStatus>;
  /** 다시 로그인이 필요한 계정과 이유 */
  needLogin: { accountId: string; reason: string }[];
}

const nextMonday = (iso: string) => {
  const [y, m, d] = weekStart(iso).split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + 7)).toISOString().slice(0, 10);
};

/** 실패하면 1번만 다시 (네트워크 오류 등). 세션 끊김은 withSession 이 처리 */
async function once<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof SessionExpired) throw e;
    await new Promise((r) => setTimeout(r, 3000));
    return fn();
  }
}

export async function runWeekly(input: AutoRunInput, availability: (q: { isbn: string; title: string; pickup: string; savedPickup: string | null }) => Promise<Availability>): Promise<AutoRunResult> {
  const name = (id: string) => libraryById(id)?.name ?? id;
  const result: AutoRunResult = { week: weekStart(input.today), ranAt: new Date().toISOString(), test: false, summary: '', rows: [], statuses: {}, needLogin: [] };
  const enabled = input.accounts.filter((a) => input.autoSettings[a.id]?.enabled);
  const books = booksForWeek(input.reading, input.today);
  if (!enabled.length || !books.length) {
    result.summary = !enabled.length ? '자동 신청을 켠 계정이 없어요' : '이번 주 신청할 책이 없어요';
    return result;
  }

  // 1) 계정마다 내 서재를 새로 읽어 한도를 확인 (세션이 끊겼으면 묻지 않고 재로그인)
  const live: { account: LibraryAccount; status: MyLibraryStatus; settings: AutoApplySettings }[] = [];
  for (const a of enabled) {
    try {
      const r = await withSession(a, () => readMyLibrary(a, input.today));
      result.statuses[a.id] = r.status;
      live.push({ account: { ...a, status: r.status }, status: r.status, settings: input.autoSettings[a.id]! });
    } catch (e) {
      result.needLogin.push({ accountId: a.id, reason: e instanceof SessionExpired ? (e.autoLoginFailed ?? '로그인이 풀렸어요') : (e as Error).message });
    }
  }
  const family = input.accounts.map((a) => (result.statuses[a.id] ? { ...a, status: result.statuses[a.id] } : a));

  // 2) 책마다 지금 소장 현황 (실시간)
  const inputs: AutoBookInput[] = [];
  for (const b of books) {
    if (!b.isbn13) {
      inputs.push({ itemId: b.id, title: b.title, isbn13: null, advice: { kind: 'wishBook', message: '' }, holdings: [] });
      continue;
    }
    try {
      let av = await once(() => availability({ isbn: b.isbn13!, title: b.title, pickup: input.pickupId, savedPickup: input.savedPickupId }));
      let isbn = b.isbn13;
      // 판 상관없음: 이 판을 바로 못 받으면 다른 판(옛 판)을 차례로 본다
      if (b.anyEdition && b.alternates?.length && av.advice.kind !== 'interloan' && av.advice.kind !== 'walkIn') {
        for (const alt of b.alternates) {
          const other = await once(() => availability({ isbn: alt, title: b.title, pickup: input.pickupId, savedPickup: input.savedPickupId })).catch(() => null);
          if (other && (other.advice.kind === 'interloan' || other.advice.kind === 'walkIn')) {
            av = other;
            isbn = alt;
            break;
          }
        }
      }
      inputs.push({ itemId: b.id, title: b.title, isbn13: isbn, needsChoice: b.needsChoice ?? null, advice: av.advice, holdings: av.holdings });
    } catch (e) {
      result.rows.push({ itemId: b.id, title: b.title, isbn13: b.isbn13, done: 'failed', note: `소장 확인 실패: ${(e as Error).message}` });
    }
  }

  // 3) 할 일 정하고 실행
  const plan = planAutoApply(inputs, live, family, input.applyLog, input.rules, input.today, input.myLibraryIds);
  const pickupName = name(input.pickupId);
  for (const row of plan) {
    const base = { itemId: row.itemId, title: row.title, isbn13: inputs.find((i) => i.itemId === row.itemId)?.isbn13 ?? null };
    const a = row.action;
    if (a.kind === 'interloan' || a.kind === 'reserve') {
      const acc = live.find((l) => l.account.id === a.accountId)!.account;
      const kind = a.kind === 'interloan' ? 'interloan' : 'reservation';
      try {
        const prep = await withSession(acc, () => once(() => prepareApply(acc, kind, a.copy, kind === 'interloan' ? pickupName : null)));
        if (!prep.ok) {
          // 받을 도서관을 앱이 못 채움 → 사람이 앱에서 도서관 신청 화면으로 마무리
          result.rows.push({ ...base, done: 'failed', note: prep.fallback ? `앱에서 마무리해 주세요 (${prep.reason})` : prep.reason, accountId: acc.id });
          continue;
        }
        // 가족회원 신청: 계정 설정에서 고른 사람 (신청 화면 보기에 있을 때만)
        const who = input.autoSettings[acc.id]?.member;
        const plan = prep.plan.member && who && prep.plan.member.options.some((o) => o.value === who) ? { ...prep.plan, fields: { ...prep.plan.fields, [prep.plan.member.field]: who } } : prep.plan;
        const r = await submitApply(acc, plan);
        if (r.loginRequired) throw new SessionExpired();
        result.rows.push({
          ...base,
          done: r.ok ? (kind === 'interloan' ? 'applied' : 'reserved') : 'failed',
          note: r.fallback ? `앱에서 마무리해 주세요 (${r.message})` : r.message,
          accountId: acc.id,
          libraryName: name(a.libraryId),
        });
      } catch (e) {
        const reason = e instanceof SessionExpired ? (e.autoLoginFailed ?? '로그인이 풀렸어요') : (e as Error).message;
        if (e instanceof SessionExpired && !result.needLogin.some((n) => n.accountId === acc.id)) result.needLogin.push({ accountId: acc.id, reason });
        result.rows.push({ ...base, done: 'failed', note: reason, accountId: acc.id });
      }
    } else if (a.kind === 'walkIn') result.rows.push({ ...base, done: 'walkIn', note: `${name(a.libraryId)}에 대출가능, 직접 가서 빌리세요` });
    else if (a.kind === 'defer') result.rows.push({ ...base, done: 'deferred', note: a.due ? `모두 대출중, ${a.due.slice(5).replace('-', '/')}쯤 반납 예정` : '모두 대출중', deferTo: nextMonday(input.today) });
    else if (a.kind === 'uiwangOnly') result.rows.push({ ...base, done: 'notice', note: `의왕 ${a.libraryIds.map(name).join(', ')}에만 대출가능` });
    else if (a.kind === 'needChoice') result.rows.push({ ...base, done: 'notice', note: `판 고르기 필요: ${a.reason}` });
    else if (a.kind === 'notFound') result.rows.push({ ...base, done: 'notice', note: '안양·의왕에 없어요' });
    else result.rows.push({ ...base, done: 'skipped', note: a.reason });
  }
  // 안 된 책: 이유와 직접 가서 빌릴 곳
  const now = new Date(`${input.today}T12:00:00`);
  for (const r of result.rows) {
    if (r.done === 'applied' || r.done === 'reserved' || r.done === 'skipped') continue;
    if (r.done === 'failed') r.reason = failReason(r.note);
    const h = inputs.find((i) => i.itemId === r.itemId)?.holdings;
    if (h) r.guide = walkInGuide(h, input.myLibraryIds, now);
  }
  const applied = result.rows.some((r) => r.done === 'applied');
  result.summary = `${summarizeRun(result.rows, applied ? arrivalText(input.today, libraryById(input.pickupId)).replace('보통 ', '') : null)}${result.needLogin.length ? ' / 로그인 필요한 계정이 있어요' : ''}`;
  return result;
}

/** 저장된 설정으로 이번 주 실행 입력 만들기 (백그라운드와 앱 화면 공용) */
export function weeklyInputFrom(repo: Repo, day: string, apiBase: string): AutoRunInput {
  const s = repo.settings();
  const config = repo.cachedConfig<AppConfig>();
  const accounts = repo.accounts();
  return {
    today: day,
    accounts,
    autoSettings: Object.fromEntries(accounts.map((a) => [a.id, { ...DEFAULT_AUTO_APPLY, ...s.autoApply[a.id] }])),
    reading: repo.readingList(),
    pickupId: s.defaultPickupId ?? config?.pickup.defaultPickupId ?? PICKUP_CONFIG.defaultPickupId,
    savedPickupId: s.defaultPickupId,
    myLibraryIds: s.myLibraryIds,
    applyLog: repo.applyLog(),
    rules: config?.rules ?? RULES,
    apiBase,
  };
}

/** 이번 주 자동 신청이 필요한데 아직 안 돌았는지 (켠 계정·이번 주 책이 있고 실제 실행 기록이 없음) */
export function weeklyMissed(repo: Repo, day: string, weekday: number): boolean {
  const s = repo.settings();
  const anyAuto = repo.accounts().some((a) => s.autoApply[a.id]?.enabled);
  if (!anyAuto || !booksForWeek(repo.readingList(), day).length) return false;
  // 신청 요일 이후에만 (그 전엔 아직 시간이 아님)
  const [y, m, d] = day.split('-').map(Number);
  const dow = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
  if (((dow + 6) % 7) < ((weekday + 6) % 7)) return false;
  const week = weekStart(day);
  return !repo.autoRuns<AutoRunResult>().some((r) => r.week === week && !r.test);
}

/** 실행 결과 저장: 실행 기록, 신청 기록, 다음 주로 넘긴 책, 내 서재 상태 */
export function saveAutoRun(repo: Repo, result: AutoRunResult) {
  repo.addAutoRun(result);
  const accounts = repo.accounts();
  const reading = repo.readingList();
  for (const row of result.rows) {
    if ((row.done === 'applied' || row.done === 'reserved' || row.done === 'failed') && row.accountId) {
      const acc = accounts.find((x) => x.id === row.accountId);
      repo.addApplyLog({
        id: newId(),
        accountId: row.accountId,
        accountName: acc?.nickname ?? '',
        title: row.title,
        isbn13: row.isbn13,
        at: result.ranAt,
        ok: row.done !== 'failed',
        kind: row.done === 'reserved' ? 'reservation' : 'interloan',
        libraryName: row.libraryName ?? '',
        pickupName: null,
        message: `자동 신청: ${row.note}`,
        test: result.test,
      });
    }
    if (row.done === 'deferred' && row.deferTo) {
      const item = reading.find((i) => i.id === row.itemId);
      if (item) item.week = row.deferTo;
    }
    // 실패한 책은 다음 신청일에 다시 (설정에서 끌 수 있음)
    if (row.done === 'failed' && repo.settings().retryFailed !== false && !result.test) {
      const item = reading.find((i) => i.id === row.itemId);
      if (item) {
        item.week = nextMonday(result.week);
        row.retryTo = item.week;
      }
    }
  }
  repo.saveReadingList(reading);
  for (const [id, st] of Object.entries(result.statuses)) repo.updateAccount(id, { status: st, sessionState: 'ok', sessionCheckedAt: result.ranAt });
}
