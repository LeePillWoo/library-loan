// 모바일 회원증: 고르는 화면(도서관 → 사람) 순서와 같은 사람 묶음. 순수 함수.
import type { LibraryAccount } from './account.ts';

export type CardSite = 'anyang' | 'uiwang';
export const cardSite = (a: Pick<LibraryAccount, 'site'>): CardSite => (a.site === 'uiwang' ? 'uiwang' : 'anyang');

/** 사용자가 끌어 정한 회원증 화면 순서 (이 화면에만. 도서관 탭 즐겨찾기 순서와 별개) */
export interface CardOrder {
  sites?: CardSite[];
  /** 도서관별 계정 id 순서 */
  people?: Partial<Record<CardSite, string[]>>;
}

/** order 에 있는 것은 그 순서로 앞에, 없는 것(새 계정 등)은 원래 순서대로 뒤에 */
export function applyOrder<T>(list: T[], key: (x: T) => string, order: string[] | undefined): T[] {
  if (!order?.length) return list;
  const rank = new Map(order.map((k, i) => [k, i]));
  return list
    .map((x, i) => ({ x, i, r: rank.get(key(x)) }))
    .sort((a, b) => (a.r ?? order.length + a.i) - (b.r ?? order.length + b.i))
    .map((o) => o.x);
}

export interface CardPerson {
  /** 묶음의 첫 계정 id (화면 열쇠) */
  key: string;
  name: string;
  /** 안양 먼저, 그다음 의왕. 같은 도서관이면 계정 목록 순서 */
  accounts: LibraryAccount[];
}

/**
 * 같은 사람으로 연결된 계정(가족 아이콘 묶음 ids)을 한 사람으로 묶는다. 연결하지 않았으면 별명이 같아도 각자.
 * 순서는 계정 목록에서 처음 나온 순서.
 */
export function cardPeople(accounts: LibraryAccount[], groups: string[][]): CardPerson[] {
  const out: CardPerson[] = [];
  const byGroup = new Map<number, CardPerson>();
  for (const a of accounts) {
    const g = groups.findIndex((ids) => ids.includes(a.id));
    const hit = g >= 0 ? byGroup.get(g) : undefined;
    if (hit) {
      hit.accounts.push(a);
      continue;
    }
    const p: CardPerson = { key: a.id, name: a.nickname, accounts: [a] };
    if (g >= 0) byGroup.set(g, p);
    out.push(p);
  }
  for (const p of out) p.accounts.sort((x, y) => (cardSite(x) === cardSite(y) ? 0 : cardSite(x) === 'anyang' ? -1 : 1));
  return out;
}

/** 같은 사람의 다른 도서관 계정 (회원증 팝업의 안양·의왕 탭). 연결 안 했으면 자기 하나 */
export function samePerson(accounts: LibraryAccount[], groups: string[][], id: string): LibraryAccount[] {
  return cardPeople(accounts, groups).find((p) => p.accounts.some((a) => a.id === id))?.accounts ?? [];
}

/** 앱 바로가기 libraryloan://card(?acc=id) 인지. 바로가기는 늘 고르는 화면을 연다 */
export function isCardLink(href: string): boolean {
  return /^libraryloan:\/\/card\/?(?:\?.*)?$/.test(href.trim());
}
