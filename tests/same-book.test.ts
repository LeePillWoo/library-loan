import { describe, expect, it } from 'vitest';
import { identifyBook } from '../src/core/batch.ts';
import { dropWrongMatches, pickPurple } from '../src/core/purple-match.ts';
import type { PurpleEntry, PurpleWeek } from '../src/core/purple.ts';
import { applyIssue, compareAuthors, compareWorks, focusedQueries, isSameBook, linkBroken, sameTitle, SIMILAR_TEXT } from '../src/core/same-book.ts';
import type { BookCandidate } from '../src/core/types.ts';

const c = (title: string, author: string, isbn13: string): BookCandidate => ({ title, authors: author ? [author] : [], publisher: null, isbn13, isbn10: null, thumbnail: null, year: '2010' });
const ZANG = c('Rocky Zang in the amazing Mr. Magic', 'Megan McDonald; illustrated by Erwin Madrid', '9780000000201');
const level = (a: string, aa: string[], b: string, bb: string[]) => compareWorks({ title: a, authors: aa }, { title: b, authors: bb }).level;

describe('같은 책 규칙', () => {
  it('앞부분만 겹치는 제목은 다른 책 (Rocky)', () => {
    expect(level('Rocky', ['Ellen Miles'], ZANG.title, ZANG.authors)).toBe('no');
    expect(level('Rocky', [], ZANG.title, ZANG.authors)).toBe('no');
    expect(level('Nate the Great', ['Marjorie Sharmat'], 'Nate the great and the lost list', ['Marjorie Weinman Sharmat'])).toBe('no');
  });
  it('짧은 제목은 저자나 시리즈까지 확인돼야 한다 (Cuddles)', () => {
    expect(level('Cuddles', [], 'Cuddles', [])).toBe('maybe');
    expect(level('Cuddles', ['Ellen Miles'], 'Cuddles', ['John Smith'])).toBe('maybe');
    expect(level('Cuddles', ['Ellen Miles'], 'The Puppy Place. 52, Cuddles', ['by Ellen Miles'])).toBe('same');
    expect(compareWorks({ title: 'Cuddles', series: ['The Puppy Place'] }, { title: 'The Puppy Place. 52, Cuddles', authors: [] }).level).toBe('same');
  });
  it('같은 시리즈 다른 권은 다른 책', () => {
    expect(level('이상한 과자 가게 전천당 3', ['히로시마 레이코'], '이상한 과자 가게 전천당. 4', ['히로시마 레이코 글'])).toBe('no');
    expect(level('만복이네 떡집', ['김리리'], '장군이네 떡집', ['김리리 글 ; 이승현 그림'])).toBe('no');
    expect(level('Heroes in training 3', ['Joan Holub'], 'Heroes in training. 13, Hermes and the horse with wings', ['Joan Holub'])).toBe('no');
  });
  it('시리즈·권차를 뗀 권 제목은 같은 책', () => {
    expect(level('Hermes and the Horse with Wings', ['Joan Holub'], 'Heroes in training. 13, Hermes and the horse with wings', ['by Tracey West ; Joan Holub'])).toBe('same');
    expect(level('Write On!', ['Nancy Krulik'], 'Katie Kazoo, switcheroo. 17, Write on!', ['by Nancy Krulik;, illustrated by John & Wendy'])).toBe('same');
    expect(level('만복이네 떡집', ['김리리'], '만복이네 떡 집', ['김리리 글;, 이승현 그림'])).toBe('same');
  });
  it('시리즈 이름·번호를 문장부호 없이 이어 쓴 영어 제목: 저자까지 맞아야 같은 책', () => {
    const T = 'Magic Tree House 1 Dinosaurs Before Dark';
    const by = ['Mary Pope Osborne'];
    const lib = ['by Mary Pope Osborne; illustrated by Sal Murdocca'];
    expect(level(T, by, 'DINOSAURS BEFORE DARK', lib)).toBe('same');
    expect(level(T, by, 'Magic Tree House Book 1 Dinosaurs Before Dark', lib)).toBe('same');
    expect(level(T, by, 'Magic Tree House : Dinosaurs Before Dark', lib)).toBe('same');
    expect(level(T, by, 'Magic Tree House 2 Dinosaurs Before Dark', lib)).toBe('no');
    // 저자를 안 보는 비교(스케줄 단계·다시 확인)에서는 같다고 하지 않는다
    expect(sameTitle(T, 'Dinosaurs before dark')).toBe(false);
    // 저자를 모르거나 다르면 자동으로 붙이지 않는다
    expect(level(T, [], 'Dinosaurs before dark', lib)).toBe('maybe');
    expect(level(T, ['Other Person'], 'Dinosaurs before dark', lib)).toBe('maybe');
    // 시리즈 이름만, 다른 권, 비슷한 책, 만화판, 번역서
    for (const t of ['Magic tree house', 'Magic tree house. 2, The knight at dawn', 'The knight at dawn', 'Dinosaurs', 'Magic Tree House : The Graphic Novel . 1 , Dinosaurs Before Dark', '마법의 시간여행 / 1: 높이 날아라, 프테라노돈!']) expect([t, level(T, by, t, lib)]).not.toEqual([t, 'same']);
    // 숫자가 제목·단계의 일부이거나 권제목이 짧으면 그대로 붙이지 않는다
    for (const [a, b] of [['Reading Skills Grade 3 Stories About Animals', 'Stories About Animals'], ['Apollo 13 The Lost Moon Mission', 'The Lost Moon Mission'], ['The Puppy Place 52 Cuddles', 'Cuddles'], ['Our Top 10 of Everything Ever Made', 'of Everything Ever Made'],
      ['My Big Book of 100 First Words', 'First Words'], ['The Big Book of 100 Animal Stories', 'Animal Stories'], ['Around the World in 80 Fairy Tales', 'Fairy Tales'], ['Bedtime Stories with 10 Little Rabbits', 'Little Rabbits'],
      ['World War 2 Stories for Kids', 'Stories for Kids'], ['National Geographic Kids 100 Amazing Animals', 'Amazing Animals'], ['Peppa Pig 5 Bedtime Stories', 'Bedtime Stories'], ['The Big Book of 50 Very Funny Animal Stories', 'Very Funny Animal Stories']] as const) expect([a, level(a, by, b, by)]).not.toEqual([a, 'same']);
  });
  it('ISBN 이 같으면 인정(10자리도), 다르면 제목과 저자가 다 맞아야 한다', () => {
    expect(isSameBook({ title: '아무 제목', isbn13: '9780306406157' }, { title: 'x', isbn13: '0306406152' })).toBe(true);
    const want = { title: 'The Panda Puzzle', authors: ['Ron Roy'], isbn13: '9780000000042' };
    expect(compareWorks(want, { title: '(The)panda puzzle', authors: ['by Ron Roy;, illustrated'], isbn13: '9780000000059' })).toMatchObject({ level: 'same', edition: true });
    expect(isSameBook(want, { title: 'The Panda Puzzle', authors: ['Other Person'], isbn13: '9780000000059' })).toBe(false);
    expect(isSameBook(want, { title: 'The Panda Puzzle', authors: [], isbn13: '9780000000059' })).toBe(false);
  });
  it('저자 표기: 성·이름 순서, 여러 명, 그림 작가, 머리글자. 옮긴이는 저자가 아니다', () => {
    expect(compareAuthors(['Krulik, Nancy'], ['by Nancy Krulik;, illustrated by John & Wendy'])).toBe(true);
    expect(compareAuthors(['Sal Murdocca'], ['by Mary Pope Osborne , illustrated by Sal Murdocca'])).toBe(true);
    expect(compareAuthors(['E. B. White'], ['by E.B. White ; pictures by Garth Williams'])).toBe(true);
    expect(compareAuthors(['윤여림'], ['스티븐 걸비스 글·그림;, 윤여림 옮김'])).toBe(false);
    expect(compareAuthors(['Megan McDonald'], ['Ian McDonald'])).toBe(false);
    expect(compareAuthors(['Kate DiCamillo'], ['케이트 디카밀로 글'])).toBeNull();
  });
  it('짧은 제목 검색어에 저자·시리즈를 붙인다', () => {
    expect(focusedQueries({ title: 'Rocky', authors: ['Ellen Miles'], series: ['The Puppy Place'] })).toEqual(['rocky miles', 'puppy place rocky']);
    expect(focusedQueries({ title: 'Dinosaurs Before Dark', authors: ['Mary Pope Osborne'] })).toEqual([]);
  });
  it('제목만 있는 기록끼리', () => {
    expect(sameTitle('Rocky', ZANG.title)).toBe(false);
    expect(sameTitle('The Panda Puzzle', '(THE)PANDA PUZZLE')).toBe(true);
  });
});

