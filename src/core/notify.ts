// 알림 판단 (순수 함수). 백그라운드 작업(web/src/auto-entry.ts)과 앱이 같이 쓴다.
// - 신청 요일 아침: 이번 주 책 n권 준비
// - 반납 3일·1일 전
// - 상호대차 도착 (내 서재의 상태가 '도착·대출대기' 쪽으로 바뀌었을 때)
// - 반납되면 알려줘 (감시 목록의 책이 어디선가 대출가능이 됐을 때)
import type { InterloanItem, LoanItem } from '../sources/anyang-mypage.ts';
import { unmannedPickupUntil, unmannedState } from '../sources/uiwang-loan.ts';
import { daysBetween, type MyLibraryStatus } from './account.ts';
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

/**
 * 알림 열쇠에 쓰는 계정 이름. 별명이 같은 계정이 둘(예: 엄마의 안양·의왕)이면 하나만 별명 그대로 두고 나머지는 id 를 붙인다.
 * (열쇠가 같으면 둘째 계정 알림이 '이미 보냄'으로 빠진다. 별명이 하나뿐이면 예전 열쇠 그대로라 업데이트 뒤 다시 울리지 않는다)
 */
export function noticeName(account: { id: string; nickname: string }, all: Array<{ id: string; nickname: string }>): string {
  const first = all.filter((a) => a.nickname === account.nickname).map((a) => a.id).sort()[0];
  return first === undefined || first === account.id ? account.nickname : `${account.nickname}#${account.id}`;
}

