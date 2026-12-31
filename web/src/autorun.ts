// 주간 자동 신청 실행. 앱 화면(지금 할까요?)과 백그라운드(화면 없는 WebView, web/src/auto-entry.ts)가 같이 쓴다.
// 판단은 src/core/autoapply.ts, 도서관과 주고받기는 library.ts (세션 끊기면 묻지 않고 재로그인).
// 신청은 폰에서만 한다. 우리 서버에는 책 ISBN 으로 소장 현황만 묻는다(계정·쿠키 없음).
import { accountQuota, duplicateWarnings, titleKey, type LibraryAccount, type MyLibraryStatus } from '../../src/core/account.ts';
import { arrivalText } from '../../src/core/arrival.ts';
import { planAutoApply, summarizeRun, type AutoApplySettings, type AutoBookInput } from '../../src/core/autoapply.ts';
import { libraryById, localDay } from '../../src/core/libraries.ts';
import { failReason, walkInGuide, type WalkInGuide } from '../../src/core/walkin.ts';
import type { Rules } from '../../src/core/quota.ts';
import { booksForWeek } from '../../src/core/routine.ts';
import { weekStart, type ReadingItem } from '../../src/core/schedule.ts';
import type { Availability } from './api.ts';
import type { LibraryHolding } from '../../src/core/types.ts';
import { DEFAULT_AUTO_APPLY } from '../../src/core/autoapply.ts';
import { PICKUP_CONFIG } from '../../src/core/pickup.ts';
import { RULES, UIWANG_RULES } from '../../src/core/quota.ts';
import type { AppConfig } from './api.ts';
import { nextLoginProblem, type LoginProblem } from '../../src/core/login-failure.ts';
import type { LibInfoDoc } from '../../src/core/libinfo.ts';
import { SessionExpired, flow, prepareApply, prepareUnmanned, readMyLibrary, siteOf, submitApply, withSession } from './library.ts';
import { UNMANNED, unmannedByLibrary, unmannedLoadDay, unmannedPickupUntil } from '../../src/sources/uiwang-loan.ts';
import { anyangSummary, autoInterloanTarget, nextRecheck, UNMANNED_LIBRARY_IDS } from '../../src/core/loanrule.ts';
import { isPurpleItem } from '../../src/core/purple.ts';
import { isContinueNote, isSecondCopy, secondCopyInfo } from '../../src/core/twoweek.ts';
import type { AppliedBook, Notice } from '../../src/core/notify.ts';
import { runNotice, type RunReason } from '../../src/core/run-notice.ts';
import { arrivalShort } from '../../src/core/arrival.ts';
import { applyIssue, sameTitle, SIMILAR_TEXT } from '../../src/core/same-book.ts';
import { newId, type Repo } from './storage.ts';
import { EXPIRED_AT_SEND, UNSURE_NOW, sendInterloan, sendUwPlan } from './apply-once.ts';
import { ensurePairs } from './academy-weeks.ts';

export interface AutoRunInput {
  today: string;
  accounts: LibraryAccount[];
  autoSettings: Record<string, AutoApplySettings>;
  reading: ReadingItem[];
  pickupId: string;
  savedPickupId: string | null;
  myLibraryIds: string[];
  applyLog: { accountId: string; accountName: string; title: string; isbn13?: string | null; ok: boolean; test: boolean; at: string; kind: 'interloan' | 'reservation' | 'unmanned'; libraryName?: string | null }[];
  rules: Rules;
  apiBase: string;
  /** 보내기 직전에 적는 표시 (앱이 중간에 꺼져 결과를 못 남겼을 때 같은 책을 또 보내지 않게) */
  sending?: { has: (key: string) => boolean; mark: (key: string) => void; /** 하루가 지났어도 아직 결과를 모르는 신청 */ unknown?: (key: string) => boolean };
}

/** 같은 책 표시 열쇠: 읽을 목록 항목 + 제목 (둘째 주 분은 다른 항목이라 따로) */
export const sendingKey = (r: { itemId: string; title: string }) => `${r.itemId}|${titleKey(r.title)}`;