describe('자동으로 붙이기·신청하기', () => {
  it('퍼플: 앞부분만 같은 책은 붙이지 않고, 진짜가 있으면 그걸 고른다', () => {
    const p = pickPurple({ title: 'Rocky', surname: 'Miles', author: 'Ellen Miles' }, [ZANG]);
    expect(p.pick).toBeNull();
    const ok = pickPurple({ title: 'Rocky', surname: 'Miles', author: 'Ellen Miles' }, [ZANG, c('Rocky', 'Ellen Miles', '9780000000218')]);
    expect(ok.pick?.isbn13).toBe('9780000000218');
  });
  it('여러 권 넣기: 저자가 다른 같은 제목은 고르게 한다', () => {
    const r = identifyBook({ title: '달팽이', author: '에릭 칼', publisher: null, altPublishers: [], isbn13: null } as never, [c('달팽이', '권오길', '9780000000225')]);
    expect(r).toMatchObject({ kind: 'confirm', reason: SIMILAR_TEXT });
  });
  it('자동 신청: 확실하지 않으면 도서관 책을 적은 이유, 사람이 정한 책은 그대로', () => {
    const want = { title: 'Rocky', authors: ['Ellen Miles'], isbn13: ZANG.isbn13 };
    expect(applyIssue(want, ZANG)).toBe(`${SIMILAR_TEXT} (도서관 책: ${ZANG.title}, Megan McDonald)`);
    expect(applyIssue({ ...want, confirmedIsbn: ZANG.isbn13 }, ZANG)).toBeNull();
    expect(applyIssue(want, null)).toBeTruthy();
    expect(applyIssue(want, { title: 'Rocky', authors: ['Ellen Miles'], isbn13: ZANG.isbn13 })).toBeNull();
  });
  it('저장된 연결: 저자를 모르는 것만으로는 끊지 않는다', () => {
    expect(linkBroken({ title: 'Rocky', authors: ['Ellen Miles'] }, ZANG)).toBe(true);
    expect(linkBroken({ title: 'Cuddles' }, { title: 'Cuddles', authors: ['Ellen Miles'] })).toBe(false);
    expect(linkBroken({ title: 'Cuddles' }, null)).toBe(false);
  });
});

