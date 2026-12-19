import { describe, expect, it } from 'vitest';
import type { LibraryAccount } from '../src/core/account.ts';
import { applyOrder, cardPeople, isCardLink, samePerson } from '../src/core/cardpick.ts';
import { moveItem } from '../web/src/drag-sort.ts';
import { cardGroups } from '../web/src/membercard-ui.ts';

// 가짜 가족 계정
const acc = (id: string, nickname: string, site?: 'uiwang'): LibraryAccount => ({ id, nickname, ...(site ? { site } : {}) });
const mom = acc('a1', '엄마');
const kid = acc('a2', '첫째');
const momUw = acc('u1', '엄마', 'uiwang');
const dad = acc('a3', '아빠');
const all = [momUw, mom, kid, dad];

describe('회원증 고르는 화면 순서', () => {
  it('정한 순서 먼저, 새 항목은 원래 순서대로 뒤에', () => {
    const ids = (xs: LibraryAccount[]) => xs.map((a) => a.id);
    expect(ids(applyOrder([mom, kid, dad], (a) => a.id, ['a3', 'a1']))).toEqual(['a3', 'a1', 'a2']);
    expect(ids(applyOrder([mom, kid, dad], (a) => a.id, ['gone', 'a2']))).toEqual(['a2', 'a1', 'a3']);
    expect(ids(applyOrder([mom, kid], (a) => a.id, undefined))).toEqual(['a1', 'a2']);
  });
  it('도서관별 묶음: 기본은 안양 → 의왕, 끌어 정한 도서관·사람 순서를 따른다', () => {
    expect(cardGroups(all).map((g) => [g.site, g.accounts.map((a) => a.id)])).toEqual([
      ['anyang', ['a1', 'a2', 'a3']],
      ['uiwang', ['u1']],
    ]);
    const ordered = cardGroups(all, { sites: ['uiwang', 'anyang'], people: { anyang: ['a3', 'a2'] } });
    expect(ordered.map((g) => [g.site, g.accounts.map((a) => a.id)])).toEqual([
      ['uiwang', ['u1']],
      ['anyang', ['a3', 'a2', 'a1']],
    ]);
  });
  it('끌어 옮긴 자리', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveItem(['a', 'b'], 5, 0)).toEqual(['a', 'b']);
  });
});

describe('같은 사람', () => {
  it('같은 사람으로 연결된 계정은 한 사람, 안양 먼저', () => {
    const people = cardPeople(all, [['a1', 'u1'], ['x', 'y']]);
    expect(people.map((p) => p.name)).toEqual(['엄마', '첫째', '아빠']);
    expect(people[0]!.accounts.map((a) => a.id)).toEqual(['a1', 'u1']);
    expect(samePerson(all, [['a1', 'u1']], 'u1').map((a) => a.id)).toEqual(['a1', 'u1']);
  });
  it('연결하지 않으면 별명이 같아도 따로', () => {
    expect(cardPeople(all, []).map((p) => p.accounts.length)).toEqual([1, 1, 1, 1]);
    expect(samePerson(all, [], 'u1')).toEqual([momUw]);
  });
});

describe('앱 바로가기', () => {
  it('회원증 링크만 알아본다', () => {
    expect(isCardLink('libraryloan://card')).toBe(true);
    expect(isCardLink('libraryloan://card?acc=a2')).toBe(true);
    expect(isCardLink('libraryloan://book/9788901234567')).toBe(false);
    expect(isCardLink('https://example.com/card')).toBe(false);
  });
});