/** 손으로 신청했는데 됐는지 모르는 책: 읽을 목록에 있으면 자동 신청이 이어서 또 보내지 않게 표시한다 */
export function holdUnsure(repo: Repo, book: { title: string; isbn13?: string | null }) {
  for (const i of repo.readingList())
    if (!i.done && ((book.isbn13 && i.isbn13 === book.isbn13) || sameTitle(i.title, book.title))) repo.markSending(sendingKey({ itemId: i.id, title: i.title }));
}
const UNSURE_BEFORE = '지난번에 보낸 신청의 결과를 확인하지 못해 또 보내지 않았어요. 내 서재에서 신청됐는지 봐 주세요';

export type AutoDone = 'applied' | 'reserved' | 'unmanned' | 'deferred' | 'walkIn' | 'notice' | 'failed' | 'skipped';

export interface AutoRunResult {
  week: string;
  ranAt: string;
  test: boolean;
  summary: string;
  rows: { itemId: string; title: string; isbn13: string | null; done: AutoDone; note: string; accountId?: string; libraryName?: string; deferTo?: string; reason?: string; guide?: WalkInGuide; retryTo?: string; code?: RunReason; kind?: 'interloan' | 'reservation' | 'unmanned'; /** 이번 실행에서 신청을 보냄 */ sent?: boolean; /** 보냈는데 됐는지 모름 */ unsure?: boolean }[];
  statuses: Record<string, MyLibraryStatus>;
  /** 책별 소장 현황 (다시 확인 표시에 씀, 저장하지 않음) */
  holdings?: Record<string, LibraryHolding[]>;
  /** 다시 로그인이 필요한 계정과 이유 */
  needLogin: { accountId: string; reason: string; problem?: LoginProblem | null; /** 비밀번호와 상관없는 실패 (도서관·인터넷) */ site?: boolean }[];
}

const nextMonday = (iso: string) => {
  const [y, m, d] = weekStart(iso).split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + 7)).toISOString().slice(0, 10);
};

/** 보낸 응답이 '로그인하세요'였을 때: 다시 보내지 않고 이 이유로 남긴다 */
function expiredAtSend(): SessionExpired {
  const e = new SessionExpired();
  e.autoLoginFailed = EXPIRED_AT_SEND;
  return e;
}
/** 안양 소장을 못 읽었고 대출가능도 안 보임 → '없음'이 아니라 '모름' */
export const anyangUnknown = (holdings: LibraryHolding[]) => {
  const ay = holdings.filter((h) => libraryById(h.libraryId)?.city === 'anyang');
  return ay.some((h) => h.state === 'unknown') && !ay.some((h) => h.state === 'available');
};

/** 소장을 돌려준 도서관 책이 이 책이 맞는지. 확실하지 않으면 이유(자동으로 신청하지 않음). 소장이 없으면 볼 것도 없다 */
export const wrongBook = (item: Pick<ReadingItem, 'title' | 'authors' | 'isbn13' | 'confirmedIsbn'>, av: Pick<Availability, 'book' | 'holdings'>): string | null =>
  av.holdings.some((h) => h.state === 'available' || h.state === 'onLoan') ? applyIssue(item, av.book) : null;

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

