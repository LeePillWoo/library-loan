import { describe, expect, it } from 'vitest';
import { anyangSearchUrl, normalizeIsbn, toIsbn13 } from '../src/core/urls.ts';
import { bookExistToState, fromKakao } from '../src/sources/index.ts';

describe('anyangSearchUrl', () => {
  it('ISBN 으로 검색 결과 페이지 주소 (사이트 공유 링크와 같은 형식)', () => {
    expect(anyangSearchUrl('978-89-364-3412-0')).toBe(
      'https://lib.anyang.go.kr/intro/searchResultList.do?searchKeyword=9788936434120&searchType=SIMPLE&searchManageCode=ALL',
    );
  });
  it('ISBN 이 아니면 검색어를 인코딩', () => {
    expect(anyangSearchUrl('소년이 온다')).toContain('searchKeyword=%EC%86%8C%EB%85%84%EC%9D%B4+%EC%98%A8%EB%8B%A4');
  });
});

describe('ISBN', () => {
  it('정규화', () => {
    expect(normalizeIsbn(' 89-364-3412-8 ')).toBe('8936434128');
    expect(normalizeIsbn('소년')).toBeNull();
  });
  it('10 → 13 자리', () => {
    expect(toIsbn13('8936434128')).toBe('9788936434120');
    expect(toIsbn13('9788936434120')).toBe('9788936434120');
  });
});

describe('소스 변환', () => {
  it('정보나루 bookExist → 상태', () => {
    expect(bookExistToState('Y', 'Y')).toBe('available');
    expect(bookExistToState('Y', 'N')).toBe('onLoan');
    expect(bookExistToState('N', 'N')).toBe('notOwned');
  });
  it('카카오 isbn 필드 "10 13" 분리, 10자리만 있으면 13자리로', () => {
    const base = { title: 't', authors: ['a'], publisher: 'p', thumbnail: '', datetime: '2014-05-19T00:00:00.000+09:00' };
    expect(fromKakao({ ...base, isbn: '8936434128 9788936434120' })).toMatchObject({ isbn13: '9788936434120', isbn10: '8936434128', year: '2014' });
    expect(fromKakao({ ...base, isbn: '8936434128' }).isbn13).toBe('9788936434120');
  });
  it('카카오 contents → 책 소개 (없으면 null)', () => {
    const base = { title: 't', authors: ['a'], publisher: 'p', thumbnail: '', datetime: '', isbn: '9788936434120' };
    expect(fromKakao({ ...base, contents: ' 1980년 5월 광주 ' }).description).toBe('1980년 5월 광주');
    expect(fromKakao(base).description).toBeNull();
  });
});

describe('바코드 → ISBN', async () => {
  const { isbnFromBarcode } = await import('../src/core/urls.ts');
  it('정상 978/979', () => {
    expect(isbnFromBarcode('9788936434120')).toBe('9788936434120');
    expect(isbnFromBarcode(' 979-11-91037-08-1 ')).toBe('9791191037081');
  });
  it('검증 숫자 틀림·책 아닌 바코드·짧은 값은 거절', () => {
    expect(isbnFromBarcode('9788936434121')).toBeNull();
    expect(isbnFromBarcode('8801234567893')).toBeNull();
    expect(isbnFromBarcode('97889364')).toBeNull();
    expect(isbnFromBarcode(null)).toBeNull();
  });
});
