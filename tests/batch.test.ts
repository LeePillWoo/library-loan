import { describe, expect, it } from 'vitest';
import { assignWeeks, baseTitle, editionByAvailability, editionRank, parseBookList, pickEdition, volumeOf } from '../src/core/batch.ts';
import type { BookCandidate } from '../src/core/types.ts';

const b = (title: string, isbn13: string, year: string, authors = ['한강'], publisher = '창비'): BookCandidate => ({ title, isbn13, year, authors, publisher, isbn10: null, thumbnail: null });

describe('붙여넣기 파서', () => {
  it('번호·글머리표·저자 구분·ISBN·중복', () => {
    const r = parseBookList(`1. 소년이 온다 / 한강
- 혼모노 (성해나)
• 작별하지 않는다, 한강 지음
9791191037081
불편한 편의점 - 김호연

1) 소년이 온다 / 한강`);
    expect(r.map((e) => [e.title, e.author, e.isbn13])).toEqual([
      ['소년이 온다', '한강', null],
      ['혼모노', '성해나', null],
      ['작별하지 않는다', '한강', null],
      [null, null, '9791191037081'],
      ['불편한 편의점', '김호연', null],
    ]);
  });
  it('기호·빈칸만 있는 줄은 책으로 만들지 않음 (지울 수 없는 빈 항목이 생기던 문제)', () => {
    expect(parseBookList('-----\n***\n · \n   \n==\n혼모노')).toEqual([{ raw: '혼모노', isbn13: null, title: '혼모노', author: null }]);
  });
  it('괄호 안이 판·권 표시면 저자로 보지 않음', () => {
    expect(parseBookList('코스모스 (개정판)')[0]).toMatchObject({ title: '코스모스 (개정판)', author: null });
  });
});

describe('판 구분', () => {
  it('제목 키·권차·판차', () => {
    expect(baseTitle('코스모스 (개정판)')).toBe(baseTitle('코스모스'));
    expect(baseTitle('데미안 리커버 에디션')).toBe('데미안');
    expect(volumeOf('토지 1권')).toBe('1');
    expect(volumeOf('총균쇠 (상)')).toBe('상');
    expect(volumeOf('소년이 온다')).toBeNull();
    expect(editionRank('정의란 무엇인가 3판')).toBe(3);
    expect(editionRank('코스모스 개정판')).toBeGreaterThan(editionRank('코스모스'));
  });
  it('같은 책 여러 판 → 최신 판 자동', () => {
    const r = pickEdition({ title: '코스모스', author: null, isbn13: null }, [b('코스모스', '9788983711892', '2006', ['칼 세이건'], '사이언스북스'), b('코스모스 (특별판)', '9788983712059', '2010', ['칼 세이건'], '사이언스북스')]);
    expect(r).toMatchObject({ kind: 'auto', book: { isbn13: '9788983712059' } });
  });
  it('권차가 섞이면 확인 필요', () => {
    const r = pickEdition({ title: '토지', author: null, isbn13: null }, [b('토지 1', '9788900000011', '2012', ['박경리'], '마로니에북스'), b('토지 2', '9788900000028', '2012', ['박경리'], '마로니에북스')]);
    expect(r.kind).toBe('confirm');
  });
  it('저자·출판사가 다르면 확인 필요', () => {
    expect(pickEdition({ title: '어린 왕자', author: null, isbn13: null }, [b('어린 왕자', '9788900000035', '2015', ['생텍쥐페리'], '열린책들'), b('어린 왕자', '9788900000042', '2020', ['생텍쥐페리'], '문학동네')]).kind).toBe('confirm');
    expect(pickEdition({ title: '봄', author: null, isbn13: null }, [b('봄', '9788900000059', '2015', ['가'], 'x'), b('봄', '9788900000066', '2020', ['나'], 'x')]).kind).toBe('confirm');
  });
  it('저자를 적으면 그 저자 것만', () => {
    const r = pickEdition({ title: '봄', author: '나', isbn13: null }, [b('봄', '9788900000059', '2015', ['가'], 'x'), b('봄', '9788900000066', '2020', ['나'], 'x')]);
    expect(r).toMatchObject({ kind: 'auto', book: { isbn13: '9788900000066' } });
  });
  it('ISBN 이 있으면 그 책, 없으면 none', () => {
    expect(pickEdition({ title: null, author: null, isbn13: '9788936434120' }, [b('소년이 온다', '9788936434120', '2014')])).toMatchObject({ kind: 'auto' });
    expect(pickEdition({ title: '없는 책', author: null, isbn13: null }, [b('소년이 온다', '9788936434120', '2014')]).kind).toBe('none');
  });
  it('최신 판을 못 빌리고 이전 판은 대출가능 → 확인 필요 (판 상관없음이면 이전 판)', () => {
    const older = [{ isbn13: '1', availableAt: ['석수도서관'] }];
    expect(editionByAvailability({ state: 'onLoan' }, older, false)).toEqual({ kind: 'confirm', olderIsbn13: '1', availableAt: ['석수도서관'] });
    expect(editionByAvailability({ state: 'notOwned' }, older, true)).toEqual({ kind: 'older', isbn13: '1' });
    expect(editionByAvailability({ state: 'available' }, older, false)).toEqual({ kind: 'latest' });
    expect(editionByAvailability({ state: 'onLoan' }, [], false)).toEqual({ kind: 'latest' });
  });
});

describe('주차 배정', () => {
  it('신청일(수) 전이면 이번 주부터, 지났으면 다음 주부터 n권씩', () => {
    // 2026-12-14 월 (수요일 전)
    expect(assignWeeks(3, 2, '2026-12-14', 3)).toEqual(['2026-12-14', '2026-12-14', '2026-12-21']);
    // 2026-12-19 토 (지남)
    expect(assignWeeks(2, 1, '2026-12-19', 3)).toEqual(['2026-12-21', '2026-12-28']);
    // 이미 다음 주에 1권 있음
    expect(assignWeeks(2, 2, '2026-12-19', 3, { '2026-12-21': 1 })).toEqual(['2026-12-21', '2026-12-28']);
  });
});

describe('한 주에 n권씩 칸 (수업일 없는 책에만)', () => {
  it('뺀 카드·수업일·주가 있는 카드는 안 셈', async () => {
    const { undatedCount } = await import('../src/core/batch.ts');
    expect(undatedCount([{ needBy: '2027-01-09' }, { needBy: '2027-01-16' }])).toBe(0);
    expect(undatedCount([{ needBy: null }, { needBy: null, removed: true }, { week: '2026-12-21' }, {}])).toBe(2);
  });
});