export async function runWeekly(
  input: AutoRunInput,
  availability: (q: { isbn: string; title: string; authors?: string[]; pickup: string; savedPickup: string | null }) => Promise<Availability>,
  /** 다시 확인해서 대출가능해진 책만 바로 신청할 때 (없으면 이번 주 책) */
  only?: ReadingItem[],
): Promise<AutoRunResult> {
  const name = (id: string) => libraryById(id)?.name ?? id;
  const result: AutoRunResult = { week: weekStart(input.today), ranAt: new Date().toISOString(), test: false, summary: '', rows: [], statuses: {}, needLogin: [] };
  // 상호대차 자동 신청은 안양 계정만. 의왕 계정의 자동 신청 = 안양에서 못 받는 책을 무인예약으로 (아래)
  const enabled = input.accounts.filter((a) => input.autoSettings[a.id]?.enabled && siteOf(a) === 'anyang');
  const uwAuto = input.accounts.filter((a) => input.autoSettings[a.id]?.enabled && siteOf(a) === 'uiwang');
  // 사람이 무인예약대출·대출예약으로 신청한 책(via)은 자동 상호대차에서 뺀다
  // 퍼플 추천 책은 상호대차·자동 신청 대상이 아니다 (어느 도서관에 있는지만 본다)
  const books = (only ?? booksForWeek(input.reading, input.today)).filter((i) => autoInterloanTarget(i) && !isPurpleItem(i));
  if ((!enabled.length && !uwAuto.length) || !books.length) {
    result.summary = !enabled.length && !uwAuto.length ? '자동 신청을 켠 계정이 없어요' : '이번 주 신청할 책이 없어요';
    return result;
  }

  // 1) 계정마다 내 서재를 새로 읽어 한도를 확인 (세션이 끊겼으면 묻지 않고 재로그인)
  /** 이번 실행에서 로그인이 안 된 계정: 책마다 다시 로그인해 보지 않는다 (계정 잠김 방지) */
  const loggedOut = (id: string) => result.needLogin.find((n) => n.accountId === id)?.reason ?? null;
  const noteExpired = (id: string, e: SessionExpired): string => {
    const reason = e.autoLoginFailed ?? '로그인이 풀렸어요';
    if (!loggedOut(id)) result.needLogin.push({ accountId: id, reason, problem: e.loginProblem, ...(e.siteTrouble && { site: true }) });
    return reason;
  };
  /** 로그인을 못 한 이유가 도서관·인터넷 쪽이면 '로그인이 풀렸어요'라고 하지 않는다 */
  const expiredCode = (e: SessionExpired): RunReason => (e.siteTrouble ? 'site' : 'login');
  const outCode = (id: string): RunReason => (result.needLogin.find((n) => n.accountId === id)?.site ? 'site' : 'login');
  // 계정을 못 읽었을 때 신청 못 한 진짜 이유 (없으면 권수 때문). 로그인 문제를 먼저 알린다
  let unread: { reason: string; code: RunReason; accountId?: string } | null = enabled.length ? null : { reason: '안양 계정의 자동 신청이 꺼져 있어요', code: 'off' };
  const live: { account: LibraryAccount; status: MyLibraryStatus; settings: AutoApplySettings }[] = [];
  for (const a of enabled) {
    try {
      const r = await withSession(a, () => readMyLibrary(a, input.today));
      result.statuses[a.id] = r.status;
      // 읽을 목록 책은 예약하지 않는다 (반납되면 다시 확인해서 상호대차로): 모두 대출중이면 넘기기
      live.push({ account: { ...a, status: r.status }, status: r.status, settings: { ...input.autoSettings[a.id]!, whenAllOnLoan: 'defer' } });
    } catch (e) {
      if (e instanceof SessionExpired) {
        const reason = noteExpired(a.id, e);
        if (unread?.code !== 'login') unread = { reason, code: expiredCode(e), accountId: a.id };
      } else unread ??= { reason: `내 서재를 못 읽어 신청하지 않았어요: ${(e as Error).message}`, code: 'site', accountId: a.id };
    }
  }
  const family = input.accounts.map((a) => (result.statuses[a.id] ? { ...a, status: result.statuses[a.id] } : a));

  // 2) 책마다 지금 소장 현황 (실시간)
  const inputs: AutoBookInput[] = [];
  const look = async (isbn: string, title: string, authors?: string[]) => {
    const av = await availability({ isbn, title, authors, pickup: input.pickupId, savedPickup: input.savedPickupId });
    if (anyangUnknown(av.holdings)) throw new Error('안양 도서관 조회 실패');
    return av;
  };
  for (const b of books) {
    if (!b.isbn13) {
      inputs.push({ itemId: b.id, title: b.title, isbn13: null, advice: { kind: 'wishBook', message: '' }, holdings: [] });
      continue;
    }
    try {
      let av = await once(() => look(b.isbn13!, b.title, b.authors));
      let isbn = b.isbn13;
      // 판 상관없음: 이 판을 바로 못 받으면 다른 판(옛 판)을 차례로 본다
      if (b.anyEdition && b.alternates?.length && av.advice.kind !== 'interloan' && av.advice.kind !== 'walkIn') {
        for (const alt of b.alternates) {
          const other = await once(() => look(alt, b.title, b.authors)).catch(() => null);
          if (other && !applyIssue({ title: b.title, authors: b.authors }, other.book) && (other.advice.kind === 'interloan' || other.advice.kind === 'walkIn')) {
            av = other;
            isbn = alt;
            break;
          }
        }
      }
      // 2주 연속 책의 둘째 주 분: 첫 주 책을 보낸 도서관은 빼고 (twoweek.ts)
      const secondCopy = isSecondCopy(b) ? secondCopyInfo(b, family, input.applyLog, input.today) : null;
      inputs.push({ itemId: b.id, title: b.title, isbn13: isbn, needsChoice: b.needsChoice ?? wrongBook(b, av), advice: av.advice, holdings: av.holdings, secondCopy });
    } catch (e) {
      result.rows.push({ itemId: b.id, title: b.title, isbn13: b.isbn13, done: 'failed', code: 'site', note: `소장 확인 실패: ${(e as Error).message}` });
    }
  }

  // 3) 할 일 정하고 실행
  const plan = planAutoApply(inputs, live, family, input.applyLog, input.rules, input.today, input.myLibraryIds);
  const pickupName = name(input.pickupId);
  let uwUsed = 0;
  /** 의왕 계정 내 서재는 무인예약을 보낼 책이 있을 때 한 번만 읽는다 (로그인·권수·이미 신청한 책 확인) */
  const uwLive = async (acc: LibraryAccount): Promise<LibraryAccount> => {
    if (!result.statuses[acc.id]) result.statuses[acc.id] = (await withSession(acc, () => readMyLibrary(acc, input.today))).status;
    return { ...acc, status: result.statuses[acc.id] };
  };
  /**
   * 결과를 모르는 신청이 있으면 또 보내지 않는다. 하루가 지나면 내 서재 목록에서 '이미 신청'으로 걸러지는데,
   * 그 목록을 못 읽은 계정이 있으면 확인할 길이 없으니 계속 막는다 (같은 책이 두 번 신청되지 않게)
   */
  const held = (base: { itemId: string; title: string }, list: 'interloans' | 'reservations') => {
    const key = sendingKey(base);
    if (input.sending?.has(key)) return true;
    return !!input.sending?.unknown?.(key) && Object.values(result.statuses).some((s) => s.unreadable?.includes(list));
  };
  for (const row of plan) {
    const base = { itemId: row.itemId, title: row.title, isbn13: inputs.find((i) => i.itemId === row.itemId)?.isbn13 ?? null };
    const a = row.action;
    if (a.kind === 'interloan' || a.kind === 'reserve') {
      const acc = live.find((l) => l.account.id === a.accountId)!.account;
      const kind = a.kind === 'interloan' ? 'interloan' : 'reservation';
      const out = loggedOut(acc.id);
      if (out || held(base, 'interloans')) {
        result.rows.push({ ...base, done: 'failed', note: out ?? UNSURE_BEFORE, code: out ? outCode(acc.id) : 'site', accountId: acc.id, kind });
        continue;
      }
      let sent = false;
      try {
        const prepare = () => once(() => prepareApply(acc, kind, a.copy, kind === 'interloan' ? pickupName : null));
        const prep = await withSession(acc, prepare);
        if (!prep.ok) {
          // 받을 도서관을 앱이 못 채움 → 사람이 앱에서 도서관 신청 화면으로 마무리
          result.rows.push({ ...base, done: 'failed', note: prep.fallback ? `앱에서 마무리해 주세요 (${prep.reason})` : prep.reason, accountId: acc.id });
          continue;
        }
        // 가족회원 신청: 계정 설정에서 고른 사람 (신청 화면 보기에 있을 때만)
        const who = input.autoSettings[acc.id]?.member;
        const plan = prep.plan.member && who && prep.plan.member.options.some((o) => o.value === who) ? { ...prep.plan, fields: { ...prep.plan.fields, [prep.plan.member.field]: who } } : prep.plan;
        // 준비 단계에서 로그인을 확인했다. 두 번 들어가지 않게 보내는 규칙은 apply-once.ts
        input.sending?.mark(sendingKey(base));
        sent = true;
        const r = kind === 'interloan' ? await sendInterloan(acc, plan, { title: base.title, today: input.today }, prepare) : await submitApply(acc, plan);
        if (r.loginRequired) throw expiredAtSend();
        result.rows.push({
          ...base,
          done: r.ok ? (kind === 'interloan' ? 'applied' : 'reserved') : 'failed',
          note: r.unclear ? UNSURE_NOW : r.fallback ? `앱에서 마무리해 주세요 (${r.message})` : r.message,
          accountId: acc.id,
          libraryName: name(a.libraryId),
          sent,
          ...(r.unclear ? { code: 'site' as const, unsure: true } : {}),
        });
      } catch (e) {
        const expired = e instanceof SessionExpired;
        const unsure = sent && !expired;
        result.rows.push({ ...base, done: 'failed', note: expired ? noteExpired(acc.id, e) : unsure ? UNSURE_NOW : (e as Error).message, accountId: acc.id, kind, sent, ...(expired ? { code: expiredCode(e) } : unsure ? { code: 'site' as const, unsure } : {}) });
      }
    } else if (a.kind === 'walkIn') result.rows.push({ ...base, done: 'walkIn', note: `${name(a.libraryId)}에 대출가능, 직접 가서 빌리세요` });
    else if (a.kind === 'defer') result.rows.push({ ...base, done: 'deferred', note: a.due ? `모두 대출중, ${a.due.slice(5).replace('-', '/')}쯤 반납 예정` : '모두 대출중', deferTo: nextMonday(input.today) });
    else if (a.kind === 'uiwangOnly') {
      // 의왕 무인예약 자동 신청을 켠 계정이 있으면 내손·글로벌 무인예약으로 (기본 꺼짐)
      const hold = inputs.find((i) => i.itemId === row.itemId)?.holdings ?? [];
      const machine = hold.find((h) => h.state === 'available' && UNMANNED_LIBRARY_IDS.includes(h.libraryId) && h.uw);
      let acc = uwAuto[0];
      // 학원(MSC) 커리큘럼 책은 안양만 신청 대상, 의왕은 보여 주기만
      const academy = books.find((b) => b.id === row.itemId)?.source?.kind === 'academy';
      if (machine && acc && !academy) {
        const id = acc.id;
        let stop = loggedOut(id) ?? (input.sending?.has(sendingKey(base)) ? UNSURE_BEFORE : null);
        let code: RunReason = loggedOut(id) ? outCode(id) : 'site';
        if (!stop)
          try {
            acc = await uwLive(acc);
          } catch (e) {
            if (e instanceof SessionExpired) code = expiredCode(e);
            stop = e instanceof SessionExpired ? noteExpired(id, e) : `내 서재를 못 읽어 신청하지 않았어요: ${(e as Error).message}`;
          }
        if (!stop && held(base, 'reservations')) stop = UNSURE_BEFORE;
        if (stop) {
          result.rows.push({ ...base, done: 'failed', note: stop, code, accountId: id, libraryName: name(machine.libraryId), kind: 'unmanned' });
          continue;
        }
        const dup = duplicateWarnings({ title: base.title, isbn13: base.isbn13 }, id, [acc], input.applyLog.filter((l) => !l.test));
        if (dup.length) {
          result.rows.push({ ...base, done: 'skipped', note: dup[0]!, code: 'already' });
          continue;
        }
      }
      // 의왕 규정(1인 무인예약 3권·연체·정지): 방금 읽은 내 서재 + 이번 실행에서 신청한 권수
      const uq = machine && acc?.status ? accountQuota(acc.status, input.today, UIWANG_RULES) : null;
      const uwBlock = uq ? (uq.unmannedBlocks.find((b) => !/무인예약은 1인/.test(b)) ?? (uwUsed >= uq.unmannedLeft ? `무인예약은 1인 ${UIWANG_RULES.unmannedMax}권까지예요` : null)) : null;
      if (machine && acc && !academy && uwBlock) result.rows.push({ ...base, done: 'failed', note: uwBlock, accountId: acc.id, libraryName: name(machine.libraryId), kind: 'unmanned' });
      else if (machine && acc && !academy) {
        const code = unmannedByLibrary(machine.libraryId)!;
        const uwAcc = acc;
        let sent = false;
        try {
          const prep = await withSession(uwAcc, () => prepareUnmanned(uwAcc, machine.uw!, code));
          if (!prep.ok) result.rows.push({ ...base, done: 'failed', note: prep.reason, accountId: acc.id, libraryName: name(machine.libraryId), kind: 'unmanned' });
          else {
            input.sending?.mark(sendingKey(base));
            sent = true;
            const r = await sendUwPlan(acc, prep.plan);
            if (r.loginRequired) throw expiredAtSend();
            result.rows.push({ ...base, done: r.ok ? 'unmanned' : 'failed', note: r.message, accountId: acc.id, libraryName: name(machine.libraryId), kind: 'unmanned', sent, ...(r.unclear ? { code: 'site' as const, unsure: true } : {}) });
            if (r.ok) uwUsed++;
          }
        } catch (e) {
          const expired = e instanceof SessionExpired;
          const unsure = sent && !expired;
          result.rows.push({ ...base, done: 'failed', note: expired ? noteExpired(acc.id, e) : unsure ? UNSURE_NOW : (e as Error).message, accountId: acc.id, kind: 'unmanned', sent, ...(expired ? { code: expiredCode(e) } : unsure ? { code: 'site' as const, unsure } : {}) });
        }
      } else result.rows.push({ ...base, done: 'notice', note: `의왕 ${a.libraryIds.map(name).join(', ')}에만 대출가능${academy && machine && acc ? ' (학원 책은 안양만 자동 신청)' : ''}`, code: 'uiwang' });
    }
    else if (a.kind === 'needChoice') result.rows.push({ ...base, done: 'notice', note: a.reason.startsWith(SIMILAR_TEXT) ? a.reason : `판 고르기 필요: ${a.reason}`, code: 'choice' });
    else if (a.kind === 'notFound') result.rows.push({ ...base, done: 'notice', note: '안양·의왕에 없어요', code: 'none' });
    // 로그인·읽기가 안 된 계정이 있어서 못 한 것이면 '권수를 다 썼어요'가 아니라 그 이유로
    else if (a.code === 'limit' && unread) result.rows.push({ ...base, done: 'failed', note: unread.reason, code: unread.code, ...(unread.accountId ? { accountId: unread.accountId } : {}) });
    else result.rows.push({ ...base, done: 'skipped', note: a.reason, code: a.code });
  }
  result.holdings = Object.fromEntries(inputs.map((i) => [i.itemId, i.holdings]));
  // 안 된 책: 이유와 직접 가서 빌릴 곳
  const now = new Date(`${input.today}T12:00:00`);
  for (const r of result.rows) {
    if (r.done === 'applied' || r.done === 'reserved' || r.done === 'unmanned' || r.done === 'skipped') continue;
    if (r.done === 'failed') r.reason = r.code === 'site' && !r.unsure && /로그인/.test(r.note) ? '도서관 로그인 화면이 답하지 않아 못 했어요' : failReason(r.note);
    const h = inputs.find((i) => i.itemId === r.itemId)?.holdings;
    if (h) r.guide = walkInGuide(h, input.myLibraryIds, now);
  }
  const applied = result.rows.some((r) => r.done === 'applied');
  flow('자동 신청 끝', result.rows.map((r) => `${r.done}${r.code ? `(${r.code})` : ''}`).join(', '));
  result.summary = `${summarizeRun(result.rows, applied ? arrivalText(input.today, libraryById(input.pickupId)).replace('보통 ', '') : null)}${result.needLogin.length ? ' / 로그인 필요한 계정이 있어요' : ''}`;
  return result;
}

