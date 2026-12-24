// 주간 자동 신청: 이번 주 책들을 보고 무엇을 할지 정한다 (순수 함수).
// 실제 조회·신청은 앱(web/src/auto.ts)이 하고, 신청 직전에 한 번 더 실시간으로 확인한다.
import { accountQuota, duplicateWarnings, type ApplyLogEntry, type LibraryAccount, type MyLibraryStatus } from './account.ts';
import { libraryById } from './libraries.ts';
import { sameTitle } from './same-book.ts';
import { continueNote, type SecondCopyInput } from './twoweek.ts';
import type { RunReason } from './run-notice.ts';
import type { Rules } from './quota.ts';
import type { Advice, CopyRef, LibraryHolding } from './types.ts';

export interface AutoApplySettings {
  enabled: boolean;
  /** 한 번 실행에 이 계정으로 신청할 최대 권수 */
  maxPerRun: number;
  /** 안양이 모두 대출중일 때: 예약 걸기 / 다음 주로 넘기기 */
  whenAllOnLoan: 'defer' | 'reserve';
  /** 가족회원 신청: 누구 이름으로 (도서관 신청 화면의 보기 값, 이 폰에만). 없으면 화면 기본값(본인) */
  member?: string | null;
}
export const DEFAULT_AUTO_APPLY: AutoApplySettings = { enabled: false, maxPerRun: 2, whenAllOnLoan: 'defer' };

export interface AutoBook {
  itemId: string;
  title: string;
  isbn13: string | null;
  /** 판 고르기가 남아 있으면 신청하지 않는다 */
  needsChoice?: string | null;
}

export interface AutoBookInput extends AutoBook {
  advice: Advice;
  holdings: LibraryHolding[];
  /** 2주 연속 읽는 책의 둘째 주 분 (twoweek.ts). 첫 주 책과 다른 안양 도서관에서 따로 신청 */
  secondCopy?: SecondCopyInput | null;
}

export type AutoAction =
  | { kind: 'interloan'; accountId: string; libraryId: string; copy: CopyRef }
  | { kind: 'reserve'; accountId: string; libraryId: string; copy: CopyRef }
  | { kind: 'walkIn'; libraryId: string }
  | { kind: 'defer'; due: string | null }
  | { kind: 'uiwangOnly'; libraryIds: string[] }
  | { kind: 'notFound' }
  | { kind: 'needChoice'; reason: string }
  | { kind: 'skip'; reason: string; code: RunReason };

export interface AutoPlanRow {
  itemId: string;
  title: string;
  action: AutoAction;
}

export interface AutoAccount {
  account: LibraryAccount;
  status: MyLibraryStatus;
  settings: AutoApplySettings;
}

/** 이 계정이 자동 신청을 켤 수 있나: 로그인 유지가 켜져 있고, 앱에서 실제 신청이 한 번 이상 성공했어야 한다 */
export function canEnableAutoApply(account: LibraryAccount, log: { accountId: string; ok: boolean; test: boolean }[]): string | null {
  if (!account.autoLogin) return '로그인 유지(자동 로그인)를 먼저 켜 주세요';
  if (!log.some((e) => e.accountId === account.id && e.ok && !e.test)) return '이 계정으로 앱에서 직접 한 번 신청해 본 뒤에 켤 수 있어요';
  return null;
}

/** 신청할 계정이 남지 않았을 때의 이유 (로그인이 안 된 계정이 있으면 autorun 이 그 이유로 바꾼다) */
const NO_QUOTA = '이번에 신청할 수 있는 권수를 다 썼어요 (다음 주로)';

function pickCopy(holdings: LibraryHolding[], libraryId: string, want: 'interloan' | 'reserve'): CopyRef | null {
  const items = holdings.find((h) => h.libraryId === libraryId)?.items ?? [];
  if (want === 'interloan') return items.find((c) => c.state === 'available' && c.interloan) ?? items.find((c) => c.state === 'available') ?? null;
  return items.find((c) => c.state === 'onLoan' && c.reserve) ?? items.find((c) => c.state === 'onLoan') ?? null;
}

/**
 * 이번 주 책들 → 할 일.
 * - 수령처에 대출가능 → 직접 가서 빌리기 알림
 * - 안양 다른 곳에 대출가능 → 상호대차 (내 도서관 순서대로 첫 곳, 권 식별자가 있어야)
 * - 안양 모두 대출중 → 설정대로 예약 또는 다음 주로 (반납예정일 알림)
 * - 의왕에만 → 알림만
 * - 한도·연체·정지·중복(가족 포함)·판 고르기 남음 → 하지 않고 이유
 * 계정은 켜 둔 순서대로, 각 계정의 남은 한도와 '한 번에 최대 권수' 안에서 나눠 쓴다.
 */