describe('저장된 퍼플 연결 다시 보기', () => {
  const entry = (title: string, author: string, match: PurpleEntry['match']): PurpleEntry =>
    ({ book: { kplbn: title, title, author, surname: author.split(' ').pop()!, series: ['The Puppy Place'] }, match, status: 'found', holdings: [{ libraryId: 'anyang-seoksu', state: 'available', due: null, callNos: ['E 1'] }] }) as never;
  const week = (entries: PurpleEntry[]): PurpleWeek => ({ accountId: 'a', week: '2026-12-21', fetchedAt: '2026-12-21T02:00:00.000Z', entries });
  it('잘못 붙은 책만 끊고 후보로 남긴다. 맞는 책과 사람이 고른 책은 그대로', () => {
    const good = entry('Gizmo', 'Ellen Miles', { isbn13: '9780000000300', title: 'Gizmo', authors: ['Ellen Miles'] });
    const picked = entry('Honey', 'Ellen Miles', { isbn13: '9780000000317', title: '다른 제목', authors: [], picked: true });
    const before = [week([entry('Rocky', 'Ellen Miles', { isbn13: ZANG.isbn13, title: ZANG.title, authors: ZANG.authors }), good, picked])];
    const r = dropWrongMatches(before);
    expect(r.changed).toEqual(['Rocky']);
    expect(r.weeks[0]!.entries).toHaveLength(3);
    expect(r.weeks[0]!.entries[0]).toMatchObject({ status: 'none', match: null, holdings: [], suggestions: [{ isbn13: ZANG.isbn13 }] });
    expect(r.weeks[0]!.entries.slice(1)).toEqual([good, picked]);
  });
});