/** 저장된 설정으로 이번 주 실행 입력 만들기 (백그라운드와 앱 화면 공용) */
export function weeklyInputFrom(repo: Repo, day: string, apiBase: string): AutoRunInput {
  // 2주 연속 학원 책의 둘째 주 항목을 먼저 맞춘다 (둘째 수업 기준 신청 주)
  ensurePairs(repo, day, repo.settings().routineWeekday ?? repo.cachedConfig<AppConfig>()?.pickup.defaultRoutineWeekday ?? 2);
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
    sending: { has: (key) => repo.sending().some((s) => s.key === key), mark: (key) => repo.markSending(key), unknown: (key) => repo.unknownSends().some((s) => s.key === key) },
  };
}

/** 이번 주 자동 신청이 필요한데 아직 안 돌았는지 (켠 계정·이번 주 책이 있고 실제 실행 기록이 없음) */
export function weeklyMissed(repo: Repo, day: string, weekday: number): boolean {
  const s = repo.settings();
  const anyAuto = repo.accounts().some((a) => s.autoApply[a.id]?.enabled);
  if (!anyAuto || !booksForWeek(repo.readingList(), day).some((i) => autoInterloanTarget(i) && !isPurpleItem(i))) return false;
  // 신청 요일 이후에만 (그 전엔 아직 시간이 아님)
  const [y, m, d] = day.split('-').map(Number);
  const dow = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
  if (((dow + 6) % 7) < ((weekday + 6) % 7)) return false;
  const week = weekStart(day);
  return !repo.autoRuns<AutoRunResult>().some((r) => r.week === week && !r.test);
}

