import { toIsoDate } from './libraries.ts';
import { parseIso } from './quota.ts';
import type { ReadingVia, Recheck } from './loanrule.ts';
import type { PairRef } from './twoweek.ts';

/** 읽을 책 목록의 한 항목. 순서(order)와 읽을 주(week, 그 주 월요일 날짜)를 가진다. */
export interface ReadingItem {
  id: string;
  title: string;
  authors?: string[];
  isbn13?: string | null;
  /** 읽을 주의 월요일 (YYYY-MM-DD). 없으면 '날짜 미정' */
  week?: string | null;
  order: number;
  done?: boolean;
  memo?: string | null;
  /** 판(개정판)·권차를 사람이 골라야 함. 이유 한 줄. 자동 신청은 건너뛰고 알림만 */
  needsChoice?: string | null;
  /** 이 ISBN 의 도서관 책이 이 책이 맞다고 확인함 (사람이 고름, 또는 same-book.ts 규칙 통과) */
  confirmedIsbn?: string | null;
  /** 판 상관없음: 대출 가능한 판 아무거나 (최신판 먼저) */
  anyEdition?: boolean;
  /** 같은 책의 다른 판 ISBN (최신 → 옛 순) */
  alternates?: string[];
  /** 책이 필요한 날 (수업일). 있으면 읽을 주(week)는 신청일이 든 주 */
  needBy?: string | null;
  /** 이 책을 쓰는 모든 수업일 (나눠 읽기) */
  classDates?: string[];
  publisher?: string | null;
  cover?: string | null;
  /** 어디서 왔는지 (학원 커리큘럼이면 학생, 퍼플 추천이면 퍼플 계정, 여러 권 붙여넣기·커리큘럼 사진). 없으면 직접 넣은 책 */
  source?: { kind: 'academy'; studentId: string } | { kind: 'purple'; accountId: string } | { kind: 'paste' } | { kind: 'photo' } | null;
  /** 커리큘럼 바뀜·빠짐 표시 */
  flag?: string | null;
  /** 신청일이 지났는데 안양에 대출가능이 없을 때: 반납예정일 뒤 다시 확인 (백그라운드 하루 동기화에 얹음) */
  recheck?: Recheck | null;
  /** 상호대차 대신 사람이 고른 방법(무인예약대출·대출예약)으로 신청함. 있으면 자동 상호대차·다시 확인에서 뺀다 */
  via?: ReadingVia | null;
  viaAt?: string | null;
  /** 2주 연속 읽는 학원 책: 첫 주(1)·둘째 주(2) 항목 짝. 둘째 주는 다른 도서관에서 따로 신청 (twoweek.ts) */
  pair?: PairRef | null;
}

/** 날짜가 속한 주의 월요일 */
export function weekStart(iso: string): string {
  const d = parseIso(iso);
  const diff = (d.getDay() + 6) % 7; // 월=0
  d.setDate(d.getDate() - diff);
  return toIsoDate(d);
}

/** "12월 3째 주 (12/14~12/20)" — 주차는 그 주 월요일이 속한 달 기준 */
export function weekLabel(mondayIso: string): string {
  const mon = parseIso(mondayIso);
  const sun = new Date(mon);
  sun.setDate(mon.getDate() + 6);
  const nth = Math.floor((mon.getDate() - 1) / 7) + 1;
  const md = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`;
  return `${mon.getMonth() + 1}월 ${nth}째 주 (${md(mon)}~${md(sun)})`;
}

export interface WeekGroup {
  week: string | null;
  label: string;
  items: ReadingItem[];
}

/** 주별로 묶기: 주는 날짜순, 주 안에서는 order 순. 날짜 미정은 맨 뒤. */
export function groupByWeek(items: ReadingItem[]): WeekGroup[] {
  const map = new Map<string | null, ReadingItem[]>();
  for (const it of [...items].sort((a, b) => a.order - b.order)) {
    const key = it.week ? weekStart(it.week) : null;
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(it);
  }
  const weeks = [...map.keys()].filter((k): k is string => k !== null).sort();
  const groups: WeekGroup[] = weeks.map((w) => ({ week: w, label: weekLabel(w), items: map.get(w)! }));
  if (map.has(null)) groups.push({ week: null, label: '날짜 미정', items: map.get(null)! });
  return groups;
}

/** 한 칸 위/아래로 옮기기. 같은 주 안에서 바로 옆 항목과 order 를 바꾼다. 새 배열을 돌려준다. */
export function moveItem(items: ReadingItem[], id: string, dir: -1 | 1): ReadingItem[] {
  const target = items.find((i) => i.id === id);
  if (!target) return items;
  const key = (i: ReadingItem) => (i.week ? weekStart(i.week) : null);
  const peers = items.filter((i) => key(i) === key(target)).sort((a, b) => a.order - b.order);
  const idx = peers.findIndex((i) => i.id === id);
  const other = peers[idx + dir];
  if (!other) return items;
  return items.map((i) =>
    i.id === target.id ? { ...i, order: other.order } : i.id === other.id ? { ...i, order: target.order } : i,
  );
}

/**
 * 끌어 옮긴 뒤: ids 를 이 순서로. 그 책들이 쓰던 order 값들을 작은 것부터 다시 나눠 준다
 * → 다른 주·다른 책의 순서는 그대로, 같은 주 안 순서만 바뀐다
 */
export function reorderWithin(items: ReadingItem[], ids: string[]): ReadingItem[] {
  const pos = new Map(ids.map((id, n) => [id, n]));
  const orders = items.filter((i) => pos.has(i.id)).map((i) => i.order).sort((a, b) => a - b);
  if (orders.length !== ids.length) return items;
  return items.map((i) => (pos.has(i.id) ? { ...i, order: orders[pos.get(i.id)!]! } : i));
}

/** order 를 0,1,2… 로 다시 매기기 (추가·삭제 뒤 정리용) */
export function renumber(items: ReadingItem[]): ReadingItem[] {
  return [...items].sort((a, b) => a.order - b.order).map((i, n) => ({ ...i, order: n }));
}

export function nextOrder(items: ReadingItem[]): number {
  return items.reduce((m, i) => Math.max(m, i.order), -1) + 1;
}
