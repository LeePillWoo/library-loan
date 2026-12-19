// 알림 판단 (순수 함수). 백그라운드 작업(web/src/auto-entry.ts)과 앱이 같이 쓴다.
// - 신청 요일 아침: 이번 주 책 n권 준비
// - 반납 3일·1일 전
// - 상호대차 도착 (내 서재의 상태가 '도착·대출대기' 쪽으로 바뀌었을 때)
// - 반납되면 알려줘 (감시 목록의 책이 어디선가 대출가능이 됐을 때)
import type { InterloanItem, LoanItem } from '../sources/anyang-mypage.ts';
import { daysBetween } from './account.ts';
import { libraryById } from './libraries.ts';
import type { LibraryHolding } from './types.ts';

export interface NotifySettings {
  /** 신청 요일 아침 알림 + 자동 신청 실행 시각 */
  weekly: boolean;
  hour: number;
  minute: number;
  due: boolean;
  arrival: boolean;
  watch: boolean;
}
export const DEFAULT_NOTIFY: NotifySettings = { weekly: true, hour: 9, minute: 0, due: true, arrival: true, watch: true };

/** 앱 안 알림함에 남기는 한 건 (못 본 알림 배지) */
export interface Notice {
  /** 같은 알림을 두 번 보내지 않기 위한 열쇠 */
  key: string;
  at: string;
  title: string;
  text: string;
  /** 눌렀을 때 갈 곳: 'reading' | 'library' | 'choices' | 'search:<isbn>' | 'login:<accountId>' */
  target: string;
  read?: boolean;
}

/** 다음 '신청 요일 hh:mm' (지금보다 뒤) — 휴대폰 현지 시각 기준, epoch ms */
export function nextWeeklyAt(now: Date, weekday: number, hour: number, minute: number): number {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0, 0);
  let add = (weekday - d.getDay() + 7) % 7;
  if (add === 0 && d.getTime() <= now.getTime()) add = 7;
  d.setDate(d.getDate() + add);
  return d.getTime();
}

export function weeklyReadyNotice(todayIso: string, titles: string[]): Notice | null {
  if (!titles.length) return null;
  return {
    key: `weekly:${todayIso}`,
    at: todayIso,
    title: `이번 주 책 ${titles.length}권 준비됐어요`,
    text: titles.slice(0, 3).join(' · ') + (titles.length > 3 ? ` 외 ${titles.length - 3}권` : ''),
    target: 'reading',
  };
}

/** 반납 3일 전·1일 전 (계정마다 하루 한 건으로 묶음) */
export function dueNotices(accountName: string, loans: LoanItem[], todayIso: string): Notice[] {
  const out: Notice[] = [];
  for (const n of [3, 1]) {
    const hit = loans.filter((l) => l.dueDate && daysBetween(todayIso, l.dueDate) === n);
    if (!hit.length) continue;
    const due = hit[0]!.dueDate!;
    out.push({
      key: `due:${accountName}:${due}:${n}`,
      at: todayIso,
      title: `${accountName} · 반납 ${n === 1 ? '내일' : `${n}일 전`}이에요`,
      text: `${hit.map((l) => l.title).slice(0, 3).join(' · ')}${hit.length > 3 ? ` 외 ${hit.length - 3}권` : ''} (${Number(due.slice(5, 7))}/${Number(due.slice(8, 10))}까지)`,
      target: 'library',
    });
  }
  return out;
}

const ARRIVED = /도착|비치|수령\s*대기|대출\s*대기|대출\s*가능|찾아\s*가/;

/** 상호대차가 도착(수령처에서 빌릴 수 있음)으로 바뀐 책 */
export function arrivedInterloans(prev: InterloanItem[] | null | undefined, next: InterloanItem[]): InterloanItem[] {
  const was = new Map((prev ?? []).map((i) => [`${i.title}|${i.requestedAt ?? ''}`, i.status ?? '']));
  return next.filter((i) => i.status && ARRIVED.test(i.status) && !ARRIVED.test(was.get(`${i.title}|${i.requestedAt ?? ''}`) ?? ''));
}

export function arrivalNotice(accountName: string, items: InterloanItem[], todayIso: string): Notice | null {
  if (!items.length) return null;
  const where = items[0]!.to;
  return {
    key: `arrival:${accountName}:${items.map((i) => `${i.title}|${i.requestedAt ?? ''}`).join(',')}`,
    at: todayIso,
    title: `${accountName} · 상호대차 도착했어요`,
    text: `${items.map((i) => i.title).join(' · ')}${where ? ` → ${where}에서 빌리세요` : ''}`,
    target: 'library',
  };
}

/** 반납되면 알려줘 */
export interface WatchItem {
  isbn13: string;
  title: string;
  addedAt: string;
  /** 알린 날 (알린 뒤엔 목록에서 '알림 보냄'으로) */
  notifiedAt?: string | null;
}

/** 감시 중인 책이 대출가능이 된 도서관 (안양 먼저, 고른 내 도서관 순서) */
export function watchHit(holdings: LibraryHolding[], libraryOrder: string[] = []): LibraryHolding | null {
  const avail = holdings.filter((h) => h.state === 'available');
  if (!avail.length) return null;
  const rank = (h: LibraryHolding) => {
    const i = libraryOrder.indexOf(h.libraryId);
    return (libraryById(h.libraryId)?.city === 'anyang' ? 0 : 1000) + (i < 0 ? 500 : i);
  };
  return [...avail].sort((a, b) => rank(a) - rank(b))[0]!;
}

export function watchNotice(item: WatchItem, hit: LibraryHolding, todayIso: string): Notice {
  return {
    key: `watch:${item.isbn13}:${todayIso}`,
    at: todayIso,
    title: '반납됐어요',
    text: `${item.title} → ${libraryById(hit.libraryId)?.name ?? hit.libraryId}에 대출가능`,
    target: `search:${item.isbn13}`,
  };
}

/** 이미 보낸 열쇠는 빼고, 새 열쇠를 더한 목록(최근 300개)을 돌려준다 */
export function dedupe(notices: Notice[], sent: string[]): { fresh: Notice[]; sent: string[] } {
  const seen = new Set(sent);
  const fresh = notices.filter((n) => !seen.has(n.key) && (seen.add(n.key), true));
  return { fresh, sent: [...sent, ...fresh.map((n) => n.key)].slice(-300) };
}