/** 실행 결과 → 성공 알림 한 건에 넣을 책들 (상호대차·무인예약) */
export function appliedBooks(result: AutoRunResult, accounts: LibraryAccount[], pickupId: string, today: string, info?: LibInfoDoc | null): AppliedBook[] {
  const pickup = libraryById(pickupId);
  return result.rows
    .filter((r) => r.done === 'applied' || r.done === 'unmanned')
    .map((r) => {
      const who = accounts.find((a) => a.id === r.accountId)?.nickname ?? '';
      if (r.done === 'unmanned') {
        const code = Object.entries(UNMANNED).find(([, v]) => libraryById(v.libraryId)?.name === r.libraryName)?.[0];
        const at = code ? UNMANNED[code]!.libraryId : null;
        const load = unmannedLoadDay(new Date(result.ranAt), at, at ? info?.libs[at] : undefined);
        return { title: r.title, who, from: null, to: `${code ? UNMANNED[code]!.short : (r.libraryName ?? '')} 무인예약 기기`, arrival: `${load.slice(5).replace('-', '/')} 17시부터 ${unmannedPickupUntil(load).slice(5).replace('-', '/')} 17시까지`, kind: 'unmanned' as const };
      }
      return { title: r.title, who, from: r.libraryName ?? null, to: pickup?.name ?? null, arrival: arrivalShort(today, pickup), kind: 'interloan' as const };
    });
}

