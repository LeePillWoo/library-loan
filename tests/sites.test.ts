// 도서관 홈페이지 파서 테스트. fixtures 는 2026-12-19 실제 페이지에서 잘라 낸 것 (로그인 없는 공개 페이지).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decideAdvice } from '../src/core/advice.ts';
import { aggregateCopies } from '../src/core/holdings.ts';
import { libraryBySiteName, SMALL_LIBRARIES } from '../src/core/libraries.ts';
import { parseAnyangHoldings, parseAnyangSearch, parseSmallLibraryList } from '../src/sources/anyang.ts';
import { matchesBook, parseUiwangBookIntro, parseUiwangSearch, uiwangCandidates, uiwangDetailUrl, uiwangSearchUrl } from '../src/sources/uiwang.ts';

const fx = (n: string) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');
const SONYEON = { title: '소년이 온다 : 한강 장편소설', authors: ['한강'], isbn13: '9788936434120' };

describe('안양 검색 결과', () => {
  const r = parseAnyangSearch(fx('anyang-search.html'));
  it('책 정보와 소장정보 키', () => {
    expect(r.total).toBe(1);
    expect(r.items[0]).toMatchObject({ title: '소년이 온다 : 한강 장편소설', authors: ['한강'], publisher: '창비', isbn13: '9788936434120', pubFormCode: 'MO' });
    expect(r.items[0]!.speciesKey.split(',').length).toBeGreaterThan(10);
  });
  it('검색어 강조 태그는 낱말을 쪼개지 않고, 10자리 ISBN 은 13자리로', () => {
    const h = parseAnyangSearch(fx('anyang-search-highlight.html'));
    expect(h.total).toBe(11);
    expect(h.items.map((i) => i.title)).toEqual(['Write on!', 'Katie Kazoo, switcheroo. 17, Write on!']);
    expect(h.items[0]).toMatchObject({ isbn13: '9780448437422', authors: ['by Nancy Krulik;, illustrated by John ＆ Wendy'], year: '2005' });
    expect(h.items[1]!.isbn13).toBe('9780448437422');
  });
});