export function planAutoApply(
  books: AutoBookInput[],
  accounts: AutoAccount[],
  allAccounts: LibraryAccount[],
  applyLog: (ApplyLogEntry & { test?: boolean })[],
  rules: Rules,
  todayIso: string,
  libraryOrder: string[] = [],
): AutoPlanRow[] {
  const enabled = accounts.filter((a) => a.settings.enabled);
  const left = new Map(
    enabled.map((a) => {
      const q = accountQuota(a.status, todayIso, rules);
      return [a.account.id, { il: q.interloanBlocks.length ? 0 : Math.min(q.interloanLeft, a.settings.maxPerRun), rs: q.reservationBlocks.length ? 0 : q.reservationLeft, blocks: [...q.interloanBlocks, ...q.reservationBlocks], max: a.settings.maxPerRun, used: 0 }];
    }),
  );
  const orderIdx = (id: string) => {
    const i = libraryOrder.indexOf(id);
    return i < 0 ? 999 : i;
  };
  const out: AutoPlanRow[] = [];
  // 이번 실행에서 상호대차를 잡은 책 → 보낸 도서관 (둘째 주 분이 같은 실행에 있을 때 첫 주 도서관을 빼려고)
  const chosen: Array<{ title: string; libraryId: string }> = [];
  const takeInterloan = (b: AutoBookInput, src: string): AutoAction | null => {
    const acc = enabled.find((a) => {
      const l = left.get(a.account.id)!;
      return l.il > 0 && l.used < l.max;
    });
    if (!acc) return null;
    const l = left.get(acc.account.id)!;
    l.il--;
    l.used++;
    chosen.push({ title: b.title, libraryId: src });
    return { kind: 'interloan', accountId: acc.account.id, libraryId: src, copy: pickCopy(b.holdings, src, 'interloan')! };
  };
  const noAccount = (): AutoAction => {
    const why = enabled.map((a) => left.get(a.account.id)!.blocks[0]).find(Boolean);
    return { kind: 'skip', reason: why ?? NO_QUOTA, code: why && /연체|정지/.test(why) ? 'blocked' : 'limit' };
  };
  /** 상호대차 버튼이 있는 권을 가진 도서관 먼저, 그 안에서 내 도서관 순서 (버튼 없는 권만 있는 곳을 골라 실패하지 않게) */
  const canSend = (b: AutoBookInput, id: string) => !!b.holdings.find((h) => h.libraryId === id)?.items?.some((c) => c.state === 'available' && c.interloan);
  const bySource = (b: AutoBookInput) => (x: string, y: string) => Number(canSend(b, y)) - Number(canSend(b, x)) || orderIdx(x) - orderIdx(y);
  for (const b of books) {
    const row = (action: AutoAction) => out.push({ itemId: b.itemId, title: b.title, action });
    // 둘째 주 분: 첫 주 책을 보낸 도서관(이번 실행에서 잡은 것 포함)을 빼고 정한다
    const sameRun = chosen.filter((c) => sameTitle(c.title, b.title)).map((c) => c.libraryId);
    const second = b.secondCopy ? { ...b.secondCopy, first: b.secondCopy.first || sameRun.length > 0, excludeLibraryIds: [...b.secondCopy.excludeLibraryIds, ...sameRun] } : null;
    if (second?.first && b.isbn13 && !b.needsChoice) {
      if (second.done) {
        row({ kind: 'skip', reason: '둘째 주 책도 이미 신청했어요', code: 'already' });
        continue;
      }
      const ex = new Set(second.excludeLibraryIds);
      const adv = b.advice;
      // 받는 곳에 대출가능(첫 주 도서관이 아니면) → 직접 가서 빌리기
      if (adv.kind === 'walkIn' && !ex.has(adv.libraryId)) {
        row({ kind: 'walkIn', libraryId: adv.libraryId });
        continue;
      }
      const others = b.holdings.filter((h) => libraryById(h.libraryId)?.city === 'anyang' && !ex.has(h.libraryId));
      // (a) 다른 안양 도서관에 대출가능 → 그 도서관으로 바로 상호대차
      const src = others
        .filter((h) => h.state === 'available')
        .map((h) => h.libraryId)
        .sort(bySource(b))
        .find((id) => pickCopy(b.holdings, id, 'interloan'));
      if (src) {
        const act = takeInterloan(b, src);
        row(act ?? noAccount());
        continue;
      }
      // (b) 다른 도서관에 있는데 대출중 → 읽을 목록 규칙대로 반납 뒤 다시 확인 (예약 안 씀)
      if (others.length) {
        const due = others.map((h) => h.earliestDue).filter((d): d is string => !!d && d >= todayIso).sort()[0] ?? null;
        row({ kind: 'defer', due });
        continue;
      }
      // (c) 첫 주 도서관에만 있음 → 첫 주 책을 이어 읽기
      row({ kind: 'skip', reason: continueNote(second), code: 'continue' });
      continue;
    }
    if (!b.isbn13) {
      row({ kind: 'notFound' });
      continue;
    }
    if (b.needsChoice) {
      row({ kind: 'needChoice', reason: b.needsChoice });
      continue;
    }
    // 가족 누구든 이미 빌렸거나 신청한 책
    const dup = duplicateWarnings({ title: b.title, isbn13: b.isbn13 }, '', allAccounts, applyLog.filter((e) => !e.test));
    if (dup.length) {
      row({ kind: 'skip', reason: dup[0]!, code: 'already' });
      continue;
    }
    const adv = b.advice;
    if (adv.kind === 'walkIn') {
      row({ kind: 'walkIn', libraryId: adv.libraryId });
      continue;
    }
    if (adv.kind === 'reserveAtPickup' && adv.walkInAlternatives.length) {
      row({ kind: 'walkIn', libraryId: adv.walkInAlternatives[0]! });
      continue;
    }
    if (adv.kind === 'uiwangOnly') {
      row({ kind: 'uiwangOnly', libraryIds: adv.libraryIds });
      continue;
    }
    if (adv.kind === 'wishBook') {
      row({ kind: 'notFound' });
      continue;
    }
    if (adv.kind === 'interloan') {
      const sources = [...adv.sourceLibraryIds].sort(bySource(b));
      const src = sources.find((id) => pickCopy(b.holdings, id, 'interloan'));
      if (!src) {
        row({ kind: 'skip', reason: '대출가능한 권의 등록번호를 못 찾았어요', code: 'other' });
        continue;
      }
      row(takeInterloan(b, src) ?? noAccount());
      continue;
    }
    // 안양 모두 대출중 (reserveOrWatch / reserveAtPickup 대안 없음)
    const due = adv.kind === 'reserveAtPickup' || adv.kind === 'reserveOrWatch' ? adv.expectedDate : null;
    const reservable = adv.kind === 'reserveAtPickup' ? [adv.pickupId] : adv.kind === 'reserveOrWatch' ? adv.reservableLibraryIds : [];
    const wantsReserve = enabled.some((a) => a.settings.whenAllOnLoan === 'reserve');
    if (wantsReserve && reservable.length) {
      const lib = [...reservable].sort((x, y) => orderIdx(x) - orderIdx(y)).find((id) => pickCopy(b.holdings, id, 'reserve'));
      const acc = enabled.find((a) => a.settings.whenAllOnLoan === 'reserve' && left.get(a.account.id)!.rs > 0 && left.get(a.account.id)!.used < left.get(a.account.id)!.max);
      if (lib && acc) {
        const l = left.get(acc.account.id)!;
        l.rs--;
        l.used++;
        row({ kind: 'reserve', accountId: acc.account.id, libraryId: lib, copy: pickCopy(b.holdings, lib, 'reserve')! });
        continue;
      }
    }
    row({ kind: 'defer', due });
  }
  return out;
}