/** 신청이 안 된 책은 '다시 확인' 표시 (반납예정일 다음 날부터, 없으면 매일) */
export function markRecheck(item: ReadingItem, holdings: LibraryHolding[] | undefined, today: string, at: string) {
  if (!holdings) return;
  const sum = anyangSummary(holdings, today);
  item.recheck = { state: sum.state, due: sum.due, next: nextRecheck(today, sum.due), checkedAt: at, sent: item.recheck?.sent ?? [] };
}

/** 실행 하나 → 결과 알림 한 건 (주간·다시 확인·앱에서 지금 신청 공용). 누르면 그 실행의 결과 화면 */
export function noticeForRun(result: AutoRunResult, accounts: LibraryAccount[], pickupId: string, day: string, key: string, info?: LibInfoDoc | null): Notice {
  return runNotice({ key, day, stamp: result.ranAt.slice(0, 16), rows: result.rows, applied: appliedBooks(result, accounts, pickupId, day, info), needLogin: result.needLogin, target: `autorun:${result.ranAt}` });
}

/** 실행이 끝까지 못 갔을 때 기록 (이번 주 실행으로 치지 않아 '지금 신청하기'가 남는다) */
export function saveFailedRun(repo: Repo, day: string, summary: string) {
  repo.addAutoRun<AutoRunResult>({ week: `${weekStart(day)}:error`, ranAt: new Date().toISOString(), test: false, summary, rows: [], statuses: {}, needLogin: [] });
}

