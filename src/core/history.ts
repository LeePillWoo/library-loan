// 가족 전 계정(안양·의왕)의 대출 이력. 순수 함수.
// 내 서재를 읽을 때마다(이미 하는 요청) 대출 목록을 이 폰에 쌓고,
// 다음에 읽었을 때 목록에서 빠진 책은 '반납'으로 본다. 반납일은 빠진 걸 처음 본 날(정확한 반납일이 아님).
import type { LoanItem } from '../sources/anyang-mypage.ts';
import type { LibraryAccount, MyLibraryStatus } from './account.ts';
import { daysBetween, titleKey } from './account.ts';

export type HistoryState = 'loan' | 'overdue' | 'returned';

export interface HistoryEntry {
  /** 계정 + 제목 + 대출일 */
  id: string;
  accountId: string;
  site: 'anyang' | 'uiwang';
  title: string;
  isbn13?: string | null;
  authors?: string[];
  regNo?: string;
  detail?: LoanItem['detail'];
  cover?: string | null;
  library: string | null;
  loanDate: string | null;
  dueDate: string | null;
  /** 목록에서 빠진 걸 처음 본 날 (= 반납 확인일). 없으면 아직 빌리는 중 */
  returnedAt?: string | null;
  /** 마지막으로 내 서재에서 본 날 */
  seenAt: string;
  /** 반납 전 마지막으로 본 연체 일수 */
  overdueDays?: number;
}

const entryId = (accountId: string, l: Pick<LoanItem, 'title' | 'loanDate'>) => `${accountId}|${titleKey(l.title)}|${l.loanDate ?? ''}`;

/**
 * 한 계정의 새 내 서재 상태를 이력에 합친다. 새 배열을 돌려준다.
 * - 지금 대출 목록에 있는 책: 넣거나 반납예정일(연장)·연체를 고침
 * - 전에 빌리는 중이던 이 계정 책이 이번 목록에 없으면 반납으로 (대출 목록을 못 읽었으면 건드리지 않음)
 */
export function mergeLoanHistory(prev: HistoryEntry[], account: Pick<LibraryAccount, 'id' | 'site'>, status: MyLibraryStatus, todayIso: string, max = Infinity): HistoryEntry[] {
  const site = account.site === 'uiwang' ? 'uiwang' : 'anyang';
  const seen = new Set<string>();
  const byId = new Map(prev.map((e) => [e.id, e]));
  const next = prev.map((e) => ({ ...e }));
  const index = new Map(next.map((e, i) => [e.id, i]));
  for (const l of status.loans) {
    const id = entryId(account.id, l);
    seen.add(id);
    const row: HistoryEntry = {
      id,
      accountId: account.id,
      site,
      title: l.title,
      ...(l.regNo && { regNo: l.regNo }),
      ...(l.detail && { detail: l.detail }),
      ...(l.authors && { authors: l.authors }),
      ...(l.isbn13 && { isbn13: l.isbn13 }),
      library: l.library,
      loanDate: l.loanDate,
      dueDate: l.dueDate,
      returnedAt: null,
      seenAt: todayIso,
      overdueDays: l.overdueDays,
    };
    if (byId.has(id)) next[index.get(id)!] = { ...byId.get(id)!, ...row, library: l.library ?? byId.get(id)!.library };
    else {
      index.set(id, next.length);
      byId.set(id, row);
      next.push(row);
    }
  }
  if (!status.unreadable?.includes('loans')) {
    for (const e of next) if (e.accountId === account.id && !e.returnedAt && !seen.has(e.id)) e.returnedAt = todayIso;
  }
  // 오래된 반납 기록부터 덜어낸다 (빌리는 중인 책은 남김)
  if (next.length > max) {
    const open = next.filter((e) => !e.returnedAt);
    const done = next.filter((e) => e.returnedAt).sort((a, b) => (b.returnedAt! < a.returnedAt! ? -1 : 1));
    return [...open, ...done.slice(0, Math.max(0, max - open.length))];
  }
  return next;
}

/**
 * 홈페이지 '대출이력' 화면에서 읽은 지난 대출로 처음 채우기 (계정마다 한 번). 반납 확인일보다 사이트 반납일을 우선한다.
 * 반납일 칸이 없으면 오늘을 '반납 확인일'을 둔다.
 */
