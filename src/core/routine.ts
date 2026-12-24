// 주간 신청 루틴 (기본: 매주 화요일). 이번 1차는 앱을 열면 카드로 보여주는 것까지.
// 2차(APK): 서버 예약 실행(worker.ts scheduled) + 푸시 알림이 같은 함수를 쓴다.
import { toIsoDate, weekdayName } from './libraries.ts';
import { parseIso } from './quota.ts';
import { weekStart, type ReadingItem } from './schedule.ts';
import type { Advice } from './types.ts';

/** 이번 주(월~일)의 신청 요일 날짜 */
export function routineDateThisWeek(todayIso: string, weekday: number): string {
  const mon = parseIso(weekStart(todayIso));
  const offset = (weekday + 6) % 7; // 월=0 … 일=6
  mon.setDate(mon.getDate() + offset);
  return toIsoDate(mon);
}

export type RoutinePhase = 'before' | 'today' | 'after';

export function routinePhase(todayIso: string, weekday: number): RoutinePhase {
  const d = routineDateThisWeek(todayIso, weekday);
  return todayIso < d ? 'before' : todayIso === d ? 'today' : 'after';
}

/** 이번 주에 신청할 책: 읽을 목록에서 이번 주로 정한 책 중 안 읽은 것 (순서대로) */
export function booksForWeek(items: ReadingItem[], todayIso: string): ReadingItem[] {
  const mon = weekStart(todayIso);
  return items
    .filter((i) => !i.done && i.week && weekStart(i.week) === mon)
    .sort((a, b) => a.order - b.order);
}

/**
 * 확인하면서 찾은 ISBN·저자를 '지금' 읽을 목록에 채운다. 확인하는 동안 넣거나 지우거나 고친 것은 그대로 둔다.
 * 채울 것이 없으면 null (저장하지 않음).
 */
export function fillFoundBooks(items: ReadingItem[], found: Map<string, { isbn13: string | null; authors: string[] }>): ReadingItem[] | null {
  let changed = false;
  const next = items.map((i) => {
    const f = found.get(i.id);
    if (!f?.isbn13 || i.isbn13) return i;
    changed = true;
    return { ...i, isbn13: f.isbn13, authors: f.authors };
  });
  return changed ? next : null;
}

export function routineTitle(todayIso: string, weekday: number): string {
  const d = routineDateThisWeek(todayIso, weekday);
  const phase = routinePhase(todayIso, weekday);
  const day = `${weekdayName(weekday)}요일(${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))})`;
  return phase === 'today' ? `오늘은 신청하는 날 · ${day}` : phase === 'before' ? `이번 주 ${day} 신청` : `이번 주 신청일 ${day} 지남`;
}

/** 카드 한 줄 요약: 무엇을 하면 되는지 */
export function routineLine(advice: Advice): { tone: 'go' | 'wait' | 'none'; text: string } {
  switch (advice.kind) {
    case 'interloan':
      return { tone: 'go', text: '안양에 대출가능 → 상호대차 신청' };
    case 'walkIn':
      return { tone: 'go', text: '수령처에 있음 → 직접 가서 빌리기' };
    case 'reserveAtPickup':
    case 'reserveOrWatch':
      return { tone: 'wait', text: advice.expectedDate ? `모두 대출중 · ${short(advice.expectedDate)}쯤 반납 예정` : '모두 대출중 · 예약 가능' };
    case 'uiwangOnly':
      return { tone: 'wait', text: `안양 대출중${advice.expectedDate ? `(${short(advice.expectedDate)}쯤 반납)` : ''} · 의왕에 대출가능` };
    case 'wishBook':
      return { tone: 'none', text: '소장 도서관 없음 → 희망도서' };
  }
}

const short = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
