import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { identifyBook, parseBookList, searchQuery } from '../src/core/batch.ts';
import { curriculumBooks, parseCurriculum } from '../src/core/curriculum.ts';

// 주인이 준 실제 11권 (번호 있음). 검색 결과는 안양시 도서관 검색(2026-12-19)을 그대로 저장한 것
const TEXT = `1. 톰 소여의 모험
2. 생각학교 초등 경제 교과서 1 : 시장경제
3. 빈센트 반 고흐, 세상을 노랗게 물들이다
4. 이주, 왜 고국을 떠날까?
5. 핵 폭발 뒤 최후의 아이들
6. 재미있는 법 이야기
7. 세계 역사 이야기 2 중세편
8. 사기열전
9. 한국사 편지 1
10. 생각이 크는 인문학 10 생명
11. 궁금했어, 에너지`;
const search = (i: number) => JSON.parse(readFileSync(new URL(`./fixtures/batch/search-${i}.json`, import.meta.url), 'utf8')).candidates;
const show = (r: ReturnType<typeof identifyBook>) => (r.kind === 'auto' ? `자동 ${r.book.publisher} ${r.book.year}` : r.kind);

describe('11권 붙여넣기', () => {
  const entries = parseBookList(TEXT);
  it('번호만 떼고 제목 속 권차·쉼표 부제는 그대로', () => {
    expect(entries.map((e) => e.title)).toEqual(TEXT.split('\n').map((l) => l.replace(/^\d+\.\s*/, '')));
    expect(entries.every((e) => e.author === null)).toBe(true);
    expect(searchQuery('생각학교 초등 경제 교과서 1 : 시장경제')).toBe('생각학교 초등 경제 교과서 1');
  });
  it('실제 검색 결과로 식별: 같은 제목 다른 출판사는 확인 필요', () => {
    expect(entries.map((e, i) => show(identifyBook(e, search(i + 1))))).toEqual([
      'confirm', // 톰 소여: 출판사 여럿
      '자동 사람in 2021',
      '자동 사계절 2015',
      '자동 내인생의책 2010',
      '자동 보물창고 2019',
      '자동 가나 2014',
      '자동 꼬마이실 2010',
      'confirm', // 사기열전: 출판사 여럿
      'confirm', // 한국사 편지 1: 웅진닷컴·책과함께어린이
      '자동 을파소 2015',
      '자동 나무생각 2019',
    ]);
  });
  it('커리큘럼(저자·출판사 있음)이면 출판사로 정해진다', () => {
    const fx = JSON.parse(readFileSync(new URL('./fixtures/curriculum-msc-ocr.json', import.meta.url), 'utf8'));
    const books = curriculumBooks(parseCurriculum(fx.boxes, '2026-12-19', fx)!);
    const got = books.map((b, i) => show(identifyBook({ ...b, isbn13: null }, search(i + 1))));
    expect(got[7]).toBe('자동 파란자전거 2026');
    expect(got[8]).toBe('자동 책과함께어린이 2009');
    expect(got.filter((g) => g === 'confirm' || g === 'none')).toEqual([]);
  });
  it('권차가 다르면 크게 깎는다', () => {
    const r = identifyBook({ title: '세계 역사 이야기 2 중세편', author: null, isbn13: null }, [
      { title: '세계 역사 이야기 . 1 , 고대편', authors: [], publisher: '꼬마이실', isbn13: '9780000000011', isbn10: null, thumbnail: null, year: '2010' },
      { title: '세계 역사 이야기 . 2 , 중세편', authors: [], publisher: '꼬마이실', isbn13: '9780000000012', isbn10: null, thumbnail: null, year: '2010' },
    ]);
    expect(r.kind === 'auto' && r.book.isbn13).toBe('9780000000012');
  });
});