export function seedLoanHistory(
  prev: HistoryEntry[],
  account: Pick<LibraryAccount, 'id' | 'site'>,
  past: Array<{ title: string; library: string | null; loanDate: string | null; returnDate: string | null; dueDate: string | null }>,
  todayIso: string,
): HistoryEntry[] {
  const site = account.site === 'uiwang' ? 'uiwang' : 'anyang';
  const have = new Map(prev.map((e) => [e.id, e]));
  let changed = false;
  for (const p of past) {
    const id = entryId(account.id, p);
    const old = have.get(id);
    if (old) {
      if (old.returnedAt && p.returnDate && old.returnedAt !== p.returnDate) {
        have.set(id, { ...old, returnedAt: p.returnDate });
        changed = true;
      }
      continue;
    }
    const returnedAt = p.returnDate ?? todayIso;
    have.set(id, { id, accountId: account.id, site, title: p.title, library: p.library, loanDate: p.loanDate, dueDate: p.dueDate, returnedAt, seenAt: todayIso });
  }
  return changed || have.size > prev.length ? [...have.values()] : prev;
}

export function historyState(e: HistoryEntry, todayIso: string): HistoryState {
  if (e.returnedAt) return 'returned';
  if ((e.dueDate && e.dueDate < todayIso) || (e.overdueDays ?? 0) > 0) return 'overdue';
  return 'loan';
}

/** "반납 D-3" · "오늘 반납" · "연체 2일" · "12/20 반납 확인" */
export function dueText(e: HistoryEntry, todayIso: string): string {
  const st = historyState(e, todayIso);
  const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
  if (st === 'returned') return `${md(e.returnedAt!)} 반납 확인`;
  if (!e.dueDate) return '반납예정일 모름';
  const left = daysBetween(todayIso, e.dueDate);
  if (left < 0 || st === 'overdue') return `연체 ${Math.max(-left, e.overdueDays ?? 0)}일`;
  if (left === 0) return '오늘 반납';
  return `반납 D-${left}`;
}

export type HistorySort = 'date' | 'account' | 'library' | 'title';
export interface HistoryFilter {
  accountId?: string | null;
  site?: 'anyang' | 'uiwang' | null;
  state?: 'open' | 'overdue' | 'returned' | null;
  q?: string | null;
}

export function filterHistory(list: HistoryEntry[], f: HistoryFilter, todayIso: string): HistoryEntry[] {
  const q = f.q ? titleKey(f.q) : '';
  return list.filter((e) => {
    if (f.accountId && e.accountId !== f.accountId) return false;
    if (f.site && e.site !== f.site) return false;
    const st = historyState(e, todayIso);
    if (f.state === 'open' && st === 'returned') return false;
    if (f.state === 'overdue' && st !== 'overdue') return false;
    if (f.state === 'returned' && st !== 'returned') return false;
    if (q && !titleKey(e.title).includes(q) && !(e.library ?? '').includes(f.q!.trim())) return false;
    return true;
  });
}

const ko = (a: string, b: string) => a.localeCompare(b, 'ko');
/** 날짜는 최근 대출 먼저, 나머지는 가나다순 (같으면 최근 먼저). 연체는 어느 정렬에서도 맨 위 */
export function sortHistory(list: HistoryEntry[], by: HistorySort, todayIso: string, accountName: (id: string) => string = (id) => id): HistoryEntry[] {
  const date = (e: HistoryEntry) => e.loanDate ?? e.dueDate ?? e.seenAt;
  const recent = (a: HistoryEntry, b: HistoryEntry) => ko(date(b), date(a));
  const key: Record<HistorySort, (a: HistoryEntry, b: HistoryEntry) => number> = {
    date: recent,
    account: (a, b) => ko(accountName(a.accountId), accountName(b.accountId)) || recent(a, b),
    library: (a, b) => ko(a.library ?? '힣', b.library ?? '힣') || recent(a, b),
    title: (a, b) => ko(a.title, b.title) || recent(a, b),
  };
  const overdue = (e: HistoryEntry) => (historyState(e, todayIso) === 'overdue' ? 0 : 1);
  return [...list].sort((a, b) => overdue(a) - overdue(b) || key[by](a, b));
}

export interface HistorySummary {
  open: number;
  overdue: number;
  returned: number;
  /** 가장 가까운 반납예정일 (빌리는 중인 책) */
  nextDue: string | null;
}
export function historySummary(list: HistoryEntry[], todayIso: string): HistorySummary {
  let open = 0;
  let overdue = 0;
  let returned = 0;
  let nextDue: string | null = null;
  for (const e of list) {
    const st = historyState(e, todayIso);
    if (st === 'returned') returned++;
    else {
      open++;
      if (st === 'overdue') overdue++;
      else if (e.dueDate && (!nextDue || e.dueDate < nextDue)) nextDue = e.dueDate;
    }
  }
  return { open, overdue, returned, nextDue };
}

/** 계정 화면(내 정보)에 정지 기간이 나왔을 때만 한 줄. 지난 정지는 안 보임 */
export function suspensionText(status: MyLibraryStatus | null | undefined, todayIso: string): string | null {
  const s = status?.suspendedUntil;
  if (!s || s < todayIso) return null;
  if (s.startsWith('9999')) return '대출 정지 중 (해제일 안내 없음)';
  return `대출 정지 ${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}까지`;
}