/** 반납 3일 전·1일 전 (계정마다 하루 한 건으로 묶음) */
export function dueNotices(accountName: string, loans: LoanItem[], todayIso: string, keyName = accountName): Notice[] {
  const out: Notice[] = [];
  for (const n of [3, 1]) {
    const hit = loans.filter((l) => l.dueDate && daysBetween(todayIso, l.dueDate) === n);
    if (!hit.length) continue;
    const due = hit[0]!.dueDate!;
    out.push({
      key: `due:${keyName}:${due}:${n}`,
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

export function arrivalNotice(accountName: string, items: InterloanItem[], todayIso: string, keyName = accountName): Notice | null {
  if (!items.length) return null;
  const where = items[0]!.to;
  return {
    key: `arrival:${keyName}:${items.map((i) => `${i.title}|${i.requestedAt ?? ''}`).join(',')}`,
    at: todayIso,
    title: `${accountName} · 상호대차 도착했어요`,
    text: `${items.map((i) => i.title).join(' · ')}${where ? ` → ${where}에서 빌리세요` : ''}`,
    target: bookTarget(items.map((i) => i.title)),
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

/** 알림 번호: 같은 열쇠면 같은 번호 (앱과 백그라운드 공용) */
export const noticeId = (key: string) => {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return Math.abs(h % 100000) + 1000;
};

/** 잠금 화면에 나올 글: 회원번호·전화번호·메일처럼 보이는 값은 가린다 */
export const lockSafe = (s: string) => s.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '•••').replace(/01\d[- ]?\d{3,4}[- ]?\d{4}/g, '•••').replace(/[A-Za-z]{0,3}\d{7,}/g, '•••');

/** 휴대폰 알림으로 보낼 값 */
export const noticePayload = (n: Notice) => ({ id: noticeId(n.key), title: lockSafe(n.title), text: lockSafe(n.text), target: n.target });

/** 이미 보낸 열쇠는 빼고, 새 열쇠를 더한 목록(최근 300개)을 돌려준다 */
export function dedupe(notices: Notice[], sent: string[]): { fresh: Notice[]; sent: string[] } {
  const seen = new Set(sent);
  const fresh = notices.filter((n) => !seen.has(n.key) && (seen.add(n.key), true));
  return { fresh, sent: [...sent, ...fresh.map((n) => n.key)].slice(-300) };
}

// ---------- 신청 성공·찾아갈 기한·무인예약 (2026-12 주인 요청) ----------
// 모든 경로(주간 자동 신청, 다시 확인해서 바로 신청, 앱에서 직접 신청)에서 성공하면 알림 한 건 (여러 권이면 묶어서).
// 그 뒤 도착 알림, 찾아갈 기한 하루 전 알림. 알림을 누르면 그 책의 이력(타임라인)이 열린다 (target 'book:<제목>|<제목>').

const md2 = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
export const bookTarget = (titles: string[]) => `book:${titles.map((t) => t.replace(/\|/g, ' ')).join('|')}`;

export interface AppliedBook {
  title: string;
  /** 누구 계정 (앱에서 붙인 별명) */
  who: string;
  /** 빌려주는 도서관 → 받는 곳 */
  from: string | null;
  to: string | null;
  /** "12/24~12/28 도착 예상" 같은 글 */
  arrival: string | null;
  kind: 'interloan' | 'reservation' | 'unmanned';
}

const KIND_WORD = { interloan: '상호대차', reservation: '예약', unmanned: '무인예약' } as const;

/** 신청 성공 알림 한 건 (여러 권 묶음). key 는 책·시각으로 만들어 같은 신청을 두 번 알리지 않는다 */
export function appliedNotice(items: AppliedBook[], todayIso: string, stamp: string): Notice | null {
  if (!items.length) return null;
  const kinds = [...new Set(items.map((i) => i.kind))];
  const word = kinds.length === 1 ? KIND_WORD[kinds[0]!] : '신청';
  const line = (i: AppliedBook) => [i.title, i.who, i.from || i.to ? `${i.from ?? ''}${i.from && i.to ? ' → ' : ''}${i.to ?? ''}` : '', i.arrival ?? ''].filter(Boolean).join(' · ');
  return {
    key: `applied:${stamp}:${items.map((i) => i.title).join(',')}`.slice(0, 300),
    at: todayIso,
    title: items.length === 1 ? `${word} 신청됐어요` : `${word} ${items.length}권 신청됐어요`,
    text: items.slice(0, 4).map(line).join('\n') + (items.length > 4 ? `\n외 ${items.length - 4}권` : ''),
    target: bookTarget(items.map((i) => i.title)),
  };
}

/** 찾아갈 기한을 모를 때: 도착(알게 된 날)부터 개관일 3일로 본다 (안양·의왕 예약 안내의 '3일'. 실제 기한은 도서관 문자 기준) */
export const HOLD_DAYS = 3;
export function holdUntil(arrivedOn: string, days = HOLD_DAYS): string {
  const [y, m, d] = arrivedOn.split('-').map(Number);
  const t = new Date(Date.UTC(y!, m! - 1, d!));
  let n = 0;
  while (n < days) {
    t.setUTCDate(t.getUTCDate() + 1);
    if (t.getUTCDay() !== 1) n++; // 월요일(대부분 정기 휴관)은 세지 않음
  }
  return t.toISOString().slice(0, 10);
}

export interface WaitingPickup {
  title: string;
  where: string | null;
  /** 찾아갈 마지막 날 */
  until: string;
  kind: 'interloan' | 'reservation' | 'unmanned';
}

/** 찾아갈 기한 하루 전 (무인예약은 기기 보관이 하루뿐이라 당일 아침에) — 계정마다 한 건 */
export function pickupDeadlineNotice(accountName: string, items: WaitingPickup[], todayIso: string, keyName = accountName): Notice | null {
  const hit = items.filter((i) => daysBetween(todayIso, i.until) === (i.kind === 'unmanned' ? 0 : 1));
  if (!hit.length) return null;
  const un = hit.every((i) => i.kind === 'unmanned');
  return {
    key: `pickup:${keyName}:${hit.map((i) => `${i.title}|${i.until}`).join(',')}`,
    at: todayIso,
    title: `${accountName} · ${un ? '오늘 17시까지 무인예약 기기에서 찾아가세요' : `내일(${md2(hit[0]!.until)})까지 찾아가세요`}`,
    text: hit.map((i) => `${i.title}${i.where ? ` · ${i.where}` : ''}`).join('\n'),
    target: bookTarget(hit.map((i) => i.title)),
  };
}

/** 무인예약 책이 기기에 들어감 / 예약한 책이 도착함 */
export function readyNotice(accountName: string, items: WaitingPickup[], todayIso: string, keyName = accountName): Notice | null {
  if (!items.length) return null;
  const un = items.every((i) => i.kind === 'unmanned');
  return {
    key: `ready:${keyName}:${items.map((i) => `${i.kind}|${i.title}|${i.until}`).join(',')}`,
    at: todayIso,
    title: `${accountName} · ${un ? '무인예약 책이 기기에 들어갔어요' : '예약한 책이 도착했어요'}`,
    text: items.map((i) => `${i.title}${i.where ? ` · ${i.where}` : ''} · ${md2(i.until)}${i.kind === 'unmanned' ? ' 17시' : ''}까지`).join('\n'),
    target: bookTarget(items.map((i) => i.title)),
  };
}

/** 다시 확인했더니 대출가능 (자동 신청을 안 켰거나 못 했을 때) */
export function readyNowNotice(title: string, libraries: string[], todayIso: string): Notice {
  return {
    key: `readynow:${title}:${todayIso}`,
    at: todayIso,
    title: '지금 신청하세요',
    text: `${title} · ${libraries.slice(0, 2).join(', ')}에 대출가능해졌어요`,
    target: bookTarget([title]),
  };
}

/** 여러 권이 한꺼번에 대출가능해졌으면 한 건으로 */
export function readyNowNotices(items: { title: string; libraries: string[] }[], todayIso: string): Notice | null {
  if (items.length < 2) return items[0] ? readyNowNotice(items[0].title, items[0].libraries, todayIso) : null;
  return {
    key: `readynow:${items.map((i) => i.title).sort().join(',')}:${todayIso}`,
    at: todayIso,
    title: `${items.length}권 지금 신청하세요`,
    text: items.map((i) => `${i.title} · ${i.libraries.slice(0, 2).join(', ')}에 대출가능해졌어요`).join('\n'),
    target: bookTarget(items.map((i) => i.title)),
  };
}

/** 수업일까지 늦어질 수 있음 + 대안 */
export function lateNotice(title: string, needBy: string, alternatives: string[], todayIso: string): Notice {
  return {
    key: `late:${title}:${needBy}`,
    at: todayIso,
    title: `늦어질 수 있어요 · 수업 ${md2(needBy)}`,
    text: `${title} · 계속 확인해요${alternatives.length ? `\n${alternatives.slice(0, 2).join('\n')}` : ''}`,
    target: bookTarget([title]),
  };
}

/**
 * 내 서재 → 찾아가야 할 책들 (상호대차 도착, 무인예약 기기에 들어감, 예약 도착).
 * 처음 본 날을 arrivals 에 기억해 기한을 모를 때 계산에 쓴다. newly = 이번에 처음 도착으로 본 것.
 */
export function pickupWatch(
  accountId: string,
  st: MyLibraryStatus,
  arrivals: Record<string, string>,
  todayIso: string,
): { waiting: WaitingPickup[]; newly: WaitingPickup[]; arrivals: Record<string, string> } {
  const next: Record<string, string> = {};
  const waiting: WaitingPickup[] = [];
  const newly: WaitingPickup[] = [];
  const add = (key: string, w: Omit<WaitingPickup, 'until'>, pickupBy: string | null | undefined, until: (on: string) => string) => {
    const k = `${accountId}|${key}`;
    const on = arrivals[k] ?? todayIso;
    next[k] = on;
    const item = { ...w, until: pickupBy ?? until(on) };
    waiting.push(item);
    if (!arrivals[k]) newly.push(item);
  };
  for (const i of st.interloans) if (i.active && i.status && ARRIVED.test(i.status)) add(`i|${i.title}|${i.requestedAt ?? ''}`, { title: i.title, where: i.to, kind: 'interloan' }, i.pickupBy, (on) => holdUntil(on));
  for (const r of st.reservations) {
    if (!r.active) continue;
    if (r.unmanned) {
      if (unmannedState(r.status) === 'loaded') add(`u|${r.title}|${r.reservedAt ?? ''}`, { title: r.title, where: r.library, kind: 'unmanned' }, r.pickupBy, unmannedPickupUntil);
    } else if (r.status && ARRIVED.test(r.status)) add(`r|${r.title}|${r.reservedAt ?? ''}`, { title: r.title, where: r.library, kind: 'reservation' }, r.pickupBy, (on) => holdUntil(on));
  }
  return { waiting, newly, arrivals: next };
}