/** 알림 한 줄 요약: "소년이 온다 · 혼모노 신청했어요, 12/24쯤 도착 / 1권은 다음 주로" */
export function summarizeRun(results: { title: string; done: 'applied' | 'reserved' | 'unmanned' | 'deferred' | 'walkIn' | 'notice' | 'failed' | 'skipped'; note?: string }[], arrival: string | null): string {
  const pick = (k: string) => results.filter((r) => r.done === k);
  const parts: string[] = [];
  const applied = pick('applied');
  if (applied.length) parts.push(`${applied.map((r) => r.title).join(' · ')} 신청했어요${arrival ? `, ${arrival}` : ''}`);
  const un = pick('unmanned');
  if (un.length) parts.push(`${un.map((r) => r.title).join(' · ')} 의왕 무인예약했어요`);
  const reserved = pick('reserved');
  if (reserved.length) parts.push(`${reserved.map((r) => r.title).join(' · ')} 예약했어요`);
  const walk = pick('walkIn');
  if (walk.length) parts.push(`${walk.length}권은 직접 가서 빌리면 돼요`);
  const deferred = pick('deferred');
  if (deferred.length) parts.push(`${deferred.length}권은 다음 주로`);
  const failed = pick('failed');
  if (failed.length) parts.push(`${failed.length}권은 못 했어요`);
  const notice = [...pick('notice'), ...pick('skipped')];
  if (notice.length) parts.push(`${notice.length}권은 확인이 필요해요`);
  return parts.join(' / ') || '이번 주 신청할 책이 없어요';
}
