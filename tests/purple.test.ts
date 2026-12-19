import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { authorName, parsePurpleList, purpleBadges, purpleEntries, purpleProblem, purpleShape, surname } from '../src/sources/purple.ts';

const raw = readFileSync(new URL('./fixtures/purple/recommend-books.json', import.meta.url), 'utf8');

describe('퍼플 추천도서 응답', () => {
  const books = parsePurpleList(raw);
  it('제목 없는 줄·같은 kplbn 은 빼고 읽는다', () => {
    expect(books.map((b) => b.kplbn)).toEqual(['FAKE-0001', 'FAKE-0002', 'FAKE-0003', '5']);
  });
  it('저자 "Last, First" → "First Last", 성은 따로', () => {
    expect(books[0]).toMatchObject({ title: 'The Tale of Despereaux', author: 'Kate DiCamillo', surname: 'DiCamillo', fiction: true, genre: 'Fantasy', ar: 4.7, lexile: '670L', kind: 'level' });
    expect(books[3]).toMatchObject({ author: 'Mary Pope Osborne', surname: 'Osborne', fiction: null, genre: 'Adventure', kind: null, ar: null });
  });
  it('AR 이 글자여도 숫자로, http 표지는 버린다', () => {
    expect(books[1]!.ar).toBe(2.9);
    expect(books[2]!.cover).toBeNull();
    expect(books[1]!.cover).toBe('https://example.invalid/purple/cover/2.jpg');
  });
  it('칩: 복습/단계/미션 · F/NF · 장르 · AR', () => {
    expect(purpleBadges(books[0]!)).toEqual(['단계', 'F', 'Fantasy', 'AR 4.7', 'Lexile 670L', 'WC 32,375']);
    // 글자로 온 단어 수('2,111')도 읽는다
    expect(books[1]!.wordCount).toBe(2111);
    expect(purpleBadges(books[1]!)).toContain('WC 2,111');
    expect(purpleBadges(books[2]!)).toEqual(['미션', 'NF', 'Science', 'AR 3.1']);
    // 옛 저장값(wordCount 칸 없음)도 칩만 빠지고 그대로
    const { wordCount: _w, ...old } = books[0]!;
    expect(purpleBadges(old)).toEqual(['단계', 'F', 'Fantasy', 'AR 4.7', 'Lexile 670L']);
  });
  it('카드 입력은 성으로 도서관 저자와 맞춘다', () => {
    expect(purpleEntries(books)[1]).toMatchObject({ title: 'Frog and Toad Are Friends', author: 'Lobel', isbn13: null, memo: 'Arnold Lobel · Frog and Toad' });
  });
  it('목록 모양이 조금 달라도 (data 가 배열, items)', () => {
    expect(parsePurpleList({ data: [{ title: 'A', author: 'B, C' }] })).toHaveLength(1);
    expect(parsePurpleList({ items: [{ title: 'A' }] })).toHaveLength(1);
    expect(() => parsePurpleList({ data: { user: {} } })).toThrow(/책 목록/);
    expect(() => parsePurpleList('<html>')).toThrow(/읽지 못했어요/);
  });
  it('여러 저자·쉼표 없는 저자', () => {
    expect(authorName('Lobel, Arnold')).toBe('Arnold Lobel');
    expect(authorName('Smith, A; Jones, B')).toBe('Smith, A; Jones, B');
    expect(surname('Smith, A; Jones, B')).toBe('Smith');
    expect(surname(null)).toBeNull();
  });
});

describe('퍼플 디버그 기록', () => {
  it('목록 응답은 열쇠 구조와 권수만, 값은 없다', () => {
    const s = purpleShape('list', 'https://app-api.purpleacademy.co.kr/recommend-books?status=RECOMMEND&page=1', 200, raw);
    expect(s.path).toBe('app-api.purpleacademy.co.kr/recommend-books?status&page');
    expect(s.messages.join(' ')).toContain('책 4권');
    expect(s.messages.join(' ')).not.toContain('Despereaux');
  });
  it('로그인 응답은 최상위 열쇠만, 문구 속 아이디는 가림', () => {
    const body = JSON.stringify({ statusCode: 401, message: 'kid1234 not found', user: { name: '홍길동', loginId: 'kid1234' } });
    const s = purpleShape('login', 'https://app-api.purpleacademy.co.kr/auths/login', 401, body, ['kid1234']);
    const all = s.messages.join(' ');
    expect(all).toContain('구조: statusCode,message,user');
    expect(all).not.toContain('kid1234');
    expect(all).not.toContain('홍길동');
    expect(all).not.toContain('loginId');
  });
  it('응답 코드 → 안내', () => {
    expect(purpleProblem(401, 'login')).toMatch(/비밀번호/);
    expect(purpleProblem(403, 'list')).toMatch(/막았어요/);
    expect(purpleProblem(0, 'list')).toMatch(/연결/);
  });
});