/** 실행 결과 저장: 실행 기록, 신청 기록, 다음 주로 넘긴 책, 내 서재 상태 */
export function saveAutoRun(repo: Repo, result: AutoRunResult, opt: { moveItems?: boolean; holdings?: Record<string, LibraryHolding[]> } = {}) {
  const moveItems = opt.moveItems !== false;
  const accounts = repo.accounts();
  const reading = repo.readingList();
  for (const row of result.rows) {
    if ((row.done === 'applied' || row.done === 'reserved' || row.done === 'unmanned' || row.done === 'failed') && row.accountId) {
      const acc = accounts.find((x) => x.id === row.accountId);
      repo.addApplyLog({
        id: newId(),
        accountId: row.accountId,
        accountName: acc?.nickname ?? '',
        title: row.title,
        isbn13: row.isbn13,
        at: result.ranAt,
        ok: row.done !== 'failed',
        kind: row.done === 'reserved' ? 'reservation' : row.done === 'unmanned' ? 'unmanned' : 'interloan',
        libraryName: row.libraryName ?? '',
        pickupName: null,
        message: `자동 신청: ${row.note}`,
        test: result.test,
        ...(row.unsure && { unsure: true }),
      });
    }
    const it = reading.find((i) => i.id === row.itemId);
    // 다른 책이 붙어 있어 신청하지 않은 책: 고를 때까지 카드에 '확인 필요'
    if (it && row.done === 'notice' && row.note.startsWith(SIMILAR_TEXT)) it.needsChoice = row.note;
    // 신청됐으면 다시 확인 끝, 안 됐으면 반납예정일 뒤에 다시 확인
    if (it && (row.done === 'applied' || row.done === 'unmanned')) it.recheck = null;
    // 둘째 주 분을 첫 주 책으로 이어 읽기로 했으면 카드에 그 안내를 남긴다
    if (it && isSecondCopy(it) && row.done === 'skipped' && isContinueNote(row.note)) {
      it.flag = row.note;
      it.recheck = null;
    }
    else if (it && (row.done === 'deferred' || row.done === 'failed' || row.done === 'walkIn' || row.done === 'notice')) markRecheck(it, opt.holdings?.[row.itemId], localDay(result.ranAt), result.ranAt);
    if (moveItems && row.done === 'deferred' && row.deferTo) {
      const item = reading.find((i) => i.id === row.itemId);
      if (item) item.week = row.deferTo;
    }
    // 실패한 책은 다음 신청일에 다시 (설정에서 끌 수 있음)
    if (moveItems && row.done === 'failed' && repo.settings().retryFailed !== false && !result.test) {
      const item = reading.find((i) => i.id === row.itemId);
      if (item) {
        item.week = nextMonday(result.week);
        row.retryTo = item.week;
      }
    }
  }
  repo.saveReadingList(reading);
  // 다음 시도 날짜(retryTo)까지 정해진 뒤에 기록한다. 소장 현황·내 서재 내용은 기록에 두지 않는다
  repo.addAutoRun<AutoRunResult>({ ...result, statuses: {}, holdings: undefined });
  for (const [id, st] of Object.entries(result.statuses)) repo.updateAccount(id, { status: st, sessionState: 'ok', sessionCheckedAt: result.ranAt });
  // 내 서재를 읽은 뒤 신청 단계에서 세션이 만료될 수도 있다.
  for (const n of result.needLogin) {
    const prev = repo.accounts().find((x) => x.id === n.accountId)?.loginProblem;
    repo.updateAccount(n.accountId, { sessionState: 'expired', loginFail: n.reason, loginProblem: nextLoginProblem(prev, 'expired', n.problem ?? undefined) });
  }
  // 이번에 보내서 결과를 아는 신청만 '보내는 중' 표시를 지운다. 결과를 모르는 신청은 남겨 또 보내지 않는다
  // (이번엔 로그인·소장 확인이 안 돼 못 보낸 책의 지난 표시까지 지우면 다음에 두 번 들어간다)
  for (const row of result.rows) if (row.sent && !row.unsure) repo.clearSending(sendingKey(row));
}