describe('안양 소장정보', () => {
  const copies = parseAnyangHoldings(fx('anyang-holdings.html'));
  it('권별 상태·반납예정일·상호대차 버튼', () => {
    expect(copies.length).toBe(58);
    expect(copies[0]).toMatchObject({ library: '석수도서관', state: 'available', interloanButton: true });
    const loaned = copies.find((c) => c.state === 'onLoan' && c.dueDate);
    expect(loaned!.dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(copies.some((c) => c.statusText.includes('열람만') && c.state === 'unavailable')).toBe(true);
  });
  it('도서관별로 묶기: 모든 이름이 설정의 도서관에 연결된다', () => {
    const h = aggregateCopies(copies, 'anyang');
    expect(h.some((x) => x.libraryId.startsWith('unlisted:'))).toBe(false);
    expect(h.find((x) => x.libraryId === 'anyang-seoksu')).toMatchObject({ state: 'available' });
    expect(h.find((x) => x.libraryId === 'anyang-seoksu')!.callNos?.length).toBeGreaterThan(0);
    const hogye = h.find((x) => x.libraryId === 'anyang-hogye')!;
    expect(hogye.state).toBe('onLoan');
    expect(hogye.earliestDue).toMatch(/^\d{4}-/);
    // 작은도서관은 소장 검색 대상이 아니다
    expect(h.some((x) => x.libraryId.startsWith('anyang-small-'))).toBe(false);
  });
  it('귀인동(꿈드림)작은도서관으로 받으면 상호대차 안내', () => {
    const h = aggregateCopies(copies, 'anyang');
    const a = decideAdvice(h, 'anyang-small-56', undefined, new Date(2026, 11, 19));
    expect(a.kind).toBe('interloan');
  });
});

describe('안양 작은도서관 목록', () => {
  it('이름·주소·운영시간·상호대차', () => {
    const list = parseSmallLibraryList(fx('anyang-small-list.html'));
    expect(list.length).toBe(10);
    expect(list.find((l) => l.idx === '56')).toMatchObject({ name: '귀인동(꿈드림)작은도서관', interloan: true, operating: '운영중' });
  });
  it('설정 파일에 귀인동(꿈드림)이 수령처로 들어 있다', () => {
    expect(SMALL_LIBRARIES.find((l) => l.id === 'anyang-small-56')).toMatchObject({ name: '귀인동(꿈드림)작은도서관', pickup: true });
  });
});

describe('의왕 검색', () => {
  const r = parseUiwangSearch(fx('uiwang-search.html'));
  it('권별 상태가 목록에 바로 나온다', () => {
    expect(r.total).toBe(49);
    expect(r.items.length).toBe(10);
    expect(r.items.filter((c) => c.state === 'available').length).toBeGreaterThan(0);
    const loaned = r.items.find((c) => c.state === 'onLoan')!;
    expect(loaned.dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it('같은 책만 고르고 도서관에 연결', () => {
    const same = r.items.filter((c) => matchesBook(c, SONYEON));
    expect(same.length).toBeGreaterThan(0);
    const h = aggregateCopies(same, 'uiwang');
    expect(h.some((x) => x.libraryId.startsWith('unlisted:'))).toBe(false);
    expect(h.find((x) => x.libraryId === 'uiwang-global')!.state).toBe('onLoan');
  });
  it('청구기호: 출판사·발행년 줄의 세 번째 칸 → 도서관별 callNos', () => {
    expect(r.items[0]!.callNo).toBe('813.62-한12ㅅ');
    const h = aggregateCopies(r.items.filter((c) => matchesBook(c, SONYEON)), 'uiwang');
    expect(h.find((x) => x.libraryId === 'uiwang-global')!.callNos?.[0]).toMatch(/^\d{3}/);
  });
  it('전자자료·큰글자는 다른 책으로 본다', () => {
    const base = { title: '소년이 온다 : 한강 장편소설', kind: '도서', authors: '한강 지음', publisher: null, year: null, library: '글로벌도서관', room: null, state: 'available' as const, statusText: '', dueDate: null, reservations: null, isbn13: null };
    expect(matchesBook(base, SONYEON)).toBe(true);
    expect(matchesBook({ ...base, kind: '전자자료' }, SONYEON)).toBe(false);
    expect(matchesBook({ ...base, title: '소년이 온다 : [큰글자도서]' }, SONYEON)).toBe(false);
    expect(matchesBook({ ...base, authors: '다른 사람' }, SONYEON)).toBe(false);
  });
  it('표지: 목록의 카카오 표지, \'표지 없음\' 그림은 null', () => {
    expect(r.items[0]!.cover).toMatch(/^https:\/\/search1\.kakaocdn\.net\//);
    expect(r.items.some((c) => c.cover === null)).toBe(true);
    expect(r.items.every((c) => !c.cover || !/noimg/.test(c.cover))).toBe(true);
    expect(uiwangCandidates(r.items)[0]!.thumbnail).toBe(r.items[0]!.cover);
  });
  it('책 상세 값·주소 (도서소개 화면)', () => {
    expect(r.items[0]!.detail).toEqual({ speciesKey: '987115969', bookKey: '987115978', pubFormCode: 'BO' });
    expect(uiwangDetailUrl(r.items[0]!.detail!)).toBe('https://www.uwlib.or.kr/jungang/menu/10018/program/30001/searchResultDetail.do?speciesKey=987115969&bookKey=987115978&publishFormCode=BO');
  });
  it('책 상세의 도서소개 (가짜 fixture), 없으면 null', () => {
    expect(parseUiwangBookIntro(fx('uiwang-book-detail.html'))).toBe('토끼 콩이가 숲속 친구들과 작은 도서관을 꾸리는 이야기.\n책을 빌리고 돌려주는 약속을 배우며 함께 자라요.');
    expect(parseUiwangBookIntro('<html><body>없음</body></html>')).toBeNull();
  });
  it('검색 주소는 제목 본문만', () => {
    expect(uiwangSearchUrl('소년이 온다 : 한강 장편소설')).toContain('searchWord=%EC%86%8C%EB%85%84%EC%9D%B4+%EC%98%A8%EB%8B%A4');
  });
  it('홈페이지 도서관 이름 → 설정', () => {
    expect(libraryBySiteName('의왕시중앙도서관책마루', 'uiwang')?.id).toBe('uiwang-jungang');
    expect(libraryBySiteName('석수도서관', 'anyang')?.id).toBe('anyang-seoksu');
  });
});

describe('도서관별 반납예정일', () => {
  it('지난 날짜는 뒤로 (오늘 기준)', () => {
    const h = aggregateCopies(
      [
        { library: '호계도서관', state: 'onLoan', dueDate: '2026-12-10' },
        { library: '호계도서관', state: 'onLoan', dueDate: '2026-12-29' },
      ],
      'anyang',
      undefined,
      '2026-12-19',
    );
    expect(h.find((x) => x.libraryId === 'anyang-hogye')!.earliestDue).toBe('2026-12-29');
  });
});

describe('예약 대기 인원', () => {
  it('대출중 도서관에 가장 빠른 반납예정 권의 예약 인원', async () => {
    const { aggregateCopies } = await import('../src/core/holdings.ts');
    const { LIBRARIES } = await import('../src/core/libraries.ts');
    const lib = LIBRARIES.find((l) => l.city === 'anyang' && l.kind !== 'small')!;
    const site = lib.siteName ?? lib.name;
    const out = aggregateCopies(
      [
        { library: site, state: 'onLoan', dueDate: '2026-12-30', reservations: 2 },
        { library: site, state: 'onLoan', dueDate: '2026-12-23', reservations: 1 },
      ],
      'anyang',
      LIBRARIES,
      '2026-12-19',
    );
    const h = out.find((x) => x.libraryId === lib.id)!;
    expect(h.earliestDue).toBe('2026-12-23');
    expect(h.waiting).toBe(1);
  });
  it('사이트에 인원이 없으면 표시 안 함', async () => {
    const { aggregateCopies } = await import('../src/core/holdings.ts');
    const { LIBRARIES } = await import('../src/core/libraries.ts');
    const lib = LIBRARIES.find((l) => l.city === 'anyang' && l.kind !== 'small')!;
    const out = aggregateCopies([{ library: lib.siteName ?? lib.name, state: 'onLoan', dueDate: '2026-12-23' }], 'anyang', LIBRARIES, '2026-12-19');
    expect(out.find((x) => x.libraryId === lib.id)!.waiting).toBeUndefined();
  });
});
